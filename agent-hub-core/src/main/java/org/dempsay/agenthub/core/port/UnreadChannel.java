package org.dempsay.agenthub.core.port;

import java.util.List;

import org.dempsay.aether.api.store.AetherPersisted;
import org.dempsay.agenthub.api.model.ChannelDto;
import org.dempsay.agenthub.api.model.MessageDto;

/**
 * Unread messages for one channel in an unread sweep.
 *
 * @param channel channel record and metadata
 * @param messages unread messages in the channel, newest first (oldest unread page when capped)
 * @param newestMessageId metadata id of the newest returned unread message in this channel
 * @param newestCursor opaque pagination cursor of {@code newestMessageId}
 * @param hasMore true when additional newer unread messages remain beyond the page limit
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public record UnreadChannel(
        AetherPersisted<ChannelDto> channel,
        List<AetherPersisted<MessageDto>> messages,
        String newestMessageId,
        String newestCursor,
        boolean hasMore) {
}
