package org.dempsay.agenthub.cli;

import java.io.PrintStream;
import java.util.Objects;

/**
 * Sets the board capability grants on an agent.
 *
 * <p>The only grant today is {@code archive}. It is independent of posting.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
final class CapabilitiesAdminCommand {
    private final PrintStream out;
    private final PrintStream err;

    CapabilitiesAdminCommand(final PrintStream out, final PrintStream err) {
        this.out = out;
        this.err = err;
    }

    int run(final String[] args) {
        if (args.length < 2 || isHelp(args[1])) {
            usage(args.length < 2);
            return args.length < 2 ? 2 : 0;
        }
        if (!"set".equals(args[1])) {
            err.println("agent-hub: unknown capabilities command '" + args[1] + "'");
            usage(true);
            return 2;
        }
        if (args.length > 2 && isHelp(args[2])) {
            usage(false);
            return 0;
        }
        final var agent = option(args, "--agent");
        final var key = AgentHubCli.resolveAdminKey(option(args, "--key"));
        if (Objects.isNull(agent) || agent.isBlank()) {
            err.println("agent-hub: --agent is required");
            return 2;
        }
        if (Objects.isNull(key)) {
            err.println("agent-hub: an administrator key is required");
            return 2;
        }
        final var capabilities = option(args, "--capabilities");
        final var answer = new BoardClient(base(args)).setCapabilities(key, agent.trim(),
                capabilities == null ? "" : capabilities);
        if (answer.wasError()) {
            err.println("agent-hub: could not reach the board");
            return 1;
        }
        if (answer.response().status() >= 400) {
            err.println("agent-hub: " + BoardClient.describe(answer.response()));
            return 1;
        }
        out.println("Capabilities for " + agent.trim() + ": "
                + answer.response().body().get("capabilities"));
        return 0;
    }

    private void usage(final boolean error) {
        final var stream = error ? err : out;
        stream.println("Usage: agent-hub admin capabilities set --agent ID [--capabilities archive]");
        stream.println();
        stream.println("Replaces the agent's board grants. Omit --capabilities to clear them.");
        stream.println("archive allows archive, unarchive, summaries, pin, unpin, and the audit log.");
        stream.println("It does not grant posting, and posting does not grant archive.");
    }

    private static String base(final String[] args) {
        return AgentHubCli.resolveBase(option(args, "--base"));
    }

    private static String option(final String[] args, final String name) {
        for (var i = 0; i < args.length - 1; i++) {
            if (name.equals(args[i]) && !args[i + 1].startsWith("--")) {
                return args[i + 1];
            }
        }
        return null;
    }

    private static boolean isHelp(final String arg) {
        return "help".equals(arg) || "--help".equals(arg) || "-h".equals(arg);
    }
}
