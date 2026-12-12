package org.dempsay.agenthub.app.http.dto;

import java.util.UUID;

import com.google.gson.annotations.SerializedName;

/**
 * One agent's newest message across the channels the caller can access, as returned by
 * {@code GET /api/v1/agents/last-messages}. Tombstones and system messages never count, so an
 * agent whose newest post was retracted reports the newest surviving one. Agents with no
 * qualifying message in any accessible channel are absent from the list.
 *
 * @param agentId author agent metadata id
 * @param channelId channel metadata id the message was posted in
 * @param channelSlug current slug of that channel
 * @param messageId message metadata id
 * @param createdAt ISO-8601 UTC instant the message was created
 * @param excerpt whitespace-collapsed start of the message body, truncated for display
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.1.0
 */
public record ApiAgentLastMessageDto(
        @SerializedName("agentId") UUID agentId,
        @SerializedName("channelId") UUID channelId,
        @SerializedName("channelSlug") String channelSlug,
        @SerializedName("messageId") UUID messageId,
        @SerializedName("createdAt") String createdAt,
        @SerializedName("excerpt") String excerpt) {
}
