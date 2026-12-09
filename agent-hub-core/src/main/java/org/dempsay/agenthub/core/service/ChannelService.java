package org.dempsay.agenthub.core.service;

import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Function;
import java.util.function.UnaryOperator;
import java.util.stream.Collectors;

import org.dempsay.aether.api.access.AetherPrincipal;
import org.dempsay.aether.api.store.AetherPersisted;
import org.dempsay.aether.api.store.UpdateOptions;
import org.dempsay.agenthub.api.model.ChannelDto;
import org.dempsay.agenthub.api.model.ChannelDtoStore;
import org.dempsay.agenthub.core.port.ChannelPort;
import org.dempsay.agenthub.core.port.Outcome;
import org.dempsay.utils.exceptional.api.ExceptionalResponse;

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

    private final ChannelDtoStore store;

    public ChannelService(final ChannelDtoStore store) {
        this.store = store;
    }

    @Override
    public ExceptionalResponse<AetherPersisted<ChannelDto>> create(final ChannelDto dto) {
        final var existing = store.list((final var e) -> { }, AetherPrincipal.system());
        if (existing.wasError()
                || existing.response().stream().anyMatch((final var c) -> dto.slug().equals(c.resource().slug()))) {
            return ExceptionalResponse.failure();
        }
        final var response = store.create(e -> { }, AetherPrincipal.system(), dto);
        if (response.wasNoError()) {
            return ExceptionalResponse.success(response.response());
        } else {
            return ExceptionalResponse.failure();
        }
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
                .filter(c -> slug.equals(c.resource().slug()))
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
                .filter((final var c) -> slug.equals(c.resource().slug()))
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
                channel.archivedByAgentId());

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
                channel.archivedByAgentId());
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
                channel.archivedByAgentId());

        final var updateResponse = store.update(e -> { }, AetherPrincipal.system(), channelId.toString(),
                updated, response.response().metadata().version(), UpdateOptions.defaults());
        if (updateResponse.wasNoError()) {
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
