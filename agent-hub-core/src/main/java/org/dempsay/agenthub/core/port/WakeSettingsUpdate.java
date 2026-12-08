package org.dempsay.agenthub.core.port;

/**
 * Replacement wake settings for an agent.
 *
 * <p>A null {@code wakeKey}, {@code wakeHeaderName}, {@code wakeChannelSlugs}, or
 * {@code wakeCooldownSeconds} leaves the stored value in place. A blank secret or slug
 * list clears it. A blank header name returns the agent to the default header. Setting
 * {@code clearWakeCooldown} clears the per-agent cooldown override so the agent inherits
 * the board-wide {@code wakeDelaySeconds}.
 *
 * @param wakeUrl http or https URL
 * @param wakeKey secret, null to keep, blank to clear
 * @param wakeHeaderName header name, null to keep, blank for default
 * @param wakeChannelSlugs extra slugs, null to keep, blank to clear
 * @param wakeCooldownSeconds per-agent debounce override in seconds, or null to keep
 * @param clearWakeCooldown true to clear the per-agent cooldown override
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public record WakeSettingsUpdate(
        String wakeUrl,
        String wakeKey,
        String wakeHeaderName,
        String wakeChannelSlugs,
        Integer wakeCooldownSeconds,
        boolean clearWakeCooldown) {
}
