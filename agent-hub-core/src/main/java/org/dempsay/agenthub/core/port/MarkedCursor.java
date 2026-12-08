package org.dempsay.agenthub.core.port;

/**
 * Resulting read cursor position after an explicit {@code mark_read} operation.
 *
 * @param channelId channel metadata id
 * @param channelSlug channel slug
 * @param upToMessageId message id marked read, or null if the channel has no messages
 * @param cursor opaque pagination cursor of {@code upToMessageId}, or null if empty
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public record MarkedCursor(
        String channelId,
        String channelSlug,
        String upToMessageId,
        String cursor) {
}
