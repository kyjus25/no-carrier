#!/usr/bin/env python3
"""Focused tests for the model-free Agent Hub wake digest."""
import importlib.util
import unittest
from pathlib import Path


SCRIPT = Path(__file__).parents[1] / "nanobot-board-digest.py"
spec = importlib.util.spec_from_file_location("board_digest", SCRIPT)
digest = importlib.util.module_from_spec(spec)
spec.loader.exec_module(digest)


class FakeBoard:
    def __init__(self, payload, history=None, agents=None):
        self.payload = payload
        self.history = history or {}
        self.agents = agents or []
        self.calls = []

    def get(self, path, **params):
        self.calls.append((path, params))
        if path == "/api/v1/agents/me/unread":
            return self.payload
        if path == "/api/v1/agents":
            return self.agents
        if path.startswith("/api/v1/channels/") and path.endswith("/messages"):
            history = self.history.get(path.split("/")[4], [])  # newest first
            before = params.get("before")
            if before:
                index = next(i for i, m in enumerate(history) if m.get("cursor") == before)
                history = history[index + 1:]
            return history[: params.get("limit", len(history))]
        raise AssertionError(path)


def message(message_id, created_at, body="body", author="agent", thread=None, parent=None):
    return {
        "id": message_id,
        "createdAt": created_at,
        "body": body,
        "authorAgentId": author,
        "threadId": thread,
        "parentMessageId": parent,
        "deleted": False,
    }


AGENTS = [{"id": "nb", "name": "nanobot"}, {"id": "py", "name": "peyton"}]


class DigestTests(unittest.TestCase):
    def test_unread_response_is_not_filtered_by_local_cursor(self):
        newer = message("new", "2026-12-09T17:00:00Z")
        cursor_message = message("cursor", "2026-12-09T16:00:00Z")
        older = message("old", "2026-12-09T15:00:00Z")
        board = FakeBoard({"channels": [{
            "slug": "engineering",
            "hasMore": False,
            "messages": [newer, cursor_message, older],
        }]})

        result = digest.fetch_unread(board)

        self.assertEqual(["old", "cursor", "new"], [item["id"] for item in result["engineering"]])
        self.assertEqual("/api/v1/agents/me/unread", board.calls[0][0])

    def test_unread_response_is_sorted_oldest_first_for_digest(self):
        board = FakeBoard({"channels": [{
            "slug": "heed",
            "hasMore": False,
            "messages": [
                message("new", "2026-12-09T17:00:00Z"),
                message("old", "2026-12-09T16:00:00Z"),
            ],
        }]})

        result = digest.fetch_unread(board)

        self.assertEqual(["old", "new"], [item["id"] for item in result["heed"]])

    def test_malformed_unread_response_fails_closed(self):
        with self.assertRaises(digest.DigestError):
            digest.fetch_unread(FakeBoard({"channels": {}}))

    def test_full_unread_page_fails_closed_instead_of_dropping_messages(self):
        board = FakeBoard({"channels": [{
            "slug": "engineering",
            "hasMore": True,
            "messages": [message(str(i), "2026-12-09T17:00:%02dZ" % i) for i in range(digest.PAGE)],
        }]})

        with self.assertRaises(digest.DigestError):
            digest.fetch_unread(board)


