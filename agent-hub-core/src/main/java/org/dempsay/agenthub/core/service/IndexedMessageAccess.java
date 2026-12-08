package org.dempsay.agenthub.core.service;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;

import org.dempsay.aether.api.access.AetherPrincipal;
import org.dempsay.aether.api.store.AetherPersisted;
import org.dempsay.agenthub.api.model.MessageDto;
import org.dempsay.agenthub.api.model.MessageDtoStore;
import org.dempsay.agenthub.core.port.MessageVisibilityIndex;
import org.dempsay.agenthub.core.port.MessageVisibilityIndex.Bucket;
import org.dempsay.agenthub.core.port.MessageVisibilityIndex.Row;
import org.dempsay.utils.exceptional.api.ExceptionalResponse;

/**
 * Reads and writes messages through the visibility index.
 *
 * <p>Ordinary reads open only the live partition. Archived documents are opened when
 * the caller passes {@code includeArchived}. Summaries stay in their own partition and
 * are never returned here. The first use rebuilds the index from the message store when
 * the ready marker is absent; later reads do not scan that store.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public final class IndexedMessageAccess {
    private final MessageDtoStore store;
    private final MessageVisibilityIndex index;
    private final Object lock = new Object();

    /**
     * Creates the access helper.
     *
     * @param store message store
     * @param index visibility index
     */
    public IndexedMessageAccess(final MessageDtoStore store, final MessageVisibilityIndex index) {
        this.store = store;
        this.index = index;
    }

    /**
     * Rebuilds the index when it has no ready marker. Safe to call at startup.
     *
     * @return success, or failure when the store or index cannot be read
     */
    public ExceptionalResponse<Boolean> reconcileIfNeeded() {
        synchronized (lock) {
            return ensureReady();
        }
    }

    /**
     * Records a message that was just created or updated.
     *
     * @param persisted stored message
     * @return success, or failure when the index cannot be updated
     */
    public ExceptionalResponse<Boolean> observeWrite(final AetherPersisted<MessageDto> persisted) {
        synchronized (lock) {
            final var ready = ensureReady();
            if (ready.wasError()) {
                return ExceptionalResponse.failure();
            }
            final var message = persisted.resource();
            return index.put(message.channelId(), persisted.metadata().id(),
                    message.threadRoot(persisted.metadata().id()), bucketOf(message));
        }
    }

    /**
     * Loads the messages a channel read should open.
     *
     * @param channelId channel metadata id
     * @param includeArchived when true, also open the archived partition
     * @return messages, unsorted; summaries are omitted
     */
    public ExceptionalResponse<List<AetherPersisted<MessageDto>>> load(final String channelId,
            final boolean includeArchived) {
        final List<String> ids;
        synchronized (lock) {
            final var ready = ensureReady();
            if (ready.wasError()) {
                return ExceptionalResponse.failure();
            }
            final var live = index.messageIds(channelId, Bucket.LIVE);
            if (live.wasError()) {
                return ExceptionalResponse.failure();
            }
            final var collected = new ArrayList<>(live.response());
            if (includeArchived) {
                final var archived = index.messageIds(channelId, Bucket.ARCHIVED);
                if (archived.wasError()) {
                    return ExceptionalResponse.failure();
                }
                collected.addAll(archived.response());
            }
            ids = List.copyOf(collected);
        }

        final var messages = new ArrayList<AetherPersisted<MessageDto>>();
        for (final var id : ids) {
            final var read = store.read(e -> { }, AetherPrincipal.system(), id);
            if (read.wasError()) {
                synchronized (lock) {
                    index.remove(channelId, id);
                }
                continue;
            }
            final var message = read.response().resource();
            final var bucket = bucketOf(message);
            if (bucket == Bucket.SUMMARY || bucket == Bucket.ARCHIVED && !includeArchived) {
                synchronized (lock) {
                    index.put(message.channelId(), id, message.threadRoot(id), bucket);
                }
                continue;
            }
            messages.add(read.response());
        }
        return ExceptionalResponse.success(messages);
    }

    /**
     * Opens every document in one partition of a channel.
     *
     * @param channelId channel metadata id
     * @param bucket partition
     * @return messages in that partition
     */
    public ExceptionalResponse<List<AetherPersisted<MessageDto>>> loadBucket(final String channelId,
            final Bucket bucket) {
        final List<String> ids;
        synchronized (lock) {
            final var ready = ensureReady();
            if (ready.wasError()) {
                return ExceptionalResponse.failure();
            }
            final var listed = index.messageIds(channelId, bucket);
            if (listed.wasError()) {
                return ExceptionalResponse.failure();
            }
            ids = listed.response();
        }
        final var messages = new ArrayList<AetherPersisted<MessageDto>>();
        for (final var id : ids) {
            final var read = store.read(e -> { }, AetherPrincipal.system(), id);
            if (read.wasNoError()) {
                messages.add(read.response());
            }
        }
        return ExceptionalResponse.success(messages);
    }

    /**
     * Reads one message by id. Does not consult the index.
     *
     * @param messageId message metadata id
     * @return the message, or failure when it does not exist
     */
    public ExceptionalResponse<AetherPersisted<MessageDto>> read(final String messageId) {
        final var read = store.read(e -> { }, AetherPrincipal.system(), messageId);
        if (read.wasError()) {
            return ExceptionalResponse.failure();
        }
        return ExceptionalResponse.success(read.response());
    }

    /**
     * User-message and thread counts for a channel, including archived rows and excluding summaries.
     *
     * <p>Counts come from the index. Archived message documents are not opened.
     *
     * @param channelId channel metadata id
     * @return counts, or failure when the index cannot be read
     */
    public ExceptionalResponse<ChannelCounts> counts(final String channelId) {
        synchronized (lock) {
            final var ready = ensureReady();
            if (ready.wasError()) {
                return ExceptionalResponse.failure();
            }
            final var liveCount = index.count(channelId, Bucket.LIVE);
            final var archivedCount = index.count(channelId, Bucket.ARCHIVED);
            final var liveRoots = index.threadRoots(channelId, Bucket.LIVE);
            final var archivedRoots = index.threadRoots(channelId, Bucket.ARCHIVED);
            if (liveCount.wasError() || archivedCount.wasError() || liveRoots.wasError()
                    || archivedRoots.wasError()) {
                return ExceptionalResponse.failure();
            }
            final var roots = new HashSet<String>();
            roots.addAll(liveRoots.response());
            roots.addAll(archivedRoots.response());
            return ExceptionalResponse.success(new ChannelCounts(
                    liveCount.response().intValue() + archivedCount.response().intValue(), roots.size()));
        }
    }

    /**
     * The underlying store, for create and update.
     *
     * @return message store
     */
    public MessageDtoStore store() {
        return store;
    }

    private ExceptionalResponse<Boolean> ensureReady() {
        if (index.isReady()) {
            return ExceptionalResponse.success(Boolean.TRUE);
        }
        final var listed = store.list(e -> { }, AetherPrincipal.system());
        if (listed.wasError()) {
            return ExceptionalResponse.failure();
        }
        final var rows = new ArrayList<Row>();
        for (final var persisted : listed.response()) {
            final var message = persisted.resource();
            rows.add(new Row(message.channelId(), persisted.metadata().id(),
                    message.threadRoot(persisted.metadata().id()), bucketOf(message)));
        }
        final var replaced = index.replaceAll(rows);
        if (replaced.wasError()) {
            return ExceptionalResponse.failure();
        }
        return index.markReady();
    }

    /**
     * Partition for a message document.
     *
     * @param message stored message
     * @return index bucket
     */
    public static Bucket bucketOf(final MessageDto message) {
        if (message.isSummary()) {
            return Bucket.SUMMARY;
        }
        if (message.isArchived()) {
            return Bucket.ARCHIVED;
        }
        return Bucket.LIVE;
    }

    /**
     * Channel totals taken from the index.
     *
     * @param messageCount user messages, including archived
     * @param threadCount distinct user threads, including archived
     */
    public record ChannelCounts(int messageCount, int threadCount) {
    }
}
