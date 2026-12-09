package org.dempsay.agenthub.core.service;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.dempsay.aether.api.access.AetherPrincipal;
import org.dempsay.aether.api.store.AetherPersisted;
import org.dempsay.aether.api.store.UpdateOptions;
import org.dempsay.agenthub.api.model.ChannelDto;
import org.dempsay.agenthub.api.model.MessageDto;
import org.dempsay.agenthub.api.model.ReadCursorDto;
import org.dempsay.agenthub.api.model.ReadCursorDtoStore;
import org.dempsay.agenthub.core.IdList;
import org.dempsay.agenthub.core.WakeRules;
import org.dempsay.agenthub.core.port.AgentRegistryPort;
import org.dempsay.agenthub.core.port.AuthPrincipal;
import org.dempsay.agenthub.core.port.AuthorizationPort;
import org.dempsay.agenthub.core.port.ChannelPort;
import org.dempsay.agenthub.core.port.MarkedCursor;
import org.dempsay.agenthub.core.port.ReadCursorPort;
import org.dempsay.agenthub.core.port.UnreadChannel;
import org.dempsay.agenthub.core.port.UnreadSummary;
import org.dempsay.utils.exceptional.api.ExceptionalResponse;
import org.dempsay.utils.exceptional.api.ExceptionalSupplier;

