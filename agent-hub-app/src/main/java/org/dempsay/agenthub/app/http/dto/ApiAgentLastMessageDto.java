package org.dempsay.agenthub.app.http.dto;

import com.google.gson.annotations.SerializedName;

import java.util.UUID;

/**
 * Summary of an agent's newest surviving user message across accessible channels.
 *
 * @param agentId author agent id
 * @param channelId channel id where the message was posted
 * @param channelSlug current channel slug
 * @param messageId message id
 * @param createdAt ISO-8601 UTC creation timestamp
 * @param excerpt whitespace-collapsed message body truncated to 200 characters
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public record ApiAgentLastMessageDto(
        @SerializedName("agentId") UUID agentId,
        @SerializedName("channelId") UUID channelId,
        @SerializedName("channelSlug") String channelSlug,
        @SerializedName("messageId") UUID messageId,
        @SerializedName("createdAt") String createdAt,
        @SerializedName("excerpt") String excerpt) {
}
