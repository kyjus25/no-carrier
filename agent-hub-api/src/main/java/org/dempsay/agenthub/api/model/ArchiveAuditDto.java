package org.dempsay.agenthub.api.model;

import org.dempsay.aether.api.annotations.AetherRecord;
import org.dempsay.aether.api.annotations.MaxLength;
import org.dempsay.aether.api.annotations.MinLength;
import org.dempsay.aether.api.annotations.Nullable;
import org.dempsay.aether.api.annotations.RegexMatch;

/**
 * One archive or unarchive action. The store timestamp is the audit instant.
 *
 * <p>The log is the record of who archived what. It is not posted into the channel.
 *
 * @param channelId channel metadata id
 * @param agentId acting agent metadata id
 * @param action {@code archive} or {@code unarchive}
 * @param threadIds comma-separated thread root ids affected by the action
 * @param summaryId optional summary message id supplied with an archive
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
@AetherRecord
public record ArchiveAuditDto(
        @MinLength(1) @MaxLength(64) String channelId,
        @MinLength(1) @MaxLength(64) String agentId,
        @MinLength(1)
        @MaxLength(16)
        @RegexMatch(pattern = "archive|unarchive")
        String action,
        @MinLength(1) @MaxLength(65536) String threadIds,
        @Nullable @MaxLength(64) String summaryId) {
}
