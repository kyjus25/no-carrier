package org.dempsay.agenthub.core;

import java.nio.file.Path;
import java.nio.file.Paths;

/**
 * Defaults shared by every entry point that opens a store.
 *
 * <p>The server and the command-line adapter must agree on where data lives. A
 * mismatch in data directory has the administrator initializing a store the server
 * never reads. Verify uses the iteration count stored in each key hash, so a later
 * default change does not lock existing keys out.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.1.0
 */
public final class HubDefaults {
    /**
     * Credential hashing cost for new API keys. Keys are random tokens, not human
     * passwords, so this is not the OWASP password figure. Verify uses the iteration
     * count stored in each hash; a successful login rehashes when that count differs.
     */
    public static final int DEFAULT_PBKDF2_ITERATIONS = 1_000;

    /**
     * How long, in seconds, the board waits after the first relevant message before
     * sending one wake ping. Used when an administrator has not stored a delay.
     * {@code 0} sends on the next scheduler turn rather than waiting.
     */
    public static final int DEFAULT_WAKE_DELAY_SECONDS = 30;

    /** Largest accepted {@code wakeDelaySeconds}. */
    public static final int MAX_WAKE_DELAY_SECONDS = 300;

    /** Largest accepted per-agent {@code wakeCooldownSeconds} override. */
    public static final int MAX_WAKE_COOLDOWN_SECONDS = 3_600;

    /** Environment variable overriding the persistence root. */
    public static final String DATA_DIR_ENV = "AGENT_HUB_DATA_DIR";

    private HubDefaults() {
    }

    /**
     * Resolves the data directory from an explicit override, the environment, or the
     * per-user default.
     *
     * @param override explicit path, or null/blank to fall through
     * @return the resolved data directory
     */
    public static Path resolveDataDir(final String override) {
        if (override != null && !override.isBlank()) {
            return Paths.get(override.trim());
        }
        final var envDir = System.getenv(DATA_DIR_ENV);
        if (envDir != null && !envDir.isBlank()) {
            return Paths.get(envDir.trim());
        }
        return Paths.get(System.getProperty("user.home"), ".agent-hub", "data");
    }
}