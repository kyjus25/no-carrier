package org.dempsay.agenthub.cli;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;

import org.dempsay.agenthub.app.HubRuntime;
import org.dempsay.agenthub.app.config.AppConfig;
import org.dempsay.utils.exceptional.api.ExceptionalSupplier;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * {@code admin channel archive|unarchive|delete|restore|list} against a real board.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 */
class ChannelLifecycleCommandTest {
    private HubRuntime runtime;
    private String base;
    private String adminKey;
    private final ByteArrayOutputStream outBytes = new ByteArrayOutputStream();
    private final ByteArrayOutputStream errBytes = new ByteArrayOutputStream();
    private final PrintStream out = new PrintStream(outBytes, true, StandardCharsets.UTF_8);
    private final PrintStream err = new PrintStream(errBytes, true, StandardCharsets.UTF_8);

    @BeforeEach
    void setUp() {
        final var started = ExceptionalSupplier.of(() -> HubRuntime.start(AppConfig.inMemoryForTests(0))).execute();
        assertTrue(started.wasNoError());
        runtime = started.response();
        base = "http://127.0.0.1:" + runtime.port();
        adminKey = runtime.bootstrapAdminKey();
        assertNotNull(adminKey);
    }

    @AfterEach
    void tearDown() {
        if (runtime != null) {
            runtime.close();
        }
    }

    @Test
    void helpNeedsNoKeyAndEveryChangeNeedsAChannel() {
        final var help = cli("admin", "channel", "--help");
        assertEquals(0, help.exit());
        assertTrue(help.out().contains("archive|unarchive|delete|restore --channel ID_OR_SLUG"), help.out());
        for (final var command : new String[] {"archive", "unarchive", "delete", "restore"}) {
            final var missing = cli("admin", "channel", command, "--key", "k");
            assertEquals(2, missing.exit(), command);
            assertTrue(missing.err().contains("--channel is required"), missing.err());
        }
    }

    @Test
    void archiveListRestoreAndDeleteRoundTripOnARunningBoard() {
        assertEquals(201, send("POST", "/api/v1/channels", "{\"slug\":\"general\",\"name\":\"General\"}")
                .statusCode());

        final var archive = cli("admin", "channel", "archive", "--channel", "general", "--base", base, "--key",
                adminKey);
        assertEquals(0, archive.exit(), archive.err());
        assertTrue(archive.out().contains("'general' is now archived"), archive.out());
        assertFalse(cli("admin", "channel", "list", "--base", base, "--key", adminKey).out().contains("general"));
        final var all = cli("admin", "channel", "list", "--include-archived", "--base", base, "--key", adminKey);
        assertEquals(0, all.exit(), all.err());
        assertTrue(all.out().contains("general") && all.out().contains("archived"), all.out());
        assertEquals(1, cli("admin", "channel", "archive", "--channel", "general", "--base", base, "--key",
                adminKey).exit(), "already archived");

        assertEquals(0, cli("admin", "channel", "unarchive", "--channel", "general", "--base", base, "--key",
                adminKey).exit());
        final var delete = cli("admin", "channel", "delete", "--channel", "general", "--base", base, "--key",
                adminKey);
        assertEquals(0, delete.exit(), delete.err());
        assertTrue(delete.out().contains("is now deleted"), delete.out());
        assertFalse(cli("admin", "channel", "list", "--base", base, "--key", adminKey).out().contains("general"));

        final var restore = cli("admin", "channel", "restore", "--channel", "general", "--base", base, "--key",
                adminKey);
        assertEquals(0, restore.exit(), restore.err());
        assertTrue(restore.out().contains("is now restored"), restore.out());
        assertTrue(cli("admin", "channel", "list", "--base", base, "--key", adminKey).out().contains("general"));
        final var missing = cli("admin", "channel", "archive", "--channel", "nope", "--base", base, "--key",
                adminKey);
        assertEquals(1, missing.exit());
        assertTrue(missing.err().contains("NOT_FOUND"), missing.err());
    }

    @Test
    void visibilityChangesAChannelAndNeedsConfirmToExposeHistory() {
        assertEquals(201, send("POST", "/api/v1/channels",
                "{\"slug\":\"vault\",\"name\":\"Vault\",\"visibility\":\"private\"}").statusCode());
        assertTrue(cli("admin", "channel", "--help").out().contains("visibility --channel ID_OR_SLUG"));
        assertEquals(2, cli("admin", "channel", "visibility", "--visibility", "public", "--key", "k").exit());
        final var bad = cli("admin", "channel", "visibility", "--channel", "vault", "--visibility", "secret", "--key",
                "k");
        assertEquals(2, bad.exit());
        assertTrue(bad.err().contains("--visibility must be public or private"), bad.err());

        final var unconfirmed = cli("admin", "channel", "visibility", "--channel", "vault", "--visibility", "public",
                "--base", base, "--key", adminKey);
        assertEquals(1, unconfirmed.exit());
        assertTrue(unconfirmed.err().contains("confirm"), unconfirmed.err());
        assertFalse(cli("admin", "channel", "list", "--base", base, "--key", adminKey).out().contains("vault"),
                "still private");

        final var opened = cli("admin", "channel", "visibility", "--channel", "vault", "--visibility", "public",
                "--confirm", "--base", base, "--key", adminKey);
        assertEquals(0, opened.exit(), opened.err());
        assertTrue(opened.out().contains("'vault' is now public"), opened.out());
        assertTrue(opened.out().contains("history"), "the exposure is spelled out: " + opened.out());
        assertTrue(cli("admin", "channel", "list", "--base", base, "--key", adminKey).out().contains("vault"));

        final var closed = cli("admin", "channel", "visibility", "--channel", "vault", "--visibility", "private",
                "--base", base, "--key", adminKey);
        assertEquals(0, closed.exit(), closed.err());
        assertTrue(closed.out().contains("'vault' is now private"), closed.out());
        assertEquals(1, cli("admin", "channel", "visibility", "--channel", "vault", "--visibility", "private",
                "--base", base, "--key", adminKey).exit(), "already private");
    }

    private Result cli(final String... args) {
        outBytes.reset();
        errBytes.reset();
        final var exit = AgentHubCli.run(args, out, err, TestConsoles.nonInteractive());
        return new Result(exit, outBytes.toString(StandardCharsets.UTF_8), errBytes.toString(StandardCharsets.UTF_8));
    }

    private HttpResponse<String> send(final String method, final String path, final String payload) {
        final var builder = HttpRequest.newBuilder(URI.create(base + path))
                .header("Authorization", "Bearer " + adminKey)
                .header("Content-Type", "application/json")
                .method(method, HttpRequest.BodyPublishers.ofString(payload));
        final var response = ExceptionalSupplier.of(() ->
                HttpClient.newHttpClient().send(builder.build(), HttpResponse.BodyHandlers.ofString())).execute();
        assertTrue(response.wasNoError());
        return response.response();
    }

    private record Result(int exit, String out, String err) {
    }
}
