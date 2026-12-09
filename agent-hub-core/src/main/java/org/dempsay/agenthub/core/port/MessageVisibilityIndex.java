package org.dempsay.agenthub.core.port;

import java.util.List;
import java.util.Set;

import org.dempsay.utils.exceptional.api.ExceptionalResponse;

/**
 * Secondary index of message ids partitioned by visibility.
 *
 * <p>Aether 1.0.0 can list a store but cannot query it, so a normal channel read would
 * open every message file and then drop the archived ones. This index records each
 * message id under {@code live}, {@code archived}, or {@code summary}. Reads ask the
 * index which ids to open and do not open the others.
 *
 * <p>The message document remains the source of truth for the {@code archived} flag.
 * The index is rebuilt once when it is missing, then maintained on every write.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public interface MessageVisibilityIndex {
    /**
     * Which partition a message id lives in.
     */
    enum Bucket {
        /** Returned by ordinary reads. */
        LIVE,
        /** Opened only when a read asks for archived messages. */
        ARCHIVED,
        /** Channel summaries. Ordinary reads and unread never open these. */
        SUMMARY
    }

    /**
     * One indexed message.
     *
     * @param channelId channel metadata id
     * @param messageId message metadata id
     * @param threadRootId thread root metadata id
     * @param bucket partition
     */
    record Row(String channelId, String messageId, String threadRootId, Bucket bucket) {
    }

    /**
     * Reports whether a previous rebuild finished and the index may be trusted.
     *
     * @return true when readers should use the index without scanning the message store
     */
    boolean isReady();

    /**
     * Records that the index matches the message store.
     *
     * @return success, or failure when the marker cannot be stored
     */
    ExceptionalResponse<Boolean> markReady();

    /**
     * Drops the ready marker so a crash before the next successful write forces a rebuild.
     *
     * @return success, or failure when the marker cannot be removed
     */
    ExceptionalResponse<Boolean> markNotReady();

    /**
     * Count and distinct thread roots for one partition, from a single pass over that partition.
     *
     * @param channelId channel metadata id
     * @param bucket partition
     * @return the partition summary, or failure when the index cannot be read
     */
    ExceptionalResponse<Partition> partition(String channelId, Bucket bucket);

    /**
     * One pass over a visibility partition.
     *
     * @param count message ids in the partition
     * @param threadRoots distinct thread root ids
     */
    record Partition(int count, Set<String> threadRoots) {
    }

    /**
     * Replaces the index contents. Does not by itself mark the index ready.
     *
     * @param rows every message that should be indexed
     * @return success, or failure when the index cannot be written
     */
    ExceptionalResponse<Boolean> replaceAll(List<Row> rows);

    /**
     * Inserts or moves one message into {@code bucket}, removing it from the others.
     *
     * @param channelId channel metadata id
     * @param messageId message metadata id
     * @param threadRootId thread root metadata id
     * @param bucket destination partition
     * @return success, or failure when the index cannot be written
     */
    ExceptionalResponse<Boolean> put(String channelId, String messageId, String threadRootId, Bucket bucket);

    /**
     * Removes a message from every partition.
     *
     * @param channelId channel metadata id
     * @param messageId message metadata id
     * @return success, or failure when the index cannot be written
     */
    ExceptionalResponse<Boolean> remove(String channelId, String messageId);

    /**
     * Lists message ids in one partition of a channel. This does not open message documents.
     *
     * @param channelId channel metadata id
     * @param bucket partition
     * @return ids, or failure when the index cannot be read
     */
    ExceptionalResponse<List<String>> messageIds(String channelId, Bucket bucket);

    /**
     * Counts message ids in one partition of a channel without opening message documents.
     *
     * @param channelId channel metadata id
     * @param bucket partition
     * @return count, or failure when the index cannot be read
     */
    ExceptionalResponse<Integer> count(String channelId, Bucket bucket);

    /**
     * Distinct thread roots in one partition of a channel.
     *
     * @param channelId channel metadata id
     * @param bucket partition
     * @return thread root ids, or failure when the index cannot be read
     */
    ExceptionalResponse<Set<String>> threadRoots(String channelId, Bucket bucket);
}
