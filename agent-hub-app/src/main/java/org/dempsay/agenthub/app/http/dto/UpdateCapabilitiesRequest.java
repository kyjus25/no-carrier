package org.dempsay.agenthub.app.http.dto;

import java.util.List;

import com.google.gson.annotations.SerializedName;

/**
 * Replaces the board capability grants on an agent.
 *
 * @param capabilities grant names; an empty list clears them
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public record UpdateCapabilitiesRequest(
        @SerializedName("capabilities") List<String> capabilities) {
}
