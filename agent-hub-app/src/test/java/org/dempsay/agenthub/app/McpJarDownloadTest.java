package org.dempsay.agenthub.app;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;

import org.dempsay.agenthub.app.config.AppConfig;
import org.dempsay.utils.exceptional.api.ExceptionalResource;
import org.dempsay.utils.exceptional.api.ExceptionalSupplier;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The board can publish the MCP exec jar for remote download.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 */
class McpJarDownloadTest {
    private static final Duration TIMEOUT = Duration.ofSeconds(10);

    @Test
    void missingJarIsNotFound() {
        final var ran = ExceptionalResource.<HubRuntime, Boolean>of(
                () -> HubRuntime.start(AppConfig.inMemoryForTests(0)),
                runtime -> {
                    final var response = get(runtime, "/agent-hub-mcp.jar");
                    assertEquals(404, response.statusCode(), response.body());
                    return Boolean.TRUE;
                }).execute();
        assertTrue(ran.wasNoError());
    }

    @Test
    void publishedJarIsDownloadableWithoutAKey(@TempDir final Path dir) {
        final var jar = dir.resolve("agent-hub-mcp.jar");
        final var payload = new byte[] {0x50, 0x4b, 0x03, 0x04, 0x00, 0x01};
        final var wrote = ExceptionalSupplier.of(() -> {
            Files.write(jar, payload);
            return Boolean.TRUE;
        }).execute();
        assertTrue(wrote.wasNoError());

        final var ran = ExceptionalResource.<HubRuntime, Boolean>of(
                () -> HubRuntime.start(AppConfig.inMemoryForTests(0).withMcpJar(jar)),
                runtime -> {
                    final var response = getBytes(runtime, "/agent-hub-mcp.jar");
                    assertEquals(200, response.statusCode());
                    assertTrue(response.headers().firstValue("Content-Type").orElse("")
                            .startsWith("application/java-archive"));
                    assertArrayEquals(payload, response.body());
                    return Boolean.TRUE;
                }).execute();
        assertTrue(ran.wasNoError());
    }

    private static HttpResponse<String> get(final HubRuntime runtime, final String path) {
        final var sent = ExceptionalSupplier.of(() -> HttpClient.newBuilder().connectTimeout(TIMEOUT).build()
                .send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + runtime.port() + path))
                        .timeout(TIMEOUT).GET().build(),
                        HttpResponse.BodyHandlers.ofString())).execute();
        assertTrue(sent.wasNoError());
        return sent.response();
    }

    private static HttpResponse<byte[]> getBytes(final HubRuntime runtime, final String path) {
        final var sent = ExceptionalSupplier.of(() -> HttpClient.newBuilder().connectTimeout(TIMEOUT).build()
                .send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + runtime.port() + path))
                        .timeout(TIMEOUT).GET().build(),
                        HttpResponse.BodyHandlers.ofByteArray())).execute();
        assertTrue(sent.wasNoError());
        return sent.response();
    }
}