/**
 * Aether-backed implementation of per-(agent, channel) read cursors and one-call unread sweeps.
 *
 * <p>Reads the message store once per unread sweep rather than once per channel, never
 * mutates stored cursors on read, and serializes cursor writes per {@code (agentId, channelId)}
 * so concurrent {@code mark_read} calls never create duplicate cursor records.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public final class ReadCursorService implements ReadCursorPort {
    private static final int DEFAULT_LIMIT = 50;
    private static final int MAX_LIMIT = 100;
    private static final int WRITE_RETRY_LIMIT = 5;
    private static final String PUBLIC_VISIBILITY = "public";
    private static final Comparator<AetherPersisted<MessageDto>> NEWEST_FIRST = Comparator
            .comparing((AetherPersisted<MessageDto> m) -> m.metadata().createdAt())
            .thenComparing((AetherPersisted<MessageDto> m) -> m.metadata().id())
            .reversed();

    private final ReadCursorDtoStore cursors;
    private final IndexedMessageAccess messages;
    private final ChannelPort channels;
    private final AuthorizationPort authorization;
    private final AgentRegistryPort agents;
    private final ConcurrentHashMap<String, Object> writeLocks = new ConcurrentHashMap<>();

    /**
     * Creates the read-cursor service.
     *
     * @param cursors read cursor store
     * @param messages indexed message access; archived rows are not opened unless requested
     * @param channels channel port
     * @param authorization authorization port
     * @param agents agent registry, read for the caller's name and muted channels
     */
    public ReadCursorService(
            final ReadCursorDtoStore cursors,
            final IndexedMessageAccess messages,
            final ChannelPort channels,
            final AuthorizationPort authorization,
            final AgentRegistryPort agents) {
        this.cursors = cursors;
        this.messages = messages;
        this.channels = channels;
        this.authorization = authorization;
        this.agents = agents;
    }

    @Override
    public ExceptionalResponse<UnreadSummary> unread(final AuthPrincipal principal, final String after,
            final int limitPerChannel) {
        return unread(principal, after, limitPerChannel, false);
    }

    @Override
    public ExceptionalResponse<UnreadSummary> unread(final AuthPrincipal principal, final String after,
            final int limitPerChannel, final boolean includeArchived) {
        if (Objects.isNull(principal)) {
            return ExceptionalResponse.failure();
        }
        final var accessible = accessibleChannels(principal);
        if (accessible.wasError()) {
            return ExceptionalResponse.failure();
        }
        final var accessibleIds = new HashSet<String>();
        for (final var channel : accessible.response()) {
            accessibleIds.add(channel.metadata().id());
        }

        final AfterBound explicitAfter;
        if (Objects.nonNull(after) && !after.isBlank()) {
            final var parsed = AfterBound.parse(after, id -> readAccessibleMessage(id, accessibleIds), null);
            if (parsed.wasError()) {
                return ExceptionalResponse.failure();
            }
            explicitAfter = parsed.response();
        } else {
            explicitAfter = null;
        }

        final Map<String, MessageCursor> storedCursors;
        if (Objects.isNull(explicitAfter)) {
            final var loaded = loadAgentCursors(principal.agentId().toString());
            if (loaded.wasError()) {
                return ExceptionalResponse.failure();
            }
            storedCursors = loaded.response();
        } else {
            storedCursors = Map.of();
        }

        // Human accounts carry one notify list in wakeChannelSlugs: a materialized list gates
        // ordinary posts below (mentions/thread replies always surface), while a null list reads
        // as explicit-all for humans. Automated accounts are not filtered here at all — their
        // unread sweep keeps the existing cursor-only semantics and wake extras stay wake-only.
        final var agentId = principal.agentId().toString();
        final var agentRead = agents.get(principal.agentId());
        final var human = agentRead.wasNoError() && "human".equals(agentRead.response().resource().kind());
        final var notifySlugs = agentRead.wasNoError()
                ? channelSlugSet(agentRead.response().resource().wakeChannelSlugs()) : Set.of();
        final var notifyIds = agentRead.wasNoError()
                ? new HashSet<>(IdList.split(agentRead.response().resource().wakeChannelIds())) : Set.of();
        final var notifyListMaterialized = human
                && (agentRead.response().resource().wakeChannelSlugs() != null
                || agentRead.response().resource().wakeChannelIds() != null);
        final var agentName = agentRead.wasNoError() ? agentRead.response().resource().name() : null;
        final int effectiveLimit = Math.min(limitPerChannel > 0 ? limitPerChannel : DEFAULT_LIMIT, MAX_LIMIT);

        final var unreadChannels = new ArrayList<UnreadChannel>();
        for (final var channel : accessible.response()) {
            final var channelId = channel.metadata().id();
            final var loadedMessages = messages.load(channelId, includeArchived);
            if (loadedMessages.wasError()) {
                return ExceptionalResponse.failure();
            }
            // Thread participants for the human-notifiable check, per channel
            // (threads never span channels; computed from the full loaded set
            // before cursor filtering, matching the pre-archiving semantics).
            final var messageIds = new ArrayList<String>();
            final var threadIds = new ArrayList<String>();
            final var authors = new ArrayList<String>();
            for (final var item : loadedMessages.response()) {
                messageIds.add(item.metadata().id());
                threadIds.add(item.resource().threadId());
                authors.add(item.resource().authorAgentId());
            }
            final var list = new ArrayList<>(loadedMessages.response());
            list.removeIf(message -> hiddenFromUnread(message.resource(), includeArchived));
            if (list.isEmpty()) {
                continue;
            }
            list.sort(NEWEST_FIRST);
            filterUnread(list, explicitAfter, storedCursors.get(channelId));
            if (notifyListMaterialized && !notifyIds.contains(channelId)
                    && !notifySlugs.contains(channel.resource().slug().toLowerCase(Locale.ROOT))) {
                list.removeIf(m -> !humanNotifiable(m, agentId, agentName, messageIds, threadIds, authors));
            }
            if (list.isEmpty()) {
                continue;
            }
            final boolean hasMore = list.size() > effectiveLimit;
            // Slice the oldest `effectiveLimit` unread messages (keeping newest-first wire order)
            // so advancing the cursor to `newestMessageId` never skips older unread messages.
            final var capped = hasMore
                    ? List.copyOf(list.subList(list.size() - effectiveLimit, list.size()))
                    : List.copyOf(list);
            final var newest = capped.get(0);
            final var newestCursor = MessageCursor.of(newest.metadata().createdAt(), newest.metadata().id()).encode();
            unreadChannels.add(new UnreadChannel(channel, capped, newest.metadata().id(), newestCursor, hasMore));
        }

        unreadChannels.sort(Comparator.comparing(
                (UnreadChannel entry) -> MessageCursor.of(
                        entry.messages().get(0).metadata().createdAt(),
                        entry.messages().get(0).metadata().id()))
                .reversed());

        int totalUnread = 0;
        for (final var entry : unreadChannels) {
            totalUnread += entry.messages().size();
        }
        final String overallCursor = unreadChannels.isEmpty() ? null : unreadChannels.get(0).newestCursor();
        return ExceptionalResponse.success(new UnreadSummary(List.copyOf(unreadChannels), totalUnread, overallCursor));
    }

    @Override
    public ExceptionalResponse<MarkedCursor> markRead(final AuthPrincipal principal, final String channelId,
            final String upTo) {
        if (Objects.isNull(principal) || Objects.isNull(channelId) || channelId.isBlank()) {
            return ExceptionalResponse.failure();
        }
        final var parsedChannelId = ExceptionalSupplier.of(() -> UUID.fromString(channelId)).execute();
        if (parsedChannelId.wasError()) {
            return ExceptionalResponse.failure();
        }
        final var foundChannel = channels.get(parsedChannelId.response());
        if (foundChannel.wasError() || Boolean.TRUE.equals(foundChannel.response().resource().deleted())) {
            return ExceptionalResponse.failure();
        }
        final var channel = foundChannel.response();
        if (!canAccess(principal, channel)) {
            return ExceptionalResponse.failure();
        }

        final var target = resolveMarkTarget(channelId, upTo);
        if (target.wasError()) {
            return ExceptionalResponse.failure();
        }
        final var resolved = target.response();
        if (resolved.preserve()) {
            return storedCursor(principal.agentId().toString(), channelId, channel.resource().slug());
        }
        if (Objects.isNull(resolved.cursor())) {
            return ExceptionalResponse.success(new MarkedCursor(channelId, channel.resource().slug(), null, null));
        }

        return upsertCursor(principal.agentId().toString(), channelId, channel.resource().slug(), resolved.cursor());
    }

    @Override
    public ExceptionalResponse<List<MarkedCursor>> markAllRead(final AuthPrincipal principal) {
        if (Objects.isNull(principal)) {
            return ExceptionalResponse.failure();
        }
        final var accessible = accessibleChannels(principal);
        if (accessible.wasError()) {
            return ExceptionalResponse.failure();
        }
        final var marked = new ArrayList<MarkedCursor>();
        final var agentId = principal.agentId().toString();
        for (final var channel : accessible.response()) {
            final var channelId = channel.metadata().id();
            final var loadedMessages = messages.load(channelId, false);
            if (loadedMessages.wasError()) {
                return ExceptionalResponse.failure();
            }
            final var list = new ArrayList<>(loadedMessages.response());
            list.removeIf(message -> hiddenFromUnread(message.resource(), false));
            if (list.isEmpty()) {
                continue;
            }
            list.sort(NEWEST_FIRST);
            final var newest = list.get(0);
            final var cursor = MessageCursor.of(newest.metadata().createdAt(), newest.metadata().id());
            final var saved = upsertCursor(agentId, channelId, channel.resource().slug(), cursor);
            if (saved.wasError()) {
                return ExceptionalResponse.failure();
            }
            marked.add(saved.response());
        }
        return ExceptionalResponse.success(List.copyOf(marked));
    }

    private ExceptionalResponse<List<AetherPersisted<ChannelDto>>> accessibleChannels(final AuthPrincipal principal) {
        final var active = channels.listActive();
        if (active.wasError()) {
            return ExceptionalResponse.failure();
        }
        final var allowed = new ArrayList<AetherPersisted<ChannelDto>>();
        for (final var channel : active.response()) {
            if (canAccess(principal, channel)) {
                allowed.add(channel);
            }
        }
        return ExceptionalResponse.success(allowed);
    }

    private boolean canAccess(final AuthPrincipal principal, final AetherPersisted<ChannelDto> channel) {
        return authorization.canAccessChannel(
                principal, channel.metadata().id(), PUBLIC_VISIBILITY.equals(channel.resource().visibility()));
    }

    private ExceptionalResponse<AetherPersisted<MessageDto>> readAccessibleMessage(
            final UUID messageId, final Set<String> accessibleChannelIds) {
        final var read = messages.read(messageId.toString());
        if (read.wasError() || !accessibleChannelIds.contains(read.response().resource().channelId())) {
            return ExceptionalResponse.failure();
        }
        return ExceptionalResponse.success(read.response());
    }

    private ExceptionalResponse<ResolvedMark> resolveMarkTarget(final String channelId, final String upTo) {
        if (Objects.isNull(upTo) || upTo.isBlank()) {
            final var loaded = messages.load(channelId, false);
            if (loaded.wasError()) {
                return ExceptionalResponse.failure();
            }
            AetherPersisted<MessageDto> newest = null;
            for (final var item : loaded.response()) {
                if (hiddenFromUnread(item.resource(), false)) {
                    continue;
                }
                if (Objects.isNull(newest) || NEWEST_FIRST.compare(item, newest) < 0) {
                    newest = item;
                }
            }
            if (Objects.isNull(newest)) {
                return ExceptionalResponse.success(ResolvedMark.none());
            }
            return ExceptionalResponse.success(ResolvedMark.of(
                    MessageCursor.of(newest.metadata().createdAt(), newest.metadata().id())));
        }

        final var trimmed = upTo.trim();
        final var asUuid = ExceptionalSupplier.of(() -> UUID.fromString(trimmed)).execute();
        if (asUuid.wasNoError()) {
            final var found = messages.read(asUuid.response().toString());
            if (found.wasError() || !channelId.equals(found.response().resource().channelId())) {
                return ExceptionalResponse.failure();
            }
            if (isCursorNoOp(found.response().resource())) {
                return ExceptionalResponse.success(ResolvedMark.preserved());
            }
            final var persisted = found.response();
            return ExceptionalResponse.success(ResolvedMark.of(
                    MessageCursor.of(persisted.metadata().createdAt(), persisted.metadata().id())));
        }

        final var asCursor = ExceptionalSupplier.of(() -> MessageCursor.decode(trimmed)).execute();
        if (asCursor.wasNoError()) {
            final var decoded = asCursor.response();
            final var found = messages.read(decoded.id());
            if (found.wasError() || !channelId.equals(found.response().resource().channelId())) {
                return ExceptionalResponse.failure();
            }
            if (isCursorNoOp(found.response().resource())) {
                return ExceptionalResponse.success(ResolvedMark.preserved());
            }
            // Always derive the stored cursor from persisted metadata so a forged cursor
            // timestamp cannot wedge the monotonic cursor in the future.
            final var persisted = found.response();
            return ExceptionalResponse.success(ResolvedMark.of(
                    MessageCursor.of(persisted.metadata().createdAt(), persisted.metadata().id())));
        }
        return ExceptionalResponse.failure();
    }

    private ExceptionalResponse<MarkedCursor> upsertCursor(final String agentId, final String channelId,
            final String slug, final MessageCursor target) {
        final var lock = writeLocks.computeIfAbsent(agentId + ":" + channelId, key -> new Object());
        synchronized (lock) {
            for (int attempt = 0; attempt < WRITE_RETRY_LIMIT; attempt++) {
                final var existingMap = loadAgentCursorRecords(agentId);
                if (existingMap.wasError()) {
                    return ExceptionalResponse.failure();
                }
                final var existing = existingMap.response().get(channelId);
                final var result = upsertWithExisting(agentId, channelId, slug, target, existing);
                if (result.wasNoError()) {
                    return result;
                }
            }
            return ExceptionalResponse.failure();
        }
    }

    private ExceptionalResponse<MarkedCursor> upsertWithExisting(final String agentId, final String channelId,
            final String slug, final MessageCursor target, final AetherPersisted<ReadCursorDto> existing) {
        if (Objects.nonNull(existing)) {
            final var currentDecoded = ExceptionalSupplier.of(
                    () -> MessageCursor.decode(existing.resource().lastReadCursor())).execute();
            if (currentDecoded.wasNoError() && !target.isNewerThan(currentDecoded.response())) {
                return ExceptionalResponse.success(new MarkedCursor(
                        channelId, slug, existing.resource().lastReadMessageId(), existing.resource().lastReadCursor()));
            }
            final var encoded = target.encode();
            final var dto = new ReadCursorDto(agentId, channelId, target.id(), encoded);
            final var updated = cursors.update(e -> { }, AetherPrincipal.system(), existing.metadata().id(),
                    dto, existing.metadata().version(), UpdateOptions.defaults());
            if (updated.wasError()) {
                return ExceptionalResponse.failure();
            }
            return ExceptionalResponse.success(new MarkedCursor(channelId, slug, target.id(), encoded));
        }

        final var encoded = target.encode();
        final var dto = new ReadCursorDto(agentId, channelId, target.id(), encoded);
        final var created = cursors.create(e -> { }, AetherPrincipal.system(), dto);
        if (created.wasError()) {
            return ExceptionalResponse.failure();
        }
        return ExceptionalResponse.success(new MarkedCursor(channelId, slug, target.id(), encoded));
    }

    private ExceptionalResponse<Map<String, MessageCursor>> loadAgentCursors(final String agentId) {
        final var records = loadAgentCursorRecords(agentId);
        if (records.wasError()) {
            return ExceptionalResponse.failure();
        }
        final var map = new HashMap<String, MessageCursor>();
        for (final var entry : records.response().entrySet()) {
            final var decoded = ExceptionalSupplier.of(
                    () -> MessageCursor.decode(entry.getValue().resource().lastReadCursor())).execute();
            if (decoded.wasNoError()) {
                map.put(entry.getKey(), decoded.response());
            }
        }
        return ExceptionalResponse.success(map);
    }

    private ExceptionalResponse<Map<String, AetherPersisted<ReadCursorDto>>> loadAgentCursorRecords(
            final String agentId) {
        final var listed = cursors.list(e -> { }, AetherPrincipal.system());
        if (listed.wasError()) {
            return ExceptionalResponse.failure();
        }
        final var byChannel = new HashMap<String, AetherPersisted<ReadCursorDto>>();
        for (final var item : listed.response()) {
            if (agentId.equals(item.resource().agentId())) {
                byChannel.merge(item.resource().channelId(), item, ReadCursorService::newerCursorRecord);
            }
        }
        return ExceptionalResponse.success(byChannel);
    }

    private static AetherPersisted<ReadCursorDto> newerCursorRecord(
            final AetherPersisted<ReadCursorDto> left,
            final AetherPersisted<ReadCursorDto> right) {
        final var leftDecoded = ExceptionalSupplier.of(
                () -> MessageCursor.decode(left.resource().lastReadCursor())).execute();
        final var rightDecoded = ExceptionalSupplier.of(
                () -> MessageCursor.decode(right.resource().lastReadCursor())).execute();
        if (leftDecoded.wasError()) {
            return right;
        }
        if (rightDecoded.wasError()) {
            return left;
        }
        return rightDecoded.response().isNewerThan(leftDecoded.response()) ? right : left;
    }

    private ExceptionalResponse<MarkedCursor> storedCursor(final String agentId, final String channelId,
            final String slug) {
        final var records = loadAgentCursorRecords(agentId);
        if (records.wasError()) {
            return ExceptionalResponse.failure();
        }
        final var existing = records.response().get(channelId);
        if (Objects.isNull(existing)) {
            return ExceptionalResponse.success(new MarkedCursor(channelId, slug, null, null));
        }
        return ExceptionalResponse.success(new MarkedCursor(channelId, slug, existing.resource().lastReadMessageId(),
                existing.resource().lastReadCursor()));
    }

    private static boolean hiddenFromUnread(final MessageDto message, final boolean includeArchived) {
        if (message.isSummary()) {
            return true;
        }
        if (message.isArchived()) {
            return !includeArchived;
        }
        return message.suppressesUnread();
    }

    private static boolean isCursorNoOp(final MessageDto message) {
        return message.isArchived() || message.isSummary();
    }

    private static Set<String> channelSlugSet(final String slugList) {
        final var normalized = WakeRules.normalizeSlugs(slugList);
        return normalized == null ? Set.of() : Set.of(normalized.split(","));
    }

    /**
     * Whether one unread message outside the notify list still notifies the agent: it mentions the
     * agent by name, or it is a reply in a thread the agent started or has posted in. Tombstones
     * and the agent's own messages never notify, mirroring the wake selector.
     */
    private static boolean humanNotifiable(final AetherPersisted<MessageDto> message, final String agentId,
            final String agentName, final List<String> messageIds, final List<String> threadIds,
            final List<String> authors) {
        final var dto = message.resource();
        if (Boolean.TRUE.equals(dto.deleted()) || agentId.equals(dto.authorAgentId())) {
            return false;
        }
        if (agentName != null && WakeRules.extractMentions(dto.body())
                .contains(agentName.trim().toLowerCase(Locale.ROOT))) {
            return true;
        }
        final var rootId = dto.threadId() != null ? dto.threadId() : dto.parentMessageId();
        return rootId != null
                && WakeRelevance.participants(rootId, messageIds, threadIds, authors).contains(agentId);
    }

    private static void filterUnread(final List<AetherPersisted<MessageDto>> list,
            final AfterBound explicitAfter, final MessageCursor storedCursor) {
        if (Objects.nonNull(explicitAfter)) {
            list.removeIf(m -> !explicitAfter.matches(m.metadata().createdAt(), m.metadata().id()));
        } else if (Objects.nonNull(storedCursor)) {
            list.removeIf(m -> !MessageCursor.of(m.metadata().createdAt(), m.metadata().id()).isNewerThan(storedCursor));
        }
    }

    /**
     * A mark-read target. {@code unchanged} means the stored cursor must be left as it is.
     *
     * @param cursor cursor to store, or null when there is nothing to mark
     * @param unchanged true when the call is a no-op success
     */
    private record ResolvedMark(MessageCursor cursor, boolean preserve) {
        private static ResolvedMark none() {
            return new ResolvedMark(null, false);
        }

        private static ResolvedMark preserved() {
            return new ResolvedMark(null, true);
        }

        private static ResolvedMark of(final MessageCursor cursor) {
            return new ResolvedMark(cursor, false);
        }
    }
}
