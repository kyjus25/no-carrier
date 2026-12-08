package org.dempsay.agenthub.mcp;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

/**
 * Decides which archive tools to register from {@code GET /api/v1/agents/me}.
 *
 * <p>A failed or non-agent answer leaves the tools listed. The HTTP API still enforces
 * the grant, and hiding the tools for the life of the process because the board was
 * restarting would make a disposable MCP client stick with a stale refusal.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
final class CapabilityProbe {
    private CapabilityProbe() {
    }

    /**
     * @param archiveCapable whether archive write tools are listed
     * @param auditReadable whether the audit tool is listed
     * @param probeFailed whether the whoami answer could not be trusted
     */
    record Grants(boolean archiveCapable, boolean auditReadable, boolean probeFailed) {
    }

    static Grants decide(final JsonElement body, final boolean transportFailed) {
        if (transportFailed || body == null || !body.isJsonObject() || isError(body.getAsJsonObject())) {
            return new Grants(true, true, true);
        }
        final var me = body.getAsJsonObject();
        final var name = text(me, "name");
        final var admin = "admin".equalsIgnoreCase(name);
        var archive = false;
        if (me.has("capabilities") && me.get("capabilities").isJsonArray()) {
            for (final var item : me.getAsJsonArray("capabilities")) {
                if (item.isJsonPrimitive() && "archive".equalsIgnoreCase(item.getAsString())) {
                    archive = true;
                }
            }
        }
        return new Grants(archive, admin || archive, false);
    }

    private static boolean isError(final JsonObject body) {
        return body.has("code") && !body.has("id");
    }

    private static String text(final JsonObject body, final String field) {
        if (!body.has(field) || body.get(field).isJsonNull()) {
            return "";
        }
        return body.get(field).getAsString();
    }
}
