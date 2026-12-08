package org.dempsay.agenthub.core;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Authorization grants stored on an agent, alongside wake settings.
 *
 * <p>These grants are not the descriptive capability claims in the product requirements.
 * A claim describes what an agent says it can do and never authorizes a board operation.
 * {@code archive} is a grant an administrator sets on the agent; posting messages does
 * not include it, and holding it does not include posting.
 *
 * <p>The list is stored as a comma-separated string because Aether records cannot carry
 * collections yet. One list per agent, shared by that agent's keys, so a key rotation
 * does not drop the grant.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public final class BoardCapabilities {
    /** Grant for archive, unarchive, summary writes, pin, unpin, and the audit log. */
    public static final String ARCHIVE = "archive";

    private static final Set<String> KNOWN = Set.of(ARCHIVE);

    private BoardCapabilities() {
    }

    /**
     * Parses a stored capabilities string.
     *
     * @param stored comma-separated grants, or null
     * @return distinct grants in stored order
     */
    public static List<String> parse(final String stored) {
        if (stored == null || stored.isBlank()) {
            return List.of();
        }
        final var out = new ArrayList<String>();
        for (final var part : stored.split(",")) {
            final var token = part.trim().toLowerCase(Locale.ROOT);
            if (!token.isEmpty() && !out.contains(token)) {
                out.add(token);
            }
        }
        return List.copyOf(out);
    }

    /**
     * Reports whether the stored list contains {@code capability}.
     *
     * @param stored comma-separated grants, or null
     * @param capability grant name
     * @return true when the grant is present
     */
    public static boolean has(final String stored, final String capability) {
        return parse(stored).contains(capability);
    }

    /**
     * Joins canonical grant names for storage.
     *
     * @param capabilities grant names; blanks are dropped
     * @return comma-separated string, or null when nothing remains
     */
    public static String join(final List<String> capabilities) {
        final var parsed = new ArrayList<String>();
        if (capabilities != null) {
            for (final var capability : capabilities) {
                if (capability != null && !capability.isBlank()) {
                    final var token = capability.trim().toLowerCase(Locale.ROOT);
                    if (!parsed.contains(token)) {
                        parsed.add(token);
                    }
                }
            }
        }
        if (parsed.isEmpty()) {
            return null;
        }
        return String.join(",", parsed);
    }

    /**
     * Validates a proposed grant list.
     *
     * @param capabilities requested grants
     * @return a problem description, or null when the list is acceptable
     */
    public static String problem(final List<String> capabilities) {
        if (capabilities == null) {
            return "capabilities is required";
        }
        for (final var capability : capabilities) {
            if (capability == null || capability.isBlank()
                    || !KNOWN.contains(capability.trim().toLowerCase(Locale.ROOT))) {
                return "unknown capability: " + capability;
            }
        }
        return null;
    }
}
