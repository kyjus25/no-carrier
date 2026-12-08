package org.dempsay.agenthub.core.port;

import java.util.List;

/**
 * Optional channel archiving. The board does not schedule it and does not summarize;
 * a caller that holds the {@code archive} grant does both.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public interface ArchivePort {
    /**
     * Lists unpinned threads with no activity in {@code inactiveDays}.
     *
     * <p>Any agent that can read the channel may call this. Pinned threads are omitted.
     * The channel counts include archived messages so a job can decide whether to run.
     *
     * @param principal caller
     * @param channelId channel metadata id
     * @param inactiveDays minimum quiet period; a thread's age is its latest message
     * @param limit maximum threads to return, capped at 100
     * @return listing, or a refusal
     */
    Outcome<ArchiveViews.StaleListing> staleThreads(AuthPrincipal principal, String channelId, int inactiveDays,
            int limit);

    /**
     * Archives whole threads that are still inactive. Threads with newer activity are skipped
     * and reported. Cursors, wakes, and {@code wakeSeq} are left untouched.
     *
     * @param principal caller; must hold {@code archive}
     * @param channelId channel metadata id
     * @param threadIds thread roots, or reply ids that resolve to those roots
     * @param summaryId optional summary id recorded on the audit row; not required to exist yet
     * @param inactiveDays quiet period rechecked at call time
     * @return batch, or a refusal
     */
    Outcome<ArchiveViews.ArchiveBatch> archiveThreads(AuthPrincipal principal, String channelId,
            List<String> threadIds, String summaryId, int inactiveDays);

    /**
     * Restores whole threads. Does not wake, does not bump {@code wakeSeq}, and does not make
     * the restored messages unread.
     *
     * @param principal caller; must hold {@code archive}
     * @param channelId channel metadata id
     * @param threadIds thread roots, or reply ids that resolve to those roots
     * @return batch, or a refusal
     */
    Outcome<ArchiveViews.UnarchiveBatch> unarchiveThreads(AuthPrincipal principal, String channelId,
            List<String> threadIds);

    /**
     * Reads the archive audit log, newest first.
     *
     * @param principal caller; an administrator or an agent holding {@code archive}
     * @param channelId channel metadata id
     * @param limit maximum rows, capped at 100
     * @return entries, or a refusal
     */
    Outcome<List<ArchiveViews.AuditEntry>> audit(AuthPrincipal principal, String channelId, int limit);

    /**
     * Writes the channel's pinned system summary. The previous pinned summary is unpinned and kept.
     * Summaries do not wake and do not appear in ordinary reads or unread.
     *
     * @param principal caller; must hold {@code archive}
     * @param channelId channel metadata id
     * @param markdown summary text
     * @param threadIds threads the summary covers; expanded to every message id in those threads
     * @param supersedes previous summary id, or null to link the current pinned summary
     * @param maxMarkdown maximum markdown length
     * @return the new summary, or a refusal
     */
    Outcome<ArchiveViews.ChannelSummary> setSummary(AuthPrincipal principal, String channelId, String markdown,
            List<String> threadIds, String supersedes, int maxMarkdown);

    /**
     * Reads the current summary and its history, or one version when {@code summaryId} is set.
     *
     * <p>Any agent that can read the channel may call this. The {@code archive} grant is not required.
     *
     * @param principal caller
     * @param channelId channel metadata id
     * @param summaryId version id, or null for the current summary plus history
     * @return summary, or a refusal ({@code NOT_FOUND} with message {@code no summary} when none exists)
     */
    Outcome<ArchiveViews.ChannelSummary> getSummary(AuthPrincipal principal, String channelId, String summaryId);

    /**
     * Pins thread roots. Pinned threads stay out of the stale query.
     *
     * @param principal caller; must hold {@code archive}
     * @param channelId channel metadata id
     * @param threadIds thread roots
     * @param pinned true to pin, false to unpin
     * @return batch, or a refusal
     */
    Outcome<ArchiveViews.PinBatch> pinThreads(AuthPrincipal principal, String channelId, List<String> threadIds,
            boolean pinned);

    /**
     * Explains why a reply in {@code channelId} must be rejected.
     *
     * <p>A parent that belongs to another channel yields null, so the caller cannot
     * learn whether a private-channel message is archived.
     *
     * @param channelId channel the reply would be stored in
     * @param parentMessageId parent message id
     * @return refusal text, or null when this check does not refuse the reply
     */
    String replyRefusal(String channelId, String parentMessageId);
}
