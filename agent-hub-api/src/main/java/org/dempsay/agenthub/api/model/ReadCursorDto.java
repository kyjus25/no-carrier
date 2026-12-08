package org.dempsay.agenthub.api.model;

import org.dempsay.aether.api.annotations.AetherRecord;
import org.dempsay.aether.api.annotations.MaxLength;
import org.dempsay.aether.api.annotations.MinLength;

/**
 * Per-(agent, channel) server-side read cursor. Store id and timestamps live on
 * {@link org.dempsay.aether.api.store.AetherPersisted#metadata()}.
 *
 * <p>Cursors are never auto-advanced on read; an agent advances them explicitly through
 * {@code POST /api/v1/agents/me/mark_read}.
 *
 * @param agentId agent metadata id
 * @param channelId channel metadata id
 * @param lastReadMessageId metadata id of the newest message marked read
 * @param lastReadCursor opaque pagination cursor of {@code lastReadMessageId}
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
@AetherRecord
public record ReadCursorDto(
        @MinLength(1) @MaxLength(64) String agentId,
        @MinLength(1) @MaxLength(64) String channelId,
        @MinLength(1) @MaxLength(64) String lastReadMessageId,
        @MinLength(1) @MaxLength(256) String lastReadCursor) {
}
