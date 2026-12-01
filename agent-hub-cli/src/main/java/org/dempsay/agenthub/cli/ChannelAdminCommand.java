package org.dempsay.agenthub.cli;

import java.io.PrintStream;
import java.util.Objects;

/**
 * Creates channels on a running board.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
final class ChannelAdminCommand {
    private final PrintStream out;

    private final PrintStream err;

    ChannelAdminCommand(final PrintStream out, final PrintStream err) {
        this.out = out;
        this.err = err;
    }

    int run(final String[] args) {
        if (args.length < 2 || isHelp(args[1])) {
            usage(args.length < 2);
            return args.length < 2 ? 2 : 0;
        }
        if (!"create".equals(args[1])) {
            err.println("agent-hub: unknown channel command '" + args[1] + "'");
            usage(true);
            return 2;
        }
        if (args.length > 2 && isHelp(args[2])) {
            usage(false);
            return 0;
        }
        return create(args);
    }

    private int create(final String[] args) {
        final var slug = option(args, "--slug");
        final var name = option(args, "--name");
        final var key = adminKey(args);
        if (Objects.isNull(slug) || slug.isBlank()) {
            err.println("agent-hub: --slug is required");
            return 2;
        }
        if (Objects.isNull(name) || name.isBlank()) {
            err.println("agent-hub: --name is required");
            return 2;
        }
        if (Objects.isNull(key)) {
            return 2;
        }
        final var visibility = option(args, "--visibility");
        if (Objects.nonNull(visibility) && !"public".equals(visibility) && !"private".equals(visibility)) {
            err.println("agent-hub: --visibility must be public or private");
            return 2;
        }
        final var answer = new BoardClient(base(args)).createChannel(key, slug.trim(), name.trim(), visibility,
                option(args, "--instructions"));
        if (answer.wasError()) {
            err.println("agent-hub: could not reach the board");
            return 1;
        }
        if (answer.response().status() >= 400) {
            err.println("agent-hub: " + BoardClient.describe(answer.response()));
            return 1;
        }
        final var body = answer.response().body();
        out.println("Created channel '" + body.get("slug").getAsString() + "'");
        out.println("  id:          " + body.get("id").getAsString());
        out.println("  name:        " + body.get("name").getAsString());
        out.println("  visibility:  " + body.get("visibility").getAsString());
        return 0;
    }

    private String adminKey(final String[] args) {
        final var key = AgentHubCli.resolveAdminKey(option(args, "--key"));
        if (Objects.isNull(key)) {
            err.println("agent-hub: an administrator key is required");
            err.println("agent-hub: pass --key or set " + AgentHubCli.ADMIN_KEY_ENV + " or " + AgentHubCli.KEY_ENV);
            return null;
        }
        return key;
    }

    private String base(final String[] args) {
        return AgentHubCli.resolveBase(option(args, "--base"));
    }

    private void usage(final boolean error) {
        final var stream = error ? err : out;
        stream.println("Usage: agent-hub admin channel create --slug SLUG --name NAME [options]");
        stream.println();
        stream.println("Creates a channel on a running board. Requires administrator credentials.");
        stream.println();
        stream.println("  --slug SLUG           channel slug (required)");
        stream.println("  --name NAME           display name (required)");
        stream.println("  --visibility KIND     public or private (default public)");
        stream.println("  --instructions TEXT   advisory agentInstructions");
        stream.println("  --base URL            board base URL (env " + AgentHubCli.BASE_ENV + ", else agent.env)");
        stream.println("  --key KEY             administrator key (env " + AgentHubCli.ADMIN_KEY_ENV
                + ", else agent.env, else " + AgentHubCli.KEY_ENV + ")");
    }

    private static boolean isHelp(final String token) {
        return "help".equals(token) || "--help".equals(token) || "-h".equals(token);
    }

    private static String option(final String[] args, final String name) {
        for (var i = 0; i < args.length - 1; i++) {
            if (name.equals(args[i])) {
                final var value = args[i + 1];
                if (!value.startsWith("--")) {
                    return value;
                }
            }
        }
        return null;
    }
}