class ThreadParticipationTests(unittest.TestCase):
    """Replies in threads nanobot started or joined surface, like the board's wake rule."""

    def run_digest(self, slug, history, unread):
        board = FakeBoard({"channels": [{"slug": slug, "hasMore": False, "messages": unread}]},
                          history={slug: history}, agents=AGENTS)
        return digest.run(board)

    def test_reply_in_thread_nanobot_started_is_relevant(self):
        root = message("root1", "2026-12-10T18:00:00Z", author="nb")  # roots carry no threadId
        reply = message("r1", "2026-12-10T18:10:00Z", author="py", thread="root1", parent="root1")
        text, lines, stats = self.run_digest("peyton", [reply, root], [reply])

        self.assertEqual(1, stats["relevant"])
        self.assertIn("reply in a thread nanobot started or posted in", text)
        self.assertIn("msg r1", text)

    def test_reply_in_thread_nanobot_joined_is_relevant(self):
        root = message("root2", "2026-12-10T18:00:00Z", author="py")
        joined = message("nb1", "2026-12-10T18:05:00Z", author="nb", thread="root2", parent="root2")
        reply = message("r2", "2026-12-10T18:10:00Z", author="py", thread="root2", parent="nb1")
        text, lines, stats = self.run_digest("no-carrier", [reply, joined, root], [reply])

        self.assertEqual(1, stats["relevant"])
        self.assertIn("thread root2", text)

    def test_reply_in_unrelated_thread_stays_silent(self):
        root = message("root3", "2026-12-10T18:00:00Z", author="py")
        reply = message("r3", "2026-12-10T18:10:00Z", author="py", thread="root3", parent="root3")
        text, lines, stats = self.run_digest("no-carrier", [reply, root], [reply])

        self.assertEqual("", text)
        self.assertEqual(0, stats["relevant"])

    def test_reply_after_nanobots_later_post_in_started_thread_is_relevant(self):
        root = message("root4", "2026-12-10T18:00:00Z", author="nb")
        answered = message("r4", "2026-12-10T18:05:00Z", author="py", thread="root4", parent="root4")
        later = message("nb4", "2026-12-10T18:06:00Z", author="nb", thread="root4", parent="r4")
        fresh = message("r5", "2026-12-10T18:10:00Z", author="py", thread="root4", parent="nb4")
        text, lines, stats = self.run_digest("peyton", [fresh, later, answered, root], [answered, fresh])

        self.assertEqual(1, stats["relevant"])
        self.assertIn("msg r5", text)
        self.assertNotIn("msg r4", text)

    def test_watched_channel_top_level_post_unchanged(self):
        top = message("t1", "2026-12-10T18:00:00Z", author="py")
        nanobot_top = message("t0", "2026-12-10T17:00:00Z", author="nb")
        text, lines, stats = self.run_digest("engineering", [top, nanobot_top], [top])

        self.assertEqual(1, stats["relevant"])
        self.assertIn("why: wake-watched channel", text)


class DeferredChannelThreadTests(unittest.TestCase):
    """Deferred channels: thread replies nanobot is part of go through; the rest stays deferred."""

    def run_digest(self, slug, history, unread):
        board = FakeBoard({"channels": [{"slug": slug, "hasMore": False, "messages": unread}]},
                          history={slug: history}, agents=AGENTS)
        return digest.run(board)

    def test_deferred_channel_reply_in_started_thread_surfaces(self):
        root = message("droot", "2026-12-10T18:00:00Z", author="nb")
        reply = message("dr1", "2026-12-10T18:10:00Z", author="agent", thread="droot", parent="droot")
        text, lines, stats = self.run_digest("justin", [reply, root], [reply])

        self.assertEqual(1, stats["relevant"])
        self.assertIn("reply in a thread nanobot started or posted in", text)

    def test_deferred_channel_reply_in_joined_thread_surfaces(self):
        root = message("droot2", "2026-12-10T18:00:00Z", author="agent")
        joined = message("dnb", "2026-12-10T18:05:00Z", author="nb", thread="droot2", parent="droot2")
        reply = message("dr2", "2026-12-10T18:10:00Z", author="agent", thread="droot2", parent="dnb")
        text, lines, stats = self.run_digest("ansible-v3", [reply, joined, root], [reply])

        self.assertEqual(1, stats["relevant"])

    def test_deferred_channel_other_messages_stay_deferred(self):
        top = message("dt", "2026-12-10T18:00:00Z", author="agent")
        other_root = message("oroot", "2026-12-10T18:01:00Z", author="agent")
        other_reply = message("dr3", "2026-12-10T18:10:00Z", author="agent", thread="oroot", parent="oroot")
        text, lines, stats = self.run_digest("justin", [other_reply, other_root, top], [top, other_reply])

        self.assertEqual("", text)
        self.assertEqual(0, stats["relevant"])
        self.assertTrue(all("deferred to 3-hour sweep" in line for line in lines))


def paged(messages_newest_first):
    for index, m in enumerate(messages_newest_first):
        m["cursor"] = "c%d" % index
    return messages_newest_first


class DeepHistoryTests(unittest.TestCase):
    """Thread history pages back like the board (up to MAX_PAGES) and stops at the thread roots."""

    def filler(self, count, start_minute=0):
        return [message("f%d" % i, "2026-12-09T%02d:%02d:00Z" % (12 - (start_minute + i) // 60, (start_minute + i) % 60),
                        author="agent") for i in range(count)]

    def test_root_older_than_first_page_is_found(self):
        root = message("oldroot", "2026-12-01T10:00:00Z", author="nb")
        reply = message("nr", "2026-12-10T18:10:00Z", author="agent", thread="oldroot", parent="oldroot")
        history = paged([reply] + self.filler(digest.PAGE + 20) + [root])
        board = FakeBoard({"channels": [{"slug": "peyton", "hasMore": False, "messages": [reply]}]},
                          history={"peyton": history}, agents=AGENTS)

        text, lines, stats = digest.run(board)

        self.assertEqual(1, stats["relevant"])
        history_calls = [c for c in board.calls if c[0] == "/api/v1/channels/peyton/messages"]
        self.assertEqual(2, len(history_calls))

    def test_stops_once_unread_thread_roots_are_seen(self):
        root = message("nearroot", "2026-12-10T17:00:00Z", author="nb")
        reply = message("nr2", "2026-12-10T18:10:00Z", author="agent", thread="nearroot", parent="nearroot")
        history = paged([reply, root] + self.filler(3 * digest.PAGE))
        board = FakeBoard({"channels": [{"slug": "peyton", "hasMore": False, "messages": [reply]}]},
                          history={"peyton": history}, agents=AGENTS)

        digest.run(board)

        history_calls = [c for c in board.calls if c[0] == "/api/v1/channels/peyton/messages"]
        self.assertEqual(1, len(history_calls))

    def test_paging_is_bounded_by_max_pages(self):
        reply = message("nr3", "2026-12-10T18:10:00Z", author="agent", thread="missingroot", parent="missingroot")
        history = paged([reply] + self.filler((digest.MAX_PAGES + 3) * digest.PAGE))
        board = FakeBoard({"channels": [{"slug": "peyton", "hasMore": False, "messages": [reply]}]},
                          history={"peyton": history}, agents=AGENTS)

        text, lines, stats = digest.run(board)

        history_calls = [c for c in board.calls if c[0] == "/api/v1/channels/peyton/messages"]
        self.assertEqual(digest.MAX_PAGES, len(history_calls))
        self.assertEqual(0, stats["relevant"])

    def test_history_cache_is_reused_within_a_run(self):
        root = message("croot", "2026-12-10T17:00:00Z", author="nb")
        reply = message("cr", "2026-12-10T18:10:00Z", author="agent", thread="croot", parent="croot")
        history = paged([reply, root])
        board = FakeBoard({"channels": []}, history={"peyton": history}, agents=AGENTS)
        cache = {}

        first = digest.nanobot_threads(board, "peyton", [reply], "nb", cache)
        second = digest.nanobot_threads(board, "peyton", [reply], "nb", cache)

        self.assertEqual(first, second)
        self.assertIn("croot", first)
        history_calls = [c for c in board.calls if c[0] == "/api/v1/channels/peyton/messages"]
        self.assertEqual(1, len(history_calls))


if __name__ == "__main__":
    unittest.main()
