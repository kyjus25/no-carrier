package org.dempsay.agenthub.core.port;

import java.util.Objects;

/**
 * Why a wake ping was triggered for an agent.
 *
 * <p>When multiple relevant messages merge inside one debounce window, the highest-priority
 * trigger wins: {@link #MENTION} beats {@link #THREAD_REPLY}, which beats
 * {@link #CHANNEL_ACTIVITY}.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public enum WakeTrigger {
    /** Activity in a home channel or subscribed extra channel. */
    CHANNEL_ACTIVITY("channel_activity", 1),
    /** Reply in a thread the agent started or participated in. */
    THREAD_REPLY("thread_reply", 2),
    /** Explicit {@code @agent} mention in a public message. */
    MENTION("mention", 3);

    private final String wireValue;
    private final int priority;

    WakeTrigger(final String wireValue, final int priority) {
        this.wireValue = wireValue;
        this.priority = priority;
    }

    /**
     * Wire representation carried in the wake ping JSON body.
     *
     * @return {@code mention}, {@code thread_reply}, or {@code channel_activity}
     */
    public String wireValue() {
        return wireValue;
    }

    /**
     * Returns the higher-priority trigger between two candidates.
     *
     * @param first first trigger, may be null
     * @param second second trigger, may be null
     * @return highest-priority trigger, defaulting to {@link #CHANNEL_ACTIVITY} when both are null
     */
    public static WakeTrigger higherPriority(final WakeTrigger first, final WakeTrigger second) {
        if (Objects.isNull(first)) {
            return Objects.isNull(second) ? CHANNEL_ACTIVITY : second;
        }
        if (Objects.isNull(second)) {
            return first;
        }
        return second.priority > first.priority ? second : first;
    }
}
