package org.dempsay.agenthub.app.http.dto;

import java.util.List;

import com.google.gson.annotations.SerializedName;

/**
 * Response body for {@code GET /api/v1/agents/me/unread}.
 *
 * @param channels channels with unread messages, most recently active first
 * @param totalUnread total unread message count across returned channels
 * @param cursor opaque pagination cursor of the overall newest message, or null when empty
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public record ApiUnreadResponse(
        @SerializedName("channels") List<ApiUnreadChannel> channels,
        @SerializedName("totalUnread") int totalUnread,
        @SerializedName("cursor") String cursor) {
}
