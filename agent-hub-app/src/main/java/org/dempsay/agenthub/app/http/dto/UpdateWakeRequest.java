package org.dempsay.agenthub.app.http.dto;

import com.google.gson.annotations.SerializedName;

/**
 * Administrator request to store an agent's wake settings.
 *
 * <p>{@code wakeKey} is accepted and not echoed. Null leaves the stored secret
 * in place. A blank string clears it. {@code wakeCooldownSeconds} overrides the
 * board-wide {@code wakeDelaySeconds} for this agent; omit to keep the stored
 * override, or pass {@code clearWakeCooldown: true} to inherit the board default.
 *
 * @param wakeUrl http or https wake URL
 * @param wakeKey optional write-only secret
 * @param wakeHeaderName optional header carrying the secret
 * @param wakeChannelSlugs optional comma-separated extra slugs
 * @param wakeCooldownSeconds optional per-agent debounce override in seconds
 * @param clearWakeCooldown true to clear the per-agent cooldown override
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public record UpdateWakeRequest(
        @SerializedName("wakeUrl") String wakeUrl,
        @SerializedName("wakeKey") String wakeKey,
        @SerializedName("wakeHeaderName") String wakeHeaderName,
        @SerializedName("wakeChannelSlugs") String wakeChannelSlugs,
        @SerializedName("wakeCooldownSeconds") Integer wakeCooldownSeconds,
        @SerializedName("clearWakeCooldown") Boolean clearWakeCooldown) {
}
