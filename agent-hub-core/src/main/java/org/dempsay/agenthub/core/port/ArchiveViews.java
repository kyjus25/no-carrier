package org.dempsay.agenthub.core.port;

import java.util.List;

/**
 * Values returned by the archive operations. They are not stored records.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public final class ArchiveViews {
    private ArchiveViews() {
    }

    /**
     * A thread the stale query is willing to offer.
     *
     * @param threadId root message id
     * @param lastActivityAt ISO-8601 UTC instant of the newest message in the thread
     * @param messageCount messages in the thread
     * @param pinned whether the root is pinned; stale results are never pinned
     */
    public record StaleThread(String threadId, String lastActivityAt, int messageCount, boolean pinned) {
    }

    /**
     * Stale-thread query result.
     *
     * @param slug channel slug
     * @param messageCount user messages in the channel, including archived ones
     * @param threadCount distinct user threads, including archived ones
     * @param threads inactive unpinned threads, newest activity first
     */
    public record StaleListing(String slug, int messageCount, int threadCount, List<StaleThread> threads) {
    }

    /**
     * Result of archiving one or more threads.
     *
     * @param archived thread ids newly archived
     * @param alreadyArchived thread ids that were already archived
     * @param notFound thread ids that are not in the channel
     * @param stillActive thread ids skipped because they had activity inside the inactivity window
     * @param pinned thread ids skipped because the root is pinned
     */
    public record ArchiveBatch(List<String> archived, List<String> alreadyArchived, List<String> notFound,
            List<String> stillActive, List<String> pinned) {
    }

    /**
     * Result of unarchiving one or more threads.
     *
     * @param unarchived thread ids newly restored
     * @param alreadyUnarchived thread ids that were not archived
     * @param notFound thread ids that are not in the channel
     */
    public record UnarchiveBatch(List<String> unarchived, List<String> alreadyUnarchived, List<String> notFound) {
    }

    /**
     * One audit log row, newest first when listed.
     *
     * @param agentId acting agent
     * @param action {@code archive} or {@code unarchive}
     * @param threadIds thread roots named by the action
     * @param summaryId summary id supplied with the action, or null
     * @param at ISO-8601 UTC instant
     */
    public record AuditEntry(String agentId, String action, List<String> threadIds, String summaryId, String at) {
    }

    /**
     * A superseded or current summary, without its markdown when listed as history.
     *
     * @param summaryId summary message id
     * @param createdAt ISO-8601 UTC instant
     * @param createdByAgentId author
     * @param threadIds thread roots the summary covers
     * @param summaryOf every message id the summary covers, including the thread roots
     */
    public record SummaryVersion(String summaryId, String createdAt, String createdByAgentId, List<String> threadIds,
            List<String> summaryOf) {
    }

    /**
     * The current channel summary plus superseded versions.
     *
     * @param summaryId current summary message id
     * @param channel channel slug
     * @param markdown summary text
     * @param threadIds thread roots covered
     * @param summaryOf every message id covered
     * @param supersedes previous summary id, or null
     * @param createdAt ISO-8601 UTC instant
     * @param createdByAgentId author
     * @param pinned whether this summary is the current pinned one
     * @param history superseded summaries, newest first
     */
    public record ChannelSummary(String summaryId, String channel, String markdown, List<String> threadIds,
            List<String> summaryOf, String supersedes, String createdAt, String createdByAgentId, boolean pinned,
            List<SummaryVersion> history) {
    }

    /**
     * Result of pinning thread roots.
     *
     * @param pinned thread ids that are now pinned
     * @param notFound thread ids that are not in the channel
     */
    public record PinBatch(List<String> pinned, List<String> notFound) {
    }
}
