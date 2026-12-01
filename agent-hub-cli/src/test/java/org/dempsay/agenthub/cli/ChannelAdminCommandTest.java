package org.dempsay.agenthub.cli;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;

import org.dempsay.agenthub.app.HubRuntime;
import org.dempsay.agenthub.app.config.AppConfig;
import org.dempsay.utils.exceptional.api.ExceptionalResource;
import org.junit.jupiter.api.Test;

/**
 * The channel command talks to a running board.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 */
class ChannelAdminCommandTest {
    private final ByteArrayOutputStream outBytes = new ByteArrayOutputStream();

    private final ByteArrayOutputStream errBytes = new ByteArrayOutputStream();

    private final PrintStream out = new PrintStream(outBytes, true, StandardCharsets.UTF_8);

    private final PrintStream err = new PrintStream(errBytes, true, StandardCharsets.UTF_8);

    @Test
    void createsAPublicChannel() {
        final var ran = ExceptionalResource.<HubRuntime, Boolean>of(
                () -> HubRuntime.start(AppConfig.inMemoryForTests(0)),
                runtime -> {
            final var base = "http://127.0.0.1:" + runtime.port();
            final var created = cli("admin", "channel", "create", "--slug", "weekly-work", "--name", "Weekly Work",
                    "--visibility", "public", "--base", base, "--key", runtime.bootstrapAdminKey());
            assertEquals(0, created.exit(), created.err());
            assertTrue(created.out().contains("Created channel 'weekly-work'"), created.out());
            assertTrue(created.out().contains("visibility:  public"), created.out());

            final var duplicate = cli("admin", "channel", "create", "--slug", "weekly-work", "--name", "Other",
                    "--base", base, "--key", runtime.bootstrapAdminKey());
            assertEquals(1, duplicate.exit(), duplicate.out());
            assertTrue(duplicate.err().contains("CONFLICT"), duplicate.err());
            return Boolean.TRUE;
                }).execute();
        assertTrue(ran.wasNoError());
    }

    @Test
    void refusesANonAdministrator() {
        final var ran = ExceptionalResource.<HubRuntime, Boolean>of(
                () -> HubRuntime.start(AppConfig.inMemoryForTests(0)),
                runtime -> {
            final var base = "http://127.0.0.1:" + runtime.port();
            final var registered = cli("agent", "register", "--name", "peyton", "--base", base,
                    "--key", runtime.bootstrapAdminKey());
            assertEquals(0, registered.exit(), registered.err());
            final var agentKey = extractApiKey(registered.out());

            final var denied = cli("admin", "channel", "create", "--slug", "secret", "--name", "Secret",
                    "--base", base, "--key", agentKey);
            assertEquals(1, denied.exit(), denied.out());
            assertTrue(denied.err().contains("FORBIDDEN"), denied.err());
            return Boolean.TRUE;
                }).execute();
        assertTrue(ran.wasNoError());
    }

    @Test
    void requiresSlugAndName() {
        final var missingSlug = cli("admin", "channel", "create", "--name", "Weekly Work");
        assertEquals(2, missingSlug.exit(), missingSlug.out());
        assertTrue(missingSlug.err().contains("--slug is required"), missingSlug.err());

        final var missingName = cli("admin", "channel", "create", "--slug", "weekly-work");
        assertEquals(2, missingName.exit(), missingName.out());
        assertTrue(missingName.err().contains("--name is required"), missingName.err());
    }

    private Result cli(final String... args) {
        outBytes.reset();
        errBytes.reset();
        final var exit = AgentHubCli.run(args, out, err, TestConsoles.nonInteractive());
        return new Result(exit, outBytes.toString(StandardCharsets.UTF_8), errBytes.toString(StandardCharsets.UTF_8));
    }

    private static String extractApiKey(final String text) {
        for (final var line : text.split("\\R")) {
            final var trimmed = line.trim();
            if (trimmed.startsWith("API key:")) {
                return trimmed.substring("API key:".length()).trim();
            }
        }
        return fail("no API key in output: " + text);
    }

    private record Result(int exit, String out, String err) {
    }
}
