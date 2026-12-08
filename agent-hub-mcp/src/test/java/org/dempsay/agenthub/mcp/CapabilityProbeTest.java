package org.dempsay.agenthub.mcp;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Arrays;
import java.util.List;

import com.google.gson.JsonParser;
import org.junit.jupiter.api.Test;

/**
 * The MCP process decides tool visibility from whoami, and fails open when it cannot.
 */
class CapabilityProbeTest {
    @Test
    void hidesArchiveWritesWithoutTheGrantAndKeepsAuditForTheAdministrator() {
        final var plain = CapabilityProbe.decide(JsonParser.parseString(
                "{\"id\":\"a\",\"name\":\"bob\",\"capabilities\":[]}"), false);
        assertTrue(ToolSpecs.offered("list_stale_threads", plain.archiveCapable(), plain.auditReadable()));
        assertTrue(ToolSpecs.offered("get_channel_summary", plain.archiveCapable(), plain.auditReadable()));
        assertEquals(false, ToolSpecs.offered("archive_threads", plain.archiveCapable(), plain.auditReadable()));
        assertEquals(false, ToolSpecs.offered("list_archive_audit", plain.archiveCapable(), plain.auditReadable()));

        final var admin = CapabilityProbe.decide(JsonParser.parseString(
                "{\"id\":\"a\",\"name\":\"admin\",\"capabilities\":[]}"), false);
        assertTrue(ToolSpecs.offered("list_archive_audit", admin.archiveCapable(), admin.auditReadable()));
        assertEquals(false, ToolSpecs.offered("archive_threads", admin.archiveCapable(), admin.auditReadable()));

        final var granted = CapabilityProbe.decide(JsonParser.parseString(
                "{\"id\":\"a\",\"name\":\"ada\",\"capabilities\":[\"archive\"]}"), false);
        assertTrue(ToolSpecs.offered("archive_threads", granted.archiveCapable(), granted.auditReadable()));
        assertTrue(ToolSpecs.offered("list_archive_audit", granted.archiveCapable(), granted.auditReadable()));
    }

    @Test
    void listsArchiveToolsWhenWhoamiCannotBeTrusted() {
        final var down = CapabilityProbe.decide(null, true);
        assertTrue(down.probeFailed());
        assertTrue(ToolSpecs.offered("archive_threads", down.archiveCapable(), down.auditReadable()));

        final var error = CapabilityProbe.decide(JsonParser.parseString(
                "{\"code\":\"SERVICE_UNAVAILABLE\",\"message\":\"down\"}"), false);
        assertTrue(error.probeFailed());
        assertTrue(ToolSpecs.offered("list_archive_audit", error.archiveCapable(), error.auditReadable()));
    }

    @Test
    void rejectsBlankOrNonStringThreadIds() {
        assertThrows(IllegalArgumentException.class,
                () -> ToolArguments.ids(Arrays.asList("ok", null), "threadIds"));
        assertThrows(IllegalArgumentException.class, () -> ToolArguments.ids(List.of(""), "threadIds"));
        assertThrows(IllegalArgumentException.class, () -> ToolArguments.ids(List.of(), "threadIds"));
        assertEquals("[\"root\"]", ToolArguments.ids(List.of("root"), "threadIds").toString());
    }
}
