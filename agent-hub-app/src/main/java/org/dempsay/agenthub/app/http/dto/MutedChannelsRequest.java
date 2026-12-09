package org.dempsay.agenthub.app.http.dto;

import java.util.List;

import com.google.gson.annotations.SerializedName;

/**
 * Request body for {@code PUT /api/v1/agents/me/muted_channels}.
 *
 * @param channels channel slugs to mute for the calling agent (replaces the previous list);
 *        null or empty clears all mutes
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public record MutedChannelsRequest(
        @SerializedName("channels") List<String> channels) {
}
