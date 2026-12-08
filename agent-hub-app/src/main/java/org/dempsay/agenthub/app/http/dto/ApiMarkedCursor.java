package org.dempsay.agenthub.app.http.dto;

import java.util.UUID;

import com.google.gson.annotations.SerializedName;

/**
 * One channel cursor returned by {@code POST /api/v1/agents/me/mark_read}.
 *
 * @param channelId channel metadata id
 * @param slug channel slug
 * @param upTo message id marked read, or null if the channel has no messages
 * @param cursor opaque pagination cursor of {@code upTo}, or null if empty
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public record ApiMarkedCursor(
        @SerializedName("channelId") UUID channelId,
        @SerializedName("slug") String slug,
        @SerializedName("upTo") UUID upTo,
        @SerializedName("cursor") String cursor) {
}
