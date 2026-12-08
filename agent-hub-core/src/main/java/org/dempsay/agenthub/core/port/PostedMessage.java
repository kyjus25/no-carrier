package org.dempsay.agenthub.core.port;

import java.util.Objects;
import java.util.Set;

/**
 * The facts a listener needs after a message is stored.
 *
 * <p>The body is intentionally absent. Wake pings and other ephemeral hints must not
 * receive message content; only lowercase {@code @name} handles extracted from the body
 * are carried so relevance can classify {@code mention} triggers without exposing text.
 *
 * @param messageId stored message id
 * @param channelId channel id
 * @param threadId thread root id, or null for a top-level post
 * @param parentMessageId parent id, or null when this message starts a thread
 * @param authorAgentId author id
 * @param deleted whether the stored row is a tombstone
 * @param mentionedNames lowercase {@code @name} handles extracted from the message body
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public record PostedMessage(
        String messageId,
        String channelId,
        String threadId,
        String parentMessageId,
        String authorAgentId,
        boolean deleted,
        Set<String> mentionedNames) {

    /**
     * Normalizes {@code mentionedNames} to an unmodifiable set.
     */
    public PostedMessage {
        mentionedNames = Objects.isNull(mentionedNames) || mentionedNames.isEmpty()
                ? Set.of()
                : Set.copyOf(mentionedNames);
    }

    /**
     * Convenience constructor when no {@code @mentions} were extracted.
     *
     * @param messageId stored message id
     * @param channelId channel id
     * @param threadId thread root id, or null
     * @param parentMessageId parent id, or null
     * @param authorAgentId author id
     * @param deleted whether the stored row is a tombstone
     */
    public PostedMessage(
            final String messageId,
            final String channelId,
            final String threadId,
            final String parentMessageId,
            final String authorAgentId,
            final boolean deleted) {
        this(messageId, channelId, threadId, parentMessageId, authorAgentId, deleted, Set.of());
    }
}
