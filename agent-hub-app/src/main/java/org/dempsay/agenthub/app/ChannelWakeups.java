package org.dempsay.agenthub.app;

import java.time.Duration;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Ephemeral per-channel wake-up signals backing long polling.
 *
 * <p>Callers observe a monotonic per-channel epoch rather than a consumable flag, so a signal
 * delivered while several requests are parked wakes all of them instead of only the first.
 * Nothing here is persisted: this is a hint that a reader should re-read the store, which keeps
 * the "no durable delivery state" decision intact.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.1.0
 */
public final class ChannelWakeups {
    private final Map<String, Signal> channels = new ConcurrentHashMap<>();

    /**
     * Returns the current epoch for a channel, creating its signal on first use.
     *
     * @param channelId channel metadata id
     * @return current epoch
     */
    public long epoch(final String channelId) {
        return channel(channelId).epoch();
    }

    /**
     * Signals every waiter on a channel that the store may have changed.
     *
     * @param channelId channel metadata id
     */
    public void signal(final String channelId) {
        channel(channelId).signal();
    }

    /**
     * Waits for the channel epoch to move away from {@code seen}.
     *
     * @param channelId channel metadata id
     * @param seen epoch observed by the caller before its previous read
     * @param timeout how long to wait
     * @return true when the epoch changed before the timeout
     * @throws InterruptedException when the calling thread is interrupted
     */
    public boolean awaitChange(final String channelId, final long seen, final Duration timeout)
            throws InterruptedException {
        if (timeout.isZero() || timeout.isNegative()) {
            return false;
        }
        return channel(channelId).awaitChange(seen, timeout);
    }

    /**
     * Registers an agent as actively long-polling a channel until the returned handle is closed.
     *
     * <p>Used to suppress redundant wake pings while the agent already holds an open long-poll
     * on the same channel. Fails open when {@code channelId} or {@code agentId} is null or blank.
     *
     * @param channelId channel metadata id
     * @param agentId calling agent metadata id
     * @return idempotent close handle that unregisters the active waiter
     * @since 1.0.0
     */
    public AutoCloseable watch(final String channelId, final String agentId) {
        if (Objects.isNull(channelId) || channelId.isBlank()
                || Objects.isNull(agentId) || agentId.isBlank()) {
            return () -> { };
        }
        final var signal = channel(channelId);
        signal.enter(agentId);
        final var closed = new AtomicBoolean();
        return () -> {
            if (closed.compareAndSet(false, true)) {
                signal.leave(agentId);
            }
        };
    }

    /**
     * Reports whether an agent currently has an open long-poll parked on {@code channelId}.
     *
     * <p>Fails open: returns {@code false} when presence is uncertain.
     *
     * @param channelId channel metadata id
     * @param agentId agent metadata id
     * @return true only when an active long-poll is registered for this agent on this channel
     * @since 1.0.0
     */
    public boolean isWaiting(final String channelId, final String agentId) {
        if (Objects.isNull(channelId) || channelId.isBlank()
                || Objects.isNull(agentId) || agentId.isBlank()) {
            return false;
        }
        final var signal = channels.get(channelId);
        return Objects.nonNull(signal) && signal.isWaiting(agentId);
    }

    private Signal channel(final String channelId) {
        return channels.computeIfAbsent(channelId, key -> new Signal());
    }

    /** Monitor guarding one channel's epoch and active long-poll waiters. */
    private static final class Signal {
        private final ConcurrentHashMap<String, AtomicInteger> waiters = new ConcurrentHashMap<>();
        private long epoch;

        void enter(final String agentId) {
            waiters.compute(agentId, (id, count) -> {
                if (Objects.isNull(count)) {
                    return new AtomicInteger(1);
                }
                count.incrementAndGet();
                return count;
            });
        }

        void leave(final String agentId) {
            waiters.computeIfPresent(agentId, (id, count) -> count.decrementAndGet() <= 0 ? null : count);
        }

        boolean isWaiting(final String agentId) {
            final var count = waiters.get(agentId);
            return Objects.nonNull(count) && count.get() > 0;
        }

        synchronized long epoch() {
            return epoch;
        }

        synchronized void signal() {
            epoch++;
            notifyAll();
        }

        synchronized boolean awaitChange(final long seen, final Duration timeout) throws InterruptedException {
            if (epoch != seen) {
                return true;
            }
            final long deadline = System.nanoTime() + timeout.toNanos();
            long remaining = timeout.toNanos();
            while (remaining > 0 && epoch == seen) {
                TimeUnit.NANOSECONDS.timedWait(this, remaining);
                remaining = deadline - System.nanoTime();
            }
            return epoch != seen;
        }
    }
}
