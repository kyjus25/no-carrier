package org.dempsay.agenthub.core;

import java.util.ArrayList;
import java.util.List;

/**
 * Comma-separated id lists stored on flat Aether records.
 *
 * <p>Aether 1.0.0 cannot persist collections, so thread ids and summary coverage are strings.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public final class IdList {
    /** Largest stored list, matching the Aether {@code @MaxLength} on those fields. */
    public static final int MAX_CHARS = 65536;

    private IdList() {
    }

    /**
     * Joins ids with commas.
     *
     * @param ids ids, possibly empty
     * @return comma-separated string, or null when empty
     */
    public static String join(final List<String> ids) {
        if (ids == null || ids.isEmpty()) {
            return null;
        }
        return String.join(",", ids);
    }

    /**
     * Splits a stored list.
     *
     * @param stored comma-separated ids, or null
     * @return ids, in order
     */
    public static List<String> split(final String stored) {
        if (stored == null || stored.isBlank()) {
            return List.of();
        }
        final var out = new ArrayList<String>();
        for (final var part : stored.split(",")) {
            if (!part.isBlank()) {
                out.add(part);
            }
        }
        return List.copyOf(out);
    }

    /**
     * Reports whether the joined form fits in an Aether string field.
     *
     * @param ids ids
     * @return true when the joined string is within {@link #MAX_CHARS}
     */
    public static boolean fits(final List<String> ids) {
        final var joined = join(ids);
        return joined == null || joined.length() <= MAX_CHARS;
    }
}
