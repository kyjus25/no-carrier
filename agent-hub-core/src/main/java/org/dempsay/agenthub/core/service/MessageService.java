package org.dempsay.agenthub.core.service;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;

import org.dempsay.aether.api.access.AetherPrincipal;
import org.dempsay.aether.api.store.AetherPersisted;
import org.dempsay.aether.api.store.UpdateOptions;
import org.dempsay.agenthub.api.model.MessageDto;
import org.dempsay.agenthub.api.model.MessageDtoStore;
import org.dempsay.agenthub.core.WakeRules;
import org.dempsay.agenthub.core.port.MessagePort;
import org.dempsay.agenthub.core.port.NotificationPort;
import org.dempsay.agenthub.core.port.PostedMessage;
import org.dempsay.utils.exceptional.api.ExceptionalResponse;
import org.dempsay.utils.exceptional.api.ExceptionalSupplier;

/**
 * Default message service using Aether stores.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public class MessageService implements MessagePort {
    private final MessageDtoStore store;
    private final NotificationPort notifications;

    public MessageService(final MessageDtoStore store, final NotificationPort notifications) {
        this.store = store;
        this.notifications = notifications;
    }

    @Override
    public ExceptionalResponse<AetherPersisted<MessageDto>> create(final MessageDto dto) {
        final var response = store.create(e -> { }, AetherPrincipal.system(), dto);
        if (response.wasNoError()) {
            notifyPosted(response.response());
            return ExceptionalResponse.success(response.response());
        } else {
            return ExceptionalResponse.failure();
        }
    }

    @Override
    public ExceptionalResponse<AetherPersisted<MessageDto>> reply(final MessageDto dto) {
        if (dto.parentMessageId() == null || dto.parentMessageId().isBlank()) {
            return ExceptionalResponse.failure();
        }

        final var parent = store.read(e -> { }, AetherPrincipal.system(), dto.parentMessageId());
        if (parent.wasError()) {
            return ExceptionalResponse.failure();
        }

        final var parentMessage = parent.response().resource();
        final String threadId;
        if (parentMessage.threadId() == null || parentMessage.threadId().isBlank()) {
            threadId = dto.parentMessageId();
        } else {
            threadId = parentMessage.threadId();
        }

        final var replyDto = new MessageDto(
                dto.channelId(),
                threadId,
                dto.parentMessageId(),
                dto.authorAgentId(),
                dto.body(),
                dto.format(),
                dto.deleted(),
                dto.deletedAt(),
                dto.deletedByAgentId());

        final var response = store.create(e -> { }, AetherPrincipal.system(), replyDto);
        if (response.wasNoError()) {
            notifyPosted(response.response());
            return ExceptionalResponse.success(response.response());
        } else {
            return ExceptionalResponse.failure();
        }
    }

    /**
     * Tells listeners about a stored message. Listeners must not throw; the message is already stored.
     */
    private void notifyPosted(final AetherPersisted<MessageDto> persisted) {
        final var message = persisted.resource();
        final var deleted = Boolean.TRUE.equals(message.deleted());
        notifications.notifyMessagePosted(new PostedMessage(
                persisted.metadata().id(),
                message.channelId(),
                message.threadId(),
                message.parentMessageId(),
                message.authorAgentId(),
                deleted,
                deleted ? java.util.Set.of() : WakeRules.extractMentions(message.body())));
    }

    @Override
    public ExceptionalResponse<AetherPersisted<MessageDto>> get(final UUID messageId) {
        final var response = store.read(e -> { }, AetherPrincipal.system(), messageId.toString());
        if (response.wasNoError()) {
            return ExceptionalResponse.success(response.response());
        } else {
            return ExceptionalResponse.failure();
        }
    }

    @Override
    public ExceptionalResponse<List<AetherPersisted<MessageDto>>> list(final String channelId, final int limit, final String before, final String after) {
        final var decodedBefore = ExceptionalSupplier.of(() -> MessageCursor.decodeOptional(before)).execute();
        if (decodedBefore.wasError()) {
            return ExceptionalResponse.failure();
        }
        final MessageCursor beforeCursor = decodedBefore.response().orElse(null);

        final AfterBound afterBound;
        if (Objects.nonNull(after) && !after.isBlank()) {
            final var parsedAfter = AfterBound.parse(after, this::get, channelId);
            if (parsedAfter.wasError()) {
                return ExceptionalResponse.failure();
            }
            afterBound = parsedAfter.response();
        } else {
            afterBound = null;
        }

        final var response = store.list(e -> { }, AetherPrincipal.system());
        if (!response.wasNoError()) {
            return ExceptionalResponse.failure();
        }

        final List<AetherPersisted<MessageDto>> messages = new ArrayList<>();
        response.response().forEach(m -> {
            if (channelId.equals(m.resource().channelId())) {
                messages.add(m);
            }
        });

        // Sort by (createdAt, id) descending - newest first
        messages.sort(Comparator
            .comparing((AetherPersisted<MessageDto> m) -> m.metadata().createdAt())
            .thenComparing((AetherPersisted<MessageDto> m) -> m.metadata().id())
            .reversed());

        // Cursor filtering is exclusive and compares the full (createdAt, id) position, so a
        // group of messages sharing a timestamp can never be skipped or repeated.
        if (Objects.nonNull(beforeCursor)) {
            messages.removeIf(m -> !MessageCursor.of(m.metadata().createdAt(), m.metadata().id()).isOlderThan(beforeCursor));
        }
        if (Objects.nonNull(afterBound)) {
            messages.removeIf(m -> !afterBound.matches(m.metadata().createdAt(), m.metadata().id()));
        }

        // Apply limit. For forward (`after`-only) pagination, keep newest-first wire order
        // but slice the oldest `effectiveLimit` unread messages so advancing to batch[0].cursor
        // never silently skips messages when more than `limit` are unread.
        final int effectiveLimit = Math.min(limit > 0 ? limit : 50, 100);
        if (Objects.nonNull(afterBound) && Objects.isNull(beforeCursor) && messages.size() > effectiveLimit) {
            return ExceptionalResponse.success(List.copyOf(
                    messages.subList(messages.size() - effectiveLimit, messages.size())));
        }
        return ExceptionalResponse.success(messages.stream()
            .limit(effectiveLimit)
            .collect(Collectors.toList()));
    }

    @Override
    public ExceptionalResponse<AetherPersisted<MessageDto>> delete(final UUID messageId, final String deletedByAgentId, final String deletedAt) {
        final var response = store.read(e -> { }, AetherPrincipal.system(), messageId.toString());
        if (!response.wasNoError()) {
            return ExceptionalResponse.failure();
        }

        var message = response.response().resource();
        var updated = new MessageDto(
                message.channelId(),
                message.threadId(),
                message.parentMessageId(),
                message.authorAgentId(),
                "",
                message.format(),
                true,
                deletedAt,
                deletedByAgentId);

        final var updateResponse = store.update(e -> { }, AetherPrincipal.system(), messageId.toString(),
                updated, response.response().metadata().version(), UpdateOptions.defaults());
        if (updateResponse.wasNoError()) {
            return ExceptionalResponse.success(updateResponse.response());
        } else {
            return ExceptionalResponse.failure();
        }
    }
}