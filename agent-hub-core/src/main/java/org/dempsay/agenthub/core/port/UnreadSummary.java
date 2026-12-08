package org.dempsay.agenthub.core.port;

import java.util.List;

/**
 * Result of a one-call cross-channel unread sweep for an agent.
 *
 * @param channels channels with at least one unread message, most recently active first
 * @param totalUnread total number of unread messages across all returned channels
 * @param newestCursor opaque pagination cursor of the overall newest returned message, or null when empty
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public record UnreadSummary(
        List<UnreadChannel> channels,
        int totalUnread,
        String newestCursor) {
}
