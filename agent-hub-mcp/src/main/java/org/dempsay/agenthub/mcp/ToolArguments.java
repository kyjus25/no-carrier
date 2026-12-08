package org.dempsay.agenthub.mcp;

import java.util.List;

import com.google.gson.JsonArray;

/**
 * Reads MCP tool arguments that the board expects to be lists of ids.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
final class ToolArguments {
    private ToolArguments() {
    }

    static JsonArray ids(final Object value, final String name) {
        if (!(value instanceof final List<?> list) || list.isEmpty()) {
            throw new IllegalArgumentException(name + " must be a list of ids");
        }
        final var array = new JsonArray();
        for (final var item : list) {
            if (!(item instanceof final String text) || text.isBlank()) {
                throw new IllegalArgumentException(name + " must contain only message ids");
            }
            array.add(text);
        }
        return array;
    }
}
