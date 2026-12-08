package org.dempsay.agenthub.store.index;

import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import org.dempsay.agenthub.core.port.MessageVisibilityIndex;
import org.dempsay.agenthub.core.port.MessageVisibilityIndex.Partition;
import org.dempsay.utils.exceptional.api.ExceptionalResource;
import org.dempsay.utils.exceptional.api.ExceptionalResponse;
import org.dempsay.utils.exceptional.api.ExceptionalSupplier;

/**
 * Filesystem visibility index. Each message id is a file under the partition for its flag.
 *
 * <p>Listing a partition is a directory read. The message JSON for the other partitions
 * is not opened. Layout: {@code {root}/message-visibility-index/{bucket}/{channelId}/{messageId}}
 * whose contents are the thread root id.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public final class FilesystemMessageVisibilityIndex implements MessageVisibilityIndex {
    private static final String INDEX_DIR = "message-visibility-index";
    private static final String READY = "READY";

    private final Path root;
    private final Object lock = new Object();

    /**
     * Creates an index under {@code dataDir}.
     *
     * @param dataDir board data directory
     */
    public FilesystemMessageVisibilityIndex(final Path dataDir) {
        this.root = dataDir.resolve(INDEX_DIR);
    }

    @Override
    public boolean isReady() {
        return Files.isRegularFile(root.resolve(READY));
    }

    @Override
    public ExceptionalResponse<Boolean> markReady() {
        synchronized (lock) {
            final var created = ExceptionalSupplier.of(() -> {
                Files.createDirectories(root);
                Files.writeString(root.resolve(READY), "ready\n");
                return Boolean.TRUE;
            }).execute();
            if (created.wasError()) {
                return ExceptionalResponse.failure();
            }
            return ExceptionalResponse.success(Boolean.TRUE);
        }
    }

    @Override
    public ExceptionalResponse<Boolean> markNotReady() {
        synchronized (lock) {
            final var removed = deleteIfExists(root.resolve(READY));
            if (removed.wasError()) {
                return ExceptionalResponse.failure();
            }
            return ExceptionalResponse.success(Boolean.TRUE);
        }
    }

    @Override
    public ExceptionalResponse<Partition> partition(final String channelId, final Bucket bucket) {
        synchronized (lock) {
            final var dir = root.resolve(directoryName(bucket)).resolve(channelId);
            if (!Files.isDirectory(dir)) {
                return ExceptionalResponse.success(new Partition(0, Set.of()));
            }
            final var summarized = ExceptionalResource.<DirectoryStream<Path>, Partition>of(
                    () -> Files.newDirectoryStream(dir),
                    stream -> {
                        var count = 0;
                        final var roots = new HashSet<String>();
                        for (final var path : stream) {
                            if (!Files.isRegularFile(path)) {
                                continue;
                            }
                            count++;
                            final var text = Files.readString(path).trim();
                            if (!text.isBlank()) {
                                roots.add(text);
                            }
                        }
                        return new Partition(count, Set.copyOf(roots));
                    }).execute();
            if (summarized.wasError()) {
                return ExceptionalResponse.failure();
            }
            return ExceptionalResponse.success(summarized.response());
        }
    }

    @Override
    public ExceptionalResponse<Boolean> replaceAll(final List<Row> rows) {
        synchronized (lock) {
            final var cleared = ExceptionalSupplier.of(() -> {
                for (final var bucket : Bucket.values()) {
                    deleteTree(root.resolve(directoryName(bucket)));
                }
                return Boolean.TRUE;
            }).execute();
            if (cleared.wasError()) {
                return ExceptionalResponse.failure();
            }
            for (final var row : rows) {
                final var written = write(row.channelId(), row.messageId(), row.threadRootId(), row.bucket());
                if (written.wasError()) {
                    return ExceptionalResponse.failure();
                }
            }
            return ExceptionalResponse.success(Boolean.TRUE);
        }
    }

    @Override
    public ExceptionalResponse<Boolean> put(final String channelId, final String messageId,
            final String threadRootId, final Bucket bucket) {
        synchronized (lock) {
            final var written = write(channelId, messageId, threadRootId, bucket);
            if (written.wasError()) {
                return ExceptionalResponse.failure();
            }
            for (final var other : Bucket.values()) {
                if (other != bucket) {
                    final var removed = deleteIfExists(file(channelId, messageId, other));
                    if (removed.wasError()) {
                        return ExceptionalResponse.failure();
                    }
                }
            }
            return ExceptionalResponse.success(Boolean.TRUE);
        }
    }

    @Override
    public ExceptionalResponse<Boolean> remove(final String channelId, final String messageId) {
        synchronized (lock) {
            for (final var bucket : Bucket.values()) {
                final var removed = deleteIfExists(file(channelId, messageId, bucket));
                if (removed.wasError()) {
                    return ExceptionalResponse.failure();
                }
            }
            return ExceptionalResponse.success(Boolean.TRUE);
        }
    }

    @Override
    public ExceptionalResponse<List<String>> messageIds(final String channelId, final Bucket bucket) {
        synchronized (lock) {
            final var dir = root.resolve(directoryName(bucket)).resolve(channelId);
            if (!Files.isDirectory(dir)) {
                return ExceptionalResponse.success(List.of());
            }
            final var listed = ExceptionalResource.<DirectoryStream<Path>, List<String>>of(
                    () -> Files.newDirectoryStream(dir),
                    stream -> {
                        final var ids = new ArrayList<String>();
                        for (final var path : stream) {
                            if (Files.isRegularFile(path)) {
                                ids.add(path.getFileName().toString());
                            }
                        }
                        ids.sort(Comparator.naturalOrder());
                        return List.copyOf(ids);
                    }).execute();
            if (listed.wasError()) {
                return ExceptionalResponse.failure();
            }
            return ExceptionalResponse.success(listed.response());
        }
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
        synchronized (lock) {
            final var ids = messageIds(channelId, bucket);
            if (ids.wasError()) {
                return ExceptionalResponse.failure();
            }
            final var roots = new HashSet<String>();
            for (final var messageId : ids.response()) {
                final var read = ExceptionalSupplier.of(
                        () -> Files.readString(file(channelId, messageId, bucket)).trim()).execute();
                if (read.wasError()) {
                    return ExceptionalResponse.failure();
                }
                if (!read.response().isBlank()) {
                    roots.add(read.response());
                }
            }
            return ExceptionalResponse.success(Set.copyOf(roots));
        }
    }

    private ExceptionalResponse<Boolean> write(final String channelId, final String messageId,
            final String threadRootId, final Bucket bucket) {
        final var path = file(channelId, messageId, bucket);
        final var written = ExceptionalSupplier.of(() -> {
            Files.createDirectories(path.getParent());
            Files.writeString(path, threadRootId == null ? "" : threadRootId);
            return Boolean.TRUE;
        }).execute();
        if (written.wasError()) {
            return ExceptionalResponse.failure();
        }
        return ExceptionalResponse.success(Boolean.TRUE);
    }

    private static ExceptionalResponse<Boolean> deleteIfExists(final Path path) {
        final var deleted = ExceptionalSupplier.of(() -> {
            Files.deleteIfExists(path);
            return Boolean.TRUE;
        }).execute();
        if (deleted.wasError()) {
            return ExceptionalResponse.failure();
        }
        return ExceptionalResponse.success(Boolean.TRUE);
    }

    private static void deleteTree(final Path dir) throws IOException {
        if (!Files.exists(dir)) {
            return;
        }
        try (var walk = Files.walk(dir)) {
            final var paths = walk.sorted(Comparator.reverseOrder()).toList();
            for (final var path : paths) {
                Files.deleteIfExists(path);
            }
        }
    }

    private Path file(final String channelId, final String messageId, final Bucket bucket) {
        return root.resolve(directoryName(bucket)).resolve(channelId).resolve(messageId);
    }

    private static String directoryName(final Bucket bucket) {
        return switch (bucket) {
            case LIVE -> "live";
            case ARCHIVED -> "archived";
            case SUMMARY -> "summary";
        };
    }
}
