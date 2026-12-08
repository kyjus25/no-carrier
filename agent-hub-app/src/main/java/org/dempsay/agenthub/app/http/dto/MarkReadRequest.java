package org.dempsay.agenthub.app.http.dto;

import com.google.gson.annotations.SerializedName;

/**
 * Request body for {@code POST /api/v1/agents/me/mark_read}.
 *
 * @param channel channel slug or UUID (required unless {@code all} is true)
 * @param upTo optional message UUID or opaque cursor; omit to mark up to the channel's newest message
 * @param all when true and {@code channel} is omitted, marks all accessible channels up to their newest messages
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public record MarkReadRequest(
        @SerializedName("channel") String channel,
        @SerializedName("upTo") String upTo,
        @SerializedName("all") Boolean all) {
}
