package org.dempsay.agenthub.core.service;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.UnaryOperator;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import org.dempsay.aether.api.access.AetherPrincipal;
import org.dempsay.aether.api.store.AetherPersisted;
import org.dempsay.aether.api.store.UpdateOptions;
import org.dempsay.agenthub.api.model.AgentDto;
import org.dempsay.agenthub.api.model.ChannelDto;
import org.dempsay.agenthub.api.model.ChannelDtoStore;
import org.dempsay.agenthub.core.IdList;
import org.dempsay.agenthub.core.WakeRules;
import org.dempsay.agenthub.core.port.AgentRegistryPort;
import org.dempsay.agenthub.core.port.ChannelPort;
import org.dempsay.agenthub.core.port.Outcome;
import org.dempsay.utils.exceptional.api.ExceptionalResponse;
import org.dempsay.utils.exceptional.api.ExceptionalSupplier;

/**
 * Default channel service using Aether stores.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public class ChannelService implements ChannelPort {
    private static final String NOT_FOUND = "NOT_FOUND";
    private static final String CONFLICT = "CONFLICT";
    private static final String INTERNAL = "INTERNAL";
    private static final String VALIDATION = "VALIDATION";
    private static final Pattern SLUG = Pattern.compile("[a-z0-9]+(?:-[a-z0-9]+)*");
    private static final int MAX_SLUG_LENGTH = 64;
    private static final int MAX_NAME_LENGTH = 100;

    private final ChannelDtoStore store;
    private final Object slugLock = new Object();
    private AgentRegistryPort agents;

    public ChannelService(final ChannelDtoStore store) {
        this.store = store;
    }

    /**
     * Wires the agent registry used to maintain materialized human notify lists when channels
     * come and go. Optional: without it, lists are left as stored (used by unit tests).
     *
     * @param agents agent registry port
     */
    public void setAgentRegistry(final AgentRegistryPort agents) {
        this.agents = agents;
    }

    @Override
    public ExceptionalResponse<AetherPersisted<ChannelDto>> create(final ChannelDto dto) {
        synchronized (slugLock) {
            final var existing = store.list((final var e) -> { }, AetherPrincipal.system());
            if (existing.wasError()
                    || existing.response().stream().anyMatch((final var c) -> c.resource().answersTo(dto.slug()))) {
                return ExceptionalResponse.failure();
            }
            final var response = store.create(e -> { }, AetherPrincipal.system(), dto);
            if (response.wasNoError()) {
                maintainCreated(dto.slug(), response.response().metadata().id());
                return ExceptionalResponse.success(response.response());
            } else {
                return ExceptionalResponse.failure();
            }
        }
    }

    /**
     * Keeps human notify lists explicit-all: a human whose list is materialized gains the new
     * slug, and a human still on the implicit-all null list materializes to every active slug.
     * Automated accounts are never touched — their wake extras keep existing semantics.
     * Best-effort: maintenance failures never fail channel creation.
     */
    private void maintainCreated(final String slug, final String channelId) {
        if (agents == null || slug == null || slug.isBlank()) {
            return;
        }
        final var all = agents.list();
        if (all.wasError()) {
            return;
        }
        final var active = listActive();
        final List<String> activeSlugs = active.wasNoError()
                ? active.response().stream().map(c -> c.resource().slug()).toList() : List.of(slug);
        final List<String> activeIds = active.wasNoError()
                ? active.response().stream().map(c -> c.metadata().id()).toList() : List.of(channelId);
        for (final var persisted : all.response()) {
            final var dto = persisted.resource();
            if (!"human".equals(dto.kind())) {
                continue;
            }
            final var current = dto.wakeChannelSlugs();
            final var next = current == null
                    ? String.join(",", activeSlugs)
                    : WakeRules.normalizeSlugs(current + "," + slug);
            final var idSet = new LinkedHashSet<>(
                    dto.wakeChannelIds() == null ? activeIds : IdList.split(dto.wakeChannelIds()));
            idSet.add(channelId);
            updateHumanList(persisted, dto, next, IdList.join(new ArrayList<>(idSet)));
        }
    }

    /**
     * Removes a deleted channel's slug from materialized human notify lists (explicit empty
     * when it was the last one). Implicit-all (null) lists are left alone.
     */
    private void maintainDeleted(final String slug, final String channelId) {
        if (agents == null || slug == null || slug.isBlank()) {
            return;
        }
        final var all = agents.list();
        if (all.wasError()) {
            return;
        }
        for (final var persisted : all.response()) {
            final var dto = persisted.resource();
            if (!"human".equals(dto.kind()) || dto.wakeChannelSlugs() == null) {
                continue;
            }
            final var set = new LinkedHashSet<>(slugSet(dto.wakeChannelSlugs()));
            if (!set.remove(slug.toLowerCase(Locale.ROOT))) {
                continue;
            }
            final var idSet = new LinkedHashSet<>(IdList.split(dto.wakeChannelIds()));
            idSet.remove(channelId);
            updateHumanList(persisted, dto, String.join(",", set), IdList.join(new ArrayList<>(idSet)));
        }
    }

    private void updateHumanList(final AetherPersisted<AgentDto> persisted, final AgentDto dto,
            final String csv, final String idsCsv) {
        final var parsed = ExceptionalSupplier.of(() -> UUID.fromString(persisted.metadata().id())).execute();
        if (parsed.wasError()) {
            return;
        }
        agents.updateWake(parsed.response(), dto.wakeUrl(), dto.wakeKey(), dto.wakeHeaderName(), csv, idsCsv,
                dto.wakeCooldownSeconds());
    }

    private static List<String> slugSet(final String csv) {
        final var normalized = WakeRules.normalizeSlugs(csv);
        return normalized == null ? List.of() : List.of(normalized.split(","));
    }

    @Override
    public ExceptionalResponse<AetherPersisted<ChannelDto>> get(final UUID channelId) {
        final var response = store.read(e -> { }, AetherPrincipal.system(), channelId.toString());
        if (response.wasNoError()) {
            return ExceptionalResponse.success(response.response());
        } else {
            return ExceptionalResponse.failure();
        }
    }

    @Override
    public ExceptionalResponse<AetherPersisted<ChannelDto>> getBySlug(final String slug) {
        final var response = store.list(e -> { }, AetherPrincipal.system());
        if (response.wasNoError()) {
            return response.response().stream()
                .filter((final var c) -> c.resource().answersTo(slug))
                .filter(c -> !Boolean.TRUE.equals(c.resource().deleted()))
                .findFirst()
                .map(ExceptionalResponse::success)
                .orElse(ExceptionalResponse.failure());
        } else {
            return ExceptionalResponse.failure();
        }
    }

    @Override
    public ExceptionalResponse<AetherPersisted<ChannelDto>> getBySlugAny(final String slug) {
        final var response = store.list((final var e) -> { }, AetherPrincipal.system());
        if (response.wasError()) {
            return ExceptionalResponse.failure();
        }
        return response.response().stream()
                .filter((final var c) -> c.resource().answersTo(slug))
                .findFirst()
                .map(ExceptionalResponse::success)
                .orElse(ExceptionalResponse.failure());
    }

    @Override
    public ExceptionalResponse<List<AetherPersisted<ChannelDto>>> listPublic() {
        final var response = store.list(e -> { }, AetherPrincipal.system());
        if (response.wasError()) {
            return ExceptionalResponse.failure();
        }
        return ExceptionalResponse.success(response.response().stream()
            .filter(c -> "public".equals(c.resource().visibility()))
            .filter(c -> !c.resource().isDeleted() && !c.resource().isArchived())
            .collect(Collectors.toList()));
    }

    @Override
    public ExceptionalResponse<List<AetherPersisted<ChannelDto>>> listActive() {
        final var response = store.list(e -> { }, AetherPrincipal.system());
        if (response.wasError()) {
            return ExceptionalResponse.failure();
        }
        return ExceptionalResponse.success(response.response().stream()
            .filter(c -> !c.resource().isDeleted() && !c.resource().isArchived())
            .collect(Collectors.toList()));
    }

    @Override
    public ExceptionalResponse<List<AetherPersisted<ChannelDto>>> listArchived() {
        final var response = store.list((final var e) -> { }, AetherPrincipal.system());
        if (response.wasError()) {
            return ExceptionalResponse.failure();
        }
        return ExceptionalResponse.success(response.response().stream()
            .filter((final var c) -> !c.resource().isDeleted() && c.resource().isArchived())
            .collect(Collectors.toList()));
    }

    @Override
    public ExceptionalResponse<AetherPersisted<ChannelDto>> updateName(final UUID channelId, final String name) {
        final var response = store.read(e -> { }, AetherPrincipal.system(), channelId.toString());
        if (!response.wasNoError()) {
            return ExceptionalResponse.failure();
        }

        var channel = response.response().resource();
        var updated = new ChannelDto(
                channel.slug(),
                name,
                channel.visibility(),
                channel.createdByAgentId(),
                channel.deleted(),
                channel.deletedAt(),
                channel.deletedByAgentId(),
                channel.restoredAt(),
                channel.restoredByAgentId(),
                channel.agentInstructions(),
                channel.archived(),
                channel.archivedAt(),
                channel.archivedByAgentId(),
                channel.previousSlugs());

        final var updateResponse = store.update(e -> { }, AetherPrincipal.system(), channelId.toString(),
                updated, response.response().metadata().version(), UpdateOptions.defaults());
        if (updateResponse.wasNoError()) {
            return ExceptionalResponse.success(updateResponse.response());
        } else {
            return ExceptionalResponse.failure();
        }
    }


    @Override
    public ExceptionalResponse<AetherPersisted<ChannelDto>> updateAgentInstructions(final UUID channelId,
            final String agentInstructions) {
        final var response = store.read(e -> { }, AetherPrincipal.system(), channelId.toString());
        if (!response.wasNoError()) {
            return ExceptionalResponse.failure();
        }
        final var channel = response.response().resource();
        final var updated = new ChannelDto(
                channel.slug(),
                channel.name(),
                channel.visibility(),
                channel.createdByAgentId(),
                channel.deleted(),
                channel.deletedAt(),
                channel.deletedByAgentId(),
                channel.restoredAt(),
                channel.restoredByAgentId(),
                agentInstructions,
                channel.archived(),
                channel.archivedAt(),
                channel.archivedByAgentId(),
                channel.previousSlugs());
        final var updateResponse = store.update(e -> { }, AetherPrincipal.system(), channelId.toString(),
                updated, response.response().metadata().version(), UpdateOptions.defaults());
        if (updateResponse.wasNoError()) {
            return ExceptionalResponse.success(updateResponse.response());
        }
        return ExceptionalResponse.failure();
    }

    @Override
    public ExceptionalResponse<AetherPersisted<ChannelDto>> delete(final UUID channelId, final String deletedByAgentId, final String deletedAt) {
        final var response = store.read(e -> { }, AetherPrincipal.system(), channelId.toString());
        if (!response.wasNoError()) {
            return ExceptionalResponse.failure();
        }

        var channel = response.response().resource();
        var updated = new ChannelDto(
                channel.slug(),
                channel.name(),
                channel.visibility(),
                channel.createdByAgentId(),
                true,
                deletedAt,
                deletedByAgentId,
                null,
                null,
                channel.agentInstructions(),
                channel.archived(),
                channel.archivedAt(),
                channel.archivedByAgentId(),
                channel.previousSlugs());

        final var updateResponse = store.update(e -> { }, AetherPrincipal.system(), channelId.toString(),
                updated, response.response().metadata().version(), UpdateOptions.defaults());
        if (updateResponse.wasNoError()) {
            maintainDeleted(channel.slug(), channelId.toString());
            return ExceptionalResponse.success(updateResponse.response());
        } else {
            return ExceptionalResponse.failure();
        }
    }

    @Override
    public Outcome<AetherPersisted<ChannelDto>> archive(final UUID channelId, final String archivedByAgentId,
            final String archivedAt) {
        return transition(channelId, (final ChannelDto channel) -> {
            if (channel.isDeleted()) {
                return "The channel is deleted";
            }
            return channel.isArchived() ? "The channel is already archived" : null;
        }, (final ChannelDto channel) -> channel.archive(archivedAt, archivedByAgentId));
    }

    @Override
    public Outcome<AetherPersisted<ChannelDto>> unarchive(final UUID channelId) {
        return transition(channelId, (final ChannelDto channel) -> {
            if (channel.isDeleted()) {
                return "The channel is deleted";
            }
            return channel.isArchived() ? null : "The channel is not archived";
        }, ChannelDto::unarchive);
    }

    @Override
    public Outcome<AetherPersisted<ChannelDto>> updateVisibility(final UUID channelId, final String visibility) {
        return transition(channelId, (final ChannelDto channel) ->
                visibility.equals(channel.visibility()) ? "The channel is already " + visibility : null,
                (final ChannelDto channel) -> channel.withVisibility(visibility));
    }

    @Override
    public Outcome<AetherPersisted<ChannelDto>> rename(final UUID channelId, final String newSlug,
            final String requestedName) {
        final var newName = Objects.isNull(requestedName) ? null : requestedName.trim();
        if (Objects.isNull(newSlug) || newSlug.length() > MAX_SLUG_LENGTH || !SLUG.matcher(newSlug).matches()) {
            return Outcome.fail(VALIDATION, "slug must be lowercase letters and digits separated by single hyphens,"
                    + " at most " + MAX_SLUG_LENGTH + " characters");
        }
        if (Objects.nonNull(newName) && (newName.isBlank() || newName.length() > MAX_NAME_LENGTH)) {
            return Outcome.fail(VALIDATION, "name must be 1 to " + MAX_NAME_LENGTH + " characters");
        }
        synchronized (slugLock) {
            final var listed = store.list((final var e) -> { }, AetherPrincipal.system());
            if (listed.wasError()) {
                return Outcome.fail(INTERNAL, "Failed to read the channels");
            }
            final var current = listed.response().stream()
                    .filter((final var c) -> channelId.toString().equals(c.metadata().id()))
                    .findFirst();
            if (current.isEmpty()) {
                return Outcome.fail(NOT_FOUND, "Channel not found");
            }
            final var channel = current.get().resource();
            if (newSlug.equals(channel.slug())) {
                return Outcome.fail(CONFLICT, "The channel already has that slug");
            }
            if (listed.response().stream().anyMatch((final var c) -> c.resource().answersTo(newSlug))) {
                return Outcome.fail(CONFLICT, "That slug is taken or reserved by a channel's old slug");
            }
            final var renamed = channel.rename(newSlug, newName);
            if (Objects.nonNull(renamed.previousSlugs()) && renamed.previousSlugs().length() > IdList.MAX_CHARS) {
                return Outcome.fail(CONFLICT, "The channel has no room left to reserve another old slug");
            }
            final var updated = store.update((final var e) -> { }, AetherPrincipal.system(), channelId.toString(),
                    renamed, current.get().metadata().version(), UpdateOptions.defaults());
            if (updated.wasError()) {
                return Outcome.fail(INTERNAL, "Failed to rename the channel");
            }
            return Outcome.ok(updated.response());
        }
    }

    @Override
    public Outcome<AetherPersisted<ChannelDto>> restore(final UUID channelId, final String restoredByAgentId,
            final String restoredAt) {
        return transition(channelId, (final ChannelDto channel) ->
                channel.isDeleted() ? null : "The channel is not deleted",
                (final ChannelDto channel) -> channel.restore(restoredAt, restoredByAgentId));
    }

    private Outcome<AetherPersisted<ChannelDto>> transition(final UUID channelId,
            final Function<ChannelDto, String> conflict, final UnaryOperator<ChannelDto> change) {
        final var response = store.read(e -> { }, AetherPrincipal.system(), channelId.toString());
        if (response.wasError()) {
            return Outcome.fail(NOT_FOUND, "Channel not found");
        }
        final var problem = conflict.apply(response.response().resource());
        if (Objects.nonNull(problem)) {
            return Outcome.fail(CONFLICT, problem);
        }
        final var updated = store.update(e -> { }, AetherPrincipal.system(), channelId.toString(),
                change.apply(response.response().resource()), response.response().metadata().version(),
                UpdateOptions.defaults());
        if (updated.wasError()) {
            return Outcome.fail(INTERNAL, "Failed to update the channel");
        }
        return Outcome.ok(updated.response());
    }
}
