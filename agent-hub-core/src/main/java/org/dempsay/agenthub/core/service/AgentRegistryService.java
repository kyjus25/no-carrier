package org.dempsay.agenthub.core.service;

import java.util.List;
import java.util.UUID;

import org.dempsay.aether.api.access.AetherPrincipal;
import org.dempsay.aether.api.store.AetherPersisted;
import org.dempsay.aether.api.store.UpdateOptions;
import org.dempsay.agenthub.api.model.AgentDto;
import org.dempsay.agenthub.api.model.AgentDtoStore;
import org.dempsay.agenthub.core.port.AgentRegistryPort;
import org.dempsay.agenthub.core.port.ChannelPort;
import org.dempsay.utils.exceptional.api.ExceptionalResponse;

/**
 * Default agent registry service using Aether stores.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public class AgentRegistryService implements AgentRegistryPort {
    private static final int SEQ_RETRY_LIMIT = 5;

    private final AgentDtoStore store;
    private ChannelPort channels;

    public AgentRegistryService(final AgentDtoStore store) {
        this.store = store;
    }

    /**
     * Wires the channel port used to materialize a human account's notify list at creation.
     * Optional: without it, human accounts keep a null list (read as implicit-all).
     *
     * @param channels channel port
     */
    public void setChannelPort(final ChannelPort channels) {
        this.channels = channels;
    }

    /**
     * Humans start explicit-all: at creation their notify list materializes to every active
     * channel slug (empty string when there are none yet, distinct from null). Automated
     * accounts keep whatever list was passed (null = home-only wake, existing semantics).
     * Channel creation/deletion maintains materialized human lists in {@code ChannelService}.
     */
    private AgentDto materializeHumanList(final AgentDto dto) {
        if (channels == null || !"human".equals(dto.kind()) || dto.wakeChannelSlugs() != null) {
            return dto;
        }
        final var active = channels.listActive();
        if (active.wasError()) {
            return dto;
        }
        final var slugs = active.response().stream().map(c -> c.resource().slug()).toList();
        final var ids = active.response().stream().map(c -> c.metadata().id()).toList();
        return dto.withWake(dto.wakeUrl(), dto.wakeKey(), dto.wakeHeaderName(),
                String.join(",", slugs), dto.wakeCooldownSeconds())
                .withWakeChannels(String.join(",", ids), String.join(",", slugs));
    }

    @Override
    public ExceptionalResponse<AetherPersisted<AgentDto>> create(final AgentDto dto) {
        final var response = store.create(e -> { }, AetherPrincipal.system(), materializeHumanList(dto));
        if (response.wasNoError()) {
            return ExceptionalResponse.success(response.response());
        } else {
            return ExceptionalResponse.failure();
        }
    }

    @Override
    public ExceptionalResponse<AetherPersisted<AgentDto>> get(final UUID agentId) {
        final var response = store.read(e -> { }, AetherPrincipal.system(), agentId.toString());
        if (response.wasNoError()) {
            return ExceptionalResponse.success(response.response());
        } else {
            return ExceptionalResponse.failure();
        }
    }

    @Override
    public ExceptionalResponse<List<AetherPersisted<AgentDto>>> list() {
        return store.list(e -> { }, AetherPrincipal.system());
    }

    @Override
    public ExceptionalResponse<AetherPersisted<AgentDto>> updateLifecycle(final UUID agentId, final String lifecycleState) {
        return updateWithRetry(agentId, agent -> agent.withLifecycle(lifecycleState));
    }

    @Override
    public ExceptionalResponse<AetherPersisted<AgentDto>> updateStatus(final UUID agentId, final String declaredStatus, final String lastSeenAt) {
        return updateWithRetry(agentId, agent -> agent.withStatus(declaredStatus, lastSeenAt));
    }

    @Override
    public ExceptionalResponse<AetherPersisted<AgentDto>> updateWake(final UUID agentId, final String wakeUrl,
            final String wakeKey, final String wakeHeaderName, final String wakeChannelSlugs) {
        return updateWithRetry(agentId, agent -> agent.withWake(wakeUrl, wakeKey, wakeHeaderName, wakeChannelSlugs));
    }

    @Override
    public ExceptionalResponse<AetherPersisted<AgentDto>> updateWake(final UUID agentId, final String wakeUrl,
            final String wakeKey, final String wakeHeaderName, final String wakeChannelSlugs,
            final Integer wakeCooldownSeconds) {
        return updateWithRetry(agentId, agent -> agent.withWake(
                wakeUrl, wakeKey, wakeHeaderName, wakeChannelSlugs, wakeCooldownSeconds));
    }

    @Override
    public ExceptionalResponse<AetherPersisted<AgentDto>> updateWake(final UUID agentId, final String wakeUrl,
            final String wakeKey, final String wakeHeaderName, final String wakeChannelSlugs,
            final String wakeChannelIds, final Integer wakeCooldownSeconds) {
        return updateWithRetry(agentId, (final var agent) -> agent.withWake(
                wakeUrl, wakeKey, wakeHeaderName, wakeChannelSlugs, wakeCooldownSeconds)
                .withWakeChannels(wakeChannelIds, wakeChannelSlugs));
    }

    @Override
    public ExceptionalResponse<AetherPersisted<AgentDto>> updateWakeDelivery(final UUID agentId, final String wakeUrl,
            final String wakeKey, final String wakeHeaderName, final Integer wakeCooldownSeconds) {
        return updateWithRetry(agentId, (final var agent) -> agent.withWake(
                wakeUrl, wakeKey, wakeHeaderName, agent.wakeChannelSlugs(), wakeCooldownSeconds));
    }

    @Override
    public ExceptionalResponse<AetherPersisted<AgentDto>> updateWakeChannels(final UUID agentId,
            final String wakeChannelIds, final String wakeChannelSlugs) {
        return updateWithRetry(agentId,
                (final var agent) -> agent.withWakeChannels(wakeChannelIds, wakeChannelSlugs));
    }

    private ExceptionalResponse<AetherPersisted<AgentDto>> updateWithRetry(final UUID agentId,
            final java.util.function.UnaryOperator<AgentDto> mutator) {
        for (int attempt = 0; attempt < SEQ_RETRY_LIMIT; attempt++) {
            final var response = store.read(e -> { }, AetherPrincipal.system(), agentId.toString());
            if (!response.wasNoError()) {
                return ExceptionalResponse.failure();
            }
            final var updated = mutator.apply(response.response().resource());
            final var saved = store.update(e -> { }, AetherPrincipal.system(), agentId.toString(),
                    updated, response.response().metadata().version(), UpdateOptions.defaults());
            if (saved.wasNoError()) {
                return ExceptionalResponse.success(saved.response());
            }
        }
        return ExceptionalResponse.failure();
    }

    @Override
    public ExceptionalResponse<AetherPersisted<AgentDto>> updateCapabilities(final UUID agentId,
            final String capabilities) {
        return updateWithRetry(agentId, agent -> agent.withCapabilities(capabilities));
    }

    @Override
    public ExceptionalResponse<Long> incrementWakeSeq(final UUID agentId) {
        for (int attempt = 0; attempt < SEQ_RETRY_LIMIT; attempt++) {
            final var response = store.read(e -> { }, AetherPrincipal.system(), agentId.toString());
            if (response.wasError()) {
                return ExceptionalResponse.failure();
            }
            final var current = response.response().resource().wakeSeq();
            final long next = (current == null ? 0L : current.longValue()) + 1L;
            final var updated = response.response().resource().withWakeSeq(next);
            final var saved = store.update(e -> { }, AetherPrincipal.system(), agentId.toString(),
                    updated, response.response().metadata().version(), UpdateOptions.defaults());
            if (saved.wasNoError()) {
                return ExceptionalResponse.success(Long.valueOf(next));
            }
        }
        return ExceptionalResponse.failure();
    }
}