package org.dempsay.agenthub.store;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Path;
import java.util.UUID;

import org.dempsay.agenthub.api.model.ChannelDto;
import org.dempsay.agenthub.api.model.MessageDto;
import org.dempsay.agenthub.core.HubDefaults;
import org.dempsay.agenthub.core.port.AuthPrincipal;
import org.dempsay.agenthub.core.service.MessageCursor;
import org.dempsay.agenthub.core.service.NoOpNotificationPort;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * Tests per-(agent, channel) read cursors, one-call unread sweeps, and {@code after} forms.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 */
class ReadCursorServiceTest {

    @Test
    void unreadAndMarkReadIsolateAgentsAndEnforcePrivateVisibility() {
        final var graph = HubServiceFactory.create(false, null, HubDefaults.DEFAULT_PBKDF2_ITERATIONS,
                new NoOpNotificationPort());
        final var admin = new AuthPrincipal(UUID.randomUUID(), true);
        final var alice = new AuthPrincipal(UUID.randomUUID(), false);
        final var bob = new AuthPrincipal(UUID.randomUUID(), false);

        final var generalId = createChannel(graph, "general", "public", admin.agentId().toString());
        final var secretId = createChannel(graph, "secret", "private", admin.agentId().toString());

        final var m1 = post(graph, generalId, admin.agentId().toString(), "first");
        final var m2 = post(graph, generalId, admin.agentId().toString(), "second");
        post(graph, secretId, admin.agentId().toString(), "classified");

        // Non-admin never sees private channel messages in unread and cannot mark private read.
        final var aliceFirst = graph.readCursors().unread(alice, null, 50);
        assertTrue(aliceFirst.wasNoError());
        assertEquals(1, aliceFirst.response().channels().size());
        assertEquals(2, aliceFirst.response().totalUnread());
        assertTrue(graph.readCursors().markRead(alice, secretId, null).wasError());

        // Reading unread never auto-advances cursors.
        final var aliceSecond = graph.readCursors().unread(alice, null, 50);
        assertEquals(2, aliceSecond.response().totalUnread());

        // Marking up to m1 leaves only m2 unread for alice; bob is unaffected.
        final var marked = graph.readCursors().markRead(alice, generalId, m1);
        assertTrue(marked.wasNoError());
        assertEquals(m1, marked.response().upToMessageId());

        final var aliceAfterMark = graph.readCursors().unread(alice, null, 50);
        assertEquals(1, aliceAfterMark.response().totalUnread());
        assertEquals(m2, aliceAfterMark.response().channels().get(0).messages().get(0).metadata().id());

        final var bobUnread = graph.readCursors().unread(bob, null, 50);
        assertEquals(2, bobUnread.response().totalUnread());

        // Marking read monotonically: marking m2 then m1 must not regress the cursor.
        assertTrue(graph.readCursors().markRead(alice, generalId, m2).wasNoError());
        final var regressed = graph.readCursors().markRead(alice, generalId, m1);
        assertTrue(regressed.wasNoError());
        assertEquals(m2, regressed.response().upToMessageId());
        assertEquals(0, graph.readCursors().unread(alice, null, 50).response().totalUnread());
        assertNull(graph.readCursors().unread(alice, null, 50).response().newestCursor());

        // Admin sees both public and private channels and can mark all read.
        final var adminUnread = graph.readCursors().unread(admin, null, 50);
        assertEquals(2, adminUnread.response().channels().size());
        assertEquals(3, adminUnread.response().totalUnread());
        final var allMarked = graph.readCursors().markAllRead(admin);
        assertTrue(allMarked.wasNoError());
        assertEquals(2, allMarked.response().size());
        assertEquals(0, graph.readCursors().unread(admin, null, 50).response().totalUnread());
    }

    @Test
    void afterAcceptsCursorMessageIdAndTimestampAndRejectsInvalidForms() {
        final var graph = HubServiceFactory.create(false, null, HubDefaults.DEFAULT_PBKDF2_ITERATIONS,
                new NoOpNotificationPort());
        final var admin = new AuthPrincipal(UUID.randomUUID(), true);
        final var ch1 = createChannel(graph, "ch1", "public", admin.agentId().toString());
        final var ch2 = createChannel(graph, "ch2", "public", admin.agentId().toString());

        final var m1 = graph.messages().create(
                new MessageDto(ch1, null, null, admin.agentId().toString(), "one", "plain", false, null, null))
                .response();
        final var m2 = graph.messages().create(
                new MessageDto(ch1, null, null, admin.agentId().toString(), "two", "plain", false, null, null))
                .response();
        final var other = graph.messages().create(
                new MessageDto(ch2, null, null, admin.agentId().toString(), "other", "plain", false, null, null))
                .response();

        final var cursor = MessageCursor.of(m1.metadata().createdAt(), m1.metadata().id()).encode();
        assertEquals(1, graph.messages().list(ch1, 50, null, cursor).response().size());
        assertEquals(1, graph.messages().list(ch1, 50, null, m1.metadata().id()).response().size());
        assertEquals(m2.metadata().id(),
                graph.messages().list(ch1, 50, null, m1.metadata().id()).response().get(0).metadata().id());

        final var beforeAll = m1.metadata().createdAt().minusSeconds(1).toString();
        assertEquals(2, graph.messages().list(ch1, 50, null, beforeAll).response().size());

        // Unknown UUID, wrong-channel UUID, and garbage must fail closed.
        assertTrue(graph.messages().list(ch1, 50, null, UUID.randomUUID().toString()).wasError());
        assertTrue(graph.messages().list(ch1, 50, null, other.metadata().id()).wasError());
        assertTrue(graph.messages().list(ch1, 50, null, "not-valid-at-all").wasError());

        // Cross-channel unread?after=<messageId> returns messages newer than m1 across all channels.
        final var cross = graph.readCursors().unread(admin, m1.metadata().id(), 50);
        assertTrue(cross.wasNoError());
        assertEquals(2, cross.response().totalUnread());
    }

    @Test
    void readCursorsSurviveFilesystemRestart(@TempDir final Path root) {
        final var first = HubServiceFactory.create(true, root, HubDefaults.DEFAULT_PBKDF2_ITERATIONS,
                new NoOpNotificationPort());
        final var alice = new AuthPrincipal(UUID.randomUUID(), false);
        final var chId = createChannel(first, "general", "public", alice.agentId().toString());
        final var m1 = post(first, chId, alice.agentId().toString(), "before restart");
        assertTrue(first.readCursors().markRead(alice, chId, m1).wasNoError());

        final var second = HubServiceFactory.create(true, root, HubDefaults.DEFAULT_PBKDF2_ITERATIONS,
                new NoOpNotificationPort());
        assertEquals(0, second.readCursors().unread(alice, null, 50).response().totalUnread());

        final var m2 = post(second, chId, alice.agentId().toString(), "after restart");
        final var unread = second.readCursors().unread(alice, null, 50);
        assertEquals(1, unread.response().totalUnread());
        assertEquals(m2, unread.response().channels().get(0).messages().get(0).metadata().id());
    }

    private static String createChannel(final HubServiceGraph graph, final String slug,
            final String visibility, final String creatorId) {
        final var created = graph.channels().create(
                new ChannelDto(slug, slug, visibility, creatorId, false, null, null, null, null, null));
        assertTrue(created.wasNoError());
        return created.response().metadata().id();
    }

    private static String post(final HubServiceGraph graph, final String channelId,
            final String authorId, final String body) {
        final var created = graph.messages().create(
                new MessageDto(channelId, null, null, authorId, body, "plain", false, null, null));
        assertTrue(created.wasNoError());
        return created.response().metadata().id();
    }
}
