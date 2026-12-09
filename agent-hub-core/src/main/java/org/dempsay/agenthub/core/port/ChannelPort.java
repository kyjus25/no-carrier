package org.dempsay.agenthub.core.port;

import java.util.List;
import java.util.UUID;

import org.dempsay.aether.api.store.AetherPersisted;
import org.dempsay.agenthub.api.model.ChannelDto;
import org.dempsay.utils.exceptional.api.ExceptionalResponse;

/**
 * Public channel operations.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public interface ChannelPort {
    /**
     * Create a new public channel.
     *
     * <p>Slugs are never reused: creation fails when any channel, including a deleted or archived one,
     * has ever held {@code dto.slug()}.
     *
     * @param dto channel data
     * @return created channel with metadata or failure
     */
    ExceptionalResponse<AetherPersisted<ChannelDto>> create(ChannelDto dto);

    /**
     * Get a channel by id.
     *
     * @param channelId channel metadata id
     * @return channel with metadata or failure
     */
    ExceptionalResponse<AetherPersisted<ChannelDto>> get(UUID channelId);

    /**
     * Get a channel by slug.
     *
     * @param slug channel slug
     * @return channel with metadata or failure
     */
    ExceptionalResponse<AetherPersisted<ChannelDto>> getBySlug(String slug);

    /**
     * Get a channel by slug, including a soft-deleted one. A slug belongs to its channel for good.
     *
     * @param slug channel slug
     * @return channel with metadata or failure when no channel ever held the slug
     * @since 1.0.0
     */
    ExceptionalResponse<AetherPersisted<ChannelDto>> getBySlugAny(String slug);

    /**
     * List all public channels.
     *
     * @return list of channels with metadata
     */
    ExceptionalResponse<List<AetherPersisted<ChannelDto>>> listPublic();

    /**
     * List all non-deleted channels (public and private). Callers must enforce
     * {@link AuthorizationPort#canAccessChannel(AuthPrincipal, String, boolean)}.
     *
     * @return list of active channels with metadata
     * @since 1.0.0
     */
    ExceptionalResponse<List<AetherPersisted<ChannelDto>>> listActive();

    /**
     * Update channel display name.
     *
     * @param channelId channel metadata id
     * @param name new display name
     * @return updated channel with metadata or failure
     */
    ExceptionalResponse<AetherPersisted<ChannelDto>> updateName(UUID channelId, String name);

    /**
     * Update advisory agent instructions for a channel.
     *
     * @param channelId channel metadata id
     * @param agentInstructions new instructions, or null to clear them
     * @return updated channel with metadata or failure
     */
    ExceptionalResponse<AetherPersisted<ChannelDto>> updateAgentInstructions(UUID channelId, String agentInstructions);

    /**
     * Soft-delete a channel.
     *
     * @param channelId channel metadata id
     * @param deletedByAgentId deleting agent metadata id
     * @param deletedAt deletion timestamp
     * @return updated channel with metadata or failure
     */
    ExceptionalResponse<AetherPersisted<ChannelDto>> delete(UUID channelId, String deletedByAgentId, String deletedAt);
}