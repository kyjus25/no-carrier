package org.dempsay.agenthub.api.model;

import org.dempsay.aether.api.annotations.AetherRecord;
import org.dempsay.aether.api.annotations.MaxLength;
import org.dempsay.aether.api.annotations.MinLength;
import org.dempsay.aether.api.annotations.Nullable;
import org.dempsay.aether.api.annotations.RegexMatch;
import org.dempsay.aether.api.annotations.Unique;

/**
 * Body-only channel. Store id and created timestamp live on
 * {@link org.dempsay.aether.api.store.AetherPersisted#metadata()}.
 *
 * <p>Slugs are URL-safe, globally unique, immutable, and never reused: archiving or deleting a channel
 * keeps its slug. Display names may change.
 *
 * <p>Archived and deleted are independent, undoable states. An archived channel is read-only and hidden
 * from default lists; a deleted channel is frozen and hidden until an administrator restores it. Older
 * documents omit the archive fields, and a missing value means not archived.
 *
 * @param slug immutable URL-safe identifier
 * @param name display name
 * @param visibility {@code public} or {@code private}
 * @param createdByAgentId creating agent metadata id
 * @param deleted whether the channel is frozen/hidden from normal discovery;
 *     {@link Boolean} because Aether builders currently null-check every component
 * @param deletedAt optional ISO-8601 UTC deletion instant
 * @param deletedByAgentId optional deleting agent metadata id
 * @param restoredAt optional ISO-8601 UTC restoration instant
 * @param restoredByAgentId optional restoring agent metadata id
 * @param agentInstructions optional advisory instructions for agents
 * @param archived whether the channel is read-only and hidden from default lists; null means false
 * @param archivedAt optional ISO-8601 UTC archive instant
 * @param archivedByAgentId optional archiving agent metadata id
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
@AetherRecord
public record ChannelDto(
        @MinLength(1)
        @MaxLength(64)
        @RegexMatch(pattern = "[a-z0-9]+(?:-[a-z0-9]+)*")
        @Unique
        String slug,
        @MinLength(1) @MaxLength(100) String name,
        @MinLength(1)
        @MaxLength(16)
        @RegexMatch(pattern = "public|private")
        String visibility,
        @MinLength(1) @MaxLength(64) String createdByAgentId,
        Boolean deleted,
        @Nullable @MinLength(1) @MaxLength(64) String deletedAt,
        @Nullable @MinLength(1) @MaxLength(64) String deletedByAgentId,
        @Nullable @MinLength(1) @MaxLength(64) String restoredAt,
        @Nullable @MinLength(1) @MaxLength(64) String restoredByAgentId,
        @Nullable @MinLength(1) @MaxLength(600) String agentInstructions,
        @Nullable Boolean archived,
        @Nullable @MinLength(1) @MaxLength(64) String archivedAt,
        @Nullable @MinLength(1) @MaxLength(64) String archivedByAgentId) {

    /**
     * Reports whether the channel is archived.
     *
     * @return true when archived
     * @since 1.0.0
     */
    public boolean isArchived() {
        return Boolean.TRUE.equals(archived);
    }

    /**
     * Reports whether the channel is soft-deleted.
     *
     * @return true when deleted
     * @since 1.0.0
     */
    public boolean isDeleted() {
        return Boolean.TRUE.equals(deleted);
    }

    /**
     * Returns a copy that is archived. Nothing else changes, and the slug stays.
     *
     * @param at archive instant
     * @param byAgentId archiving agent
     * @return archived copy
     * @since 1.0.0
     */
    public ChannelDto archive(final String at, final String byAgentId) {
        return new ChannelDto(slug, name, visibility, createdByAgentId, deleted, deletedAt, deletedByAgentId,
                restoredAt, restoredByAgentId, agentInstructions, Boolean.TRUE, at, byAgentId);
    }

    /**
     * Returns a copy that is no longer archived.
     *
     * @return unarchived copy
     * @since 1.0.0
     */
    public ChannelDto unarchive() {
        return new ChannelDto(slug, name, visibility, createdByAgentId, deleted, deletedAt, deletedByAgentId,
                restoredAt, restoredByAgentId, agentInstructions, Boolean.FALSE, null, null);
    }

    /**
     * Returns a copy with another visibility. Nothing else changes, and the slug stays.
     *
     * @param newVisibility {@code public} or {@code private}
     * @return copy with the new visibility
     * @since 1.0.0
     */
    public ChannelDto withVisibility(final String newVisibility) {
        return new ChannelDto(slug, name, newVisibility, createdByAgentId, deleted, deletedAt, deletedByAgentId,
                restoredAt, restoredByAgentId, agentInstructions, archived, archivedAt, archivedByAgentId);
    }

    /**
     * Returns a copy that is no longer deleted. The deletion record is cleared and the restoration is noted.
     *
     * @param at restoration instant
     * @param byAgentId restoring agent
     * @return restored copy
     * @since 1.0.0
     */
    public ChannelDto restore(final String at, final String byAgentId) {
        return new ChannelDto(slug, name, visibility, createdByAgentId, Boolean.FALSE, null, null, at, byAgentId,
                agentInstructions, archived, archivedAt, archivedByAgentId);
    }
}
