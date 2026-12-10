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
            return self.history.get(path.split("/")[4], [])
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


if __name__ == "__main__":
    unittest.main()
