package org.dempsay.agenthub.cli;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.Test;

/**
 * Help and argument checks for {@code admin capabilities}. The live grant is the HTTP route's job.
 */
class CapabilitiesAdminCommandTest {
    @Test
    void helpAfterSetDoesNotRequireAnAgent() {
        final var outBytes = new ByteArrayOutputStream();
        final var errBytes = new ByteArrayOutputStream();
        final var out = new PrintStream(outBytes, true, StandardCharsets.UTF_8);
        final var err = new PrintStream(errBytes, true, StandardCharsets.UTF_8);
        final var exit = AgentHubCli.run(new String[] {"admin", "capabilities", "set", "--help"}, out, err,
                TestConsoles.nonInteractive());
        assertEquals(0, exit);
        assertTrue(outBytes.toString(StandardCharsets.UTF_8).contains("--capabilities"), outBytes.toString());
        assertEquals("", errBytes.toString(StandardCharsets.UTF_8));
    }

    @Test
    void setRequiresAnAgent() {
        final var errBytes = new ByteArrayOutputStream();
        final var err = new PrintStream(errBytes, true, StandardCharsets.UTF_8);
        final var exit = AgentHubCli.run(new String[] {"admin", "capabilities", "set"},
                new PrintStream(new ByteArrayOutputStream(), true, StandardCharsets.UTF_8), err,
                TestConsoles.nonInteractive());
        assertEquals(2, exit);
        assertTrue(errBytes.toString(StandardCharsets.UTF_8).contains("--agent is required"));
    }
}
