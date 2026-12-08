package org.dempsay.agenthub.core.port;

/**
 * A completed operation that callers must distinguish by status, not only by success or failure.
 *
 * <p>Archive routes return 403, 404, 409, and 422 for expected cases. {@code ExceptionalResponse}
 * does not carry that code, so these operations use this record. {@code code} is null on success.
 *
 * @param <T> success payload
 * @param value payload, or null when {@code code} is set
 * @param code status token such as {@code FORBIDDEN}, or null
 * @param message human-readable explanation, or null
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public record Outcome<T>(T value, String code, String message) {
    /**
     * A successful outcome.
     *
     * @param <T> payload type
     * @param value payload
     * @return success
     */
    public static <T> Outcome<T> ok(final T value) {
        return new Outcome<>(value, null, null);
    }

    /**
     * A refused or failed outcome.
     *
     * @param <T> payload type
     * @param code status token
     * @param message explanation
     * @return failure
     */
    public static <T> Outcome<T> fail(final String code, final String message) {
        return new Outcome<>(null, code, message);
    }

    /**
     * Reports whether the operation succeeded.
     *
     * @return true when {@code code} is null
     */
    public boolean succeeded() {
        return code == null;
    }
}
