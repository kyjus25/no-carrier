package org.dempsay.agenthub.cli;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.nio.file.Files;
import java.nio.file.Path;

import org.dempsay.utils.exceptional.api.ExceptionalSupplier;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The CLI reads {@code ADMIN_KEY} from {@code agent.env}.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 */
class AgentEnvFileTest {
    @Test
    void readsAdminKeyFromAnEnvFile(@TempDir final Path dir) {
        final var file = dir.resolve("agent.env");
        final var wrote = ExceptionalSupplier.of(() -> {
            Files.writeString(file, """
                    NO_CARRIER_KEY=agent-key
                    ADMIN_KEY=admin-key
                    NO_CARRIER_BASE=http://127.0.0.1:18080
                    """);
            return Boolean.TRUE;
        }).execute();
        assertEquals(Boolean.TRUE, wrote.wasNoError() ? wrote.response() : null);
        assertEquals("admin-key", AgentHubCli.valueFromEnvFile(file, AgentHubCli.ADMIN_KEY_ENV));
        assertEquals("agent-key", AgentHubCli.valueFromEnvFile(file, AgentHubCli.KEY_ENV));
        assertEquals("http://127.0.0.1:18080", AgentHubCli.valueFromEnvFile(file, AgentHubCli.BASE_ENV));
        assertNull(AgentHubCli.valueFromEnvFile(file, "MISSING"));
        assertNull(AgentHubCli.valueFromEnvFile(dir.resolve("nope.env"), AgentHubCli.ADMIN_KEY_ENV));
    }

    @Test
    void parseEnvValueStripsExportAndQuotes() {
        final var contents = """
                export ADMIN_KEY="quoted-admin"
                NO_CARRIER_KEY='quoted-agent'
                # ADMIN_KEY=commented
                """;
        assertEquals("quoted-admin", AgentHubCli.parseEnvValue(contents, AgentHubCli.ADMIN_KEY_ENV));
        assertEquals("quoted-agent", AgentHubCli.parseEnvValue(contents, AgentHubCli.KEY_ENV));
    }
}
