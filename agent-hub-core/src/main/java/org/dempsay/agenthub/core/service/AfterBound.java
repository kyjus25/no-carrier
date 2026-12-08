package org.dempsay.agenthub.core.service;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Function;

import org.dempsay.aether.api.store.AetherPersisted;
import org.dempsay.agenthub.api.model.MessageDto;
import org.dempsay.utils.exceptional.api.ExceptionalResponse;
import org.dempsay.utils.exceptional.api.ExceptionalSupplier;

/**
 * Exclusive lower bound for the {@code after} query parameter on channel reads and unread sweeps.
 *
 * <p>Accepts three unambiguous forms:
 * <ol>
 *   <li>An opaque {@link MessageCursor} token returned by a previous read</li>
 *   <li>A message UUID (resolved to that message's exact {@code (createdAt, id)} position,
 *       including tombstones; unknown or wrong-channel ids fail closed)</li>
 *   <li>An RFC 3339 / ISO-8601 UTC timestamp parsed via {@link Instant#parse(CharSequence)}</li>
 * </ol>
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public final class AfterBound {
    private final MessageCursor cursor;
    private final Instant instant;

    private AfterBound(final MessageCursor cursor, final Instant instant) {
        this.cursor = cursor;
        this.instant = instant;
    }

    /**
     * Wraps a decoded {@link MessageCursor}.
     *
     * @param cursor exclusive cursor position
     * @return bound
     */
    public static AfterBound ofCursor(final MessageCursor cursor) {
        return new AfterBound(cursor, null);
    }

    /**
     * Wraps an exclusive creation timestamp.
     *
     * @param instant exclusive timestamp
     * @return bound
     */
    public static AfterBound ofInstant(final Instant instant) {
        return new AfterBound(null, instant);
    }

    /**
     * Parses a non-blank {@code after} token as an opaque cursor, a message UUID, or an ISO-8601 instant.
     *
     * @param raw raw parameter value
     * @param lookup message lookup by UUID
     * @param requiredChannelId optional channel id that a message UUID must belong to, or null for cross-channel
     * @return parsed bound, or failure when malformed or when the message id does not exist
     */
    public static ExceptionalResponse<AfterBound> parse(
            final String raw,
            final Function<UUID, ExceptionalResponse<AetherPersisted<MessageDto>>> lookup,
            final String requiredChannelId) {
        if (Objects.isNull(raw) || raw.isBlank()) {
            return ExceptionalResponse.failure();
        }
        final var trimmed = raw.trim();

        final var asCursor = ExceptionalSupplier.of(() -> MessageCursor.decode(trimmed)).execute();
        if (asCursor.wasNoError()) {
            return ExceptionalResponse.success(ofCursor(asCursor.response()));
        }

        final var asUuid = ExceptionalSupplier.of(() -> UUID.fromString(trimmed)).execute();
        if (asUuid.wasNoError()) {
            if (Objects.isNull(lookup)) {
                return ExceptionalResponse.failure();
            }
            final var found = lookup.apply(asUuid.response());
            if (found.wasError()) {
                return ExceptionalResponse.failure();
            }
            final var persisted = found.response();
            if (Objects.nonNull(requiredChannelId)
                    && !requiredChannelId.equals(persisted.resource().channelId())) {
                return ExceptionalResponse.failure();
            }
            return ExceptionalResponse.success(ofCursor(
                    MessageCursor.of(persisted.metadata().createdAt(), persisted.metadata().id())));
        }

        final var asInstant = ExceptionalSupplier.of(() -> OffsetDateTime.parse(trimmed).toInstant()).execute();
        if (asInstant.wasNoError()) {
            return ExceptionalResponse.success(ofInstant(asInstant.response()));
        }

        return ExceptionalResponse.failure();
    }

    /**
     * Reports whether a message at {@code (createdAt, messageId)} is strictly newer than this bound.
     *
     * @param createdAt message creation instant
     * @param messageId message metadata id
     * @return true when strictly newer
     */
    public boolean matches(final Instant createdAt, final String messageId) {
        if (Objects.nonNull(cursor)) {
            return MessageCursor.of(createdAt, messageId).isNewerThan(cursor);
        }
        return createdAt.isAfter(instant);
    }
}
