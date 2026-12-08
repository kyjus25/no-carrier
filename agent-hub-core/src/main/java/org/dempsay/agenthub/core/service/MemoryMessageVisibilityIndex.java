package org.dempsay.agenthub.core.service;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

import org.dempsay.agenthub.core.port.MessageVisibilityIndex;
import org.dempsay.agenthub.core.port.MessageVisibilityIndex.Partition;
import org.dempsay.utils.exceptional.api.ExceptionalResponse;

/**
 * In-memory visibility index for tests and {@code --in-memory}.
 *
 * <p>The partition is the index: readers ask one bucket for ids and never walk the other.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public final class MemoryMessageVisibilityIndex implements MessageVisibilityIndex {
    private final ConcurrentHashMap<String, ConcurrentHashMap<String, Slot>> byChannel = new ConcurrentHashMap<>();
    private volatile boolean ready;

    /**
     * Creates an empty index that is not ready until {@link #markReady()} or a rebuild marks it.
     */
    public MemoryMessageVisibilityIndex() {
    }

    @Override
    public boolean isReady() {
        return ready;
    }

    @Override
    public ExceptionalResponse<Boolean> markReady() {
        ready = true;
        return ExceptionalResponse.success(Boolean.TRUE);
    }

    @Override
    public ExceptionalResponse<Boolean> markNotReady() {
        ready = false;
        return ExceptionalResponse.success(Boolean.TRUE);
    }

    @Override
    public ExceptionalResponse<Partition> partition(final String channelId, final Bucket bucket) {
        var count = 0;
        final var roots = new HashSet<String>();
        final var channel = byChannel.get(channelId);
        if (channel != null) {
            for (final var slot : channel.values()) {
                if (slot.bucket == bucket) {
                    count++;
                    roots.add(slot.threadRootId);
                }
            }
        }
        return ExceptionalResponse.success(new Partition(count, Set.copyOf(roots)));
    }

    @Override
    public ExceptionalResponse<Boolean> replaceAll(final List<Row> rows) {
        byChannel.clear();
        for (final var row : rows) {
            putSlot(row.channelId(), row.messageId(), row.threadRootId(), row.bucket());
        }
        return ExceptionalResponse.success(Boolean.TRUE);
    }

    @Override
    public ExceptionalResponse<Boolean> put(final String channelId, final String messageId,
            final String threadRootId, final Bucket bucket) {
        putSlot(channelId, messageId, threadRootId, bucket);
        return ExceptionalResponse.success(Boolean.TRUE);
    }

    @Override
    public ExceptionalResponse<Boolean> remove(final String channelId, final String messageId) {
        final var channel = byChannel.get(channelId);
        if (channel != null) {
            channel.remove(messageId);
        }
        return ExceptionalResponse.success(Boolean.TRUE);
    }

    @Override
    public ExceptionalResponse<List<String>> messageIds(final String channelId, final Bucket bucket) {
        final var ids = new ArrayList<String>();
        final var channel = byChannel.get(channelId);
        if (channel != null) {
            for (final var entry : channel.entrySet()) {
                if (entry.getValue().bucket == bucket) {
                    ids.add(entry.getKey());
                }
            }
        }
        return ExceptionalResponse.success(List.copyOf(ids));
    }

    @Override
    public ExceptionalResponse<Integer> count(final String channelId, final Bucket bucket) {
        final var ids = messageIds(channelId, bucket);
        if (ids.wasError()) {
            return ExceptionalResponse.failure();
        }
        return ExceptionalResponse.success(Integer.valueOf(ids.response().size()));
    }

    @Override
    public ExceptionalResponse<Set<String>> threadRoots(final String channelId, final Bucket bucket) {
        final var roots = new HashSet<String>();
        final var channel = byChannel.get(channelId);
        if (channel != null) {
            for (final var slot : channel.values()) {
                if (slot.bucket == bucket) {
                    roots.add(slot.threadRootId);
                }
            }
        }
        return ExceptionalResponse.success(Set.copyOf(roots));
    }

    private void putSlot(final String channelId, final String messageId, final String threadRootId,
            final Bucket bucket) {
        final var channel = byChannel.computeIfAbsent(channelId, key -> new ConcurrentHashMap<>());
        channel.put(messageId, new Slot(bucket, threadRootId));
    }

    private record Slot(Bucket bucket, String threadRootId) {
    }
}
