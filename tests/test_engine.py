import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path

from app import demo, engine, server


def line(id="m1", chat="c1", model="claude-opus-5-6", out=100, when="2026-12-01T10:00:00Z", **more):
    usage = {"input_tokens": 10, "output_tokens": out, "cache_read_input_tokens": 1000,
             "cache_creation_input_tokens": 500, "cache_creation": {"ephemeral_1h_input_tokens": 500}}
    usage.update(more.pop("usage", {}))
    return json.dumps({"type": "assistant", "sessionId": chat, "timestamp": when, "cwd": "/work/shop",
                       "message": {"id": id, "model": model, "usage": usage, "content": more.pop("content", [])}, **more},
                      separators=(",", ":")) + "\n"


class Prices(unittest.TestCase):
    def test_every_part_uses_the_public_price(self):
        p = engine.price_step("claude-opus-5-6", 1e6, 1e6, 1e6, 1e6, 1e6, searches=100)
        self.assertAlmostEqual(p["new"], 4)
        self.assertAlmostEqual(p["write"], 20)
        self.assertAlmostEqual(p["reread"], 0.20)
        self.assertAlmostEqual(p["remember"], 5 + 8)
        self.assertAlmostEqual(p["search"], 1)

    def test_fast_and_us_only_cost_more(self):
        normal = sum(engine.price_step("claude-opus-5-6", 10, 10, 10, 10, 10).values())
        fast = sum(engine.price_step("claude-opus-5-6", 10, 10, 10, 10, 10, fast=1, us=1).values())
        self.assertAlmostEqual(fast, normal * 2.2)

    def test_haiku_long_prompt(self):
        short = engine.price_step("claude-haiku-5-5", 100_000, 0, 0, 0, 0)["new"]
        long = engine.price_step("claude-haiku-5-5", 100_001, 0, 0, 0, 0)["new"]
        self.assertAlmostEqual(short, 0.01)
        self.assertAlmostEqual(long, 0.05, places=4)

    def test_model_names(self):
        self.assertEqual(engine.find_price("claude-opus-4-8-20260101")["name"], "Opus 4.8")
        self.assertEqual(engine.find_price("claude-sonnet-4-20250514")["name"], "Sonnet 4")
        self.assertIsNone(engine.find_price("claude-opus-4-9"))
        self.assertIsNone(engine.find_price("some-other-model"))


class Reading(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.file = self.dir / "chat.jsonl"
        self.store = engine.Store()
        self.addCleanup(self.store.db.close)

    def read(self):
        self.assertTrue(self.store.scan([self.dir]))
        return self.store.load()

    def test_one_answer_on_many_lines_counts_once(self):
        self.file.write_text(line(out=5) + line(out=100) + line(out=100), encoding="utf-8")
        steps, _, _ = self.read()
        self.assertEqual([s["output"] for s in steps], [100])

    def test_copied_chat_counts_once(self):
        self.file.write_text(line(), encoding="utf-8")
        (self.dir / "copy.jsonl").write_text(line(chat="c2"), encoding="utf-8")
        self.assertEqual(len(self.read()[0]), 1)

    def test_only_new_lines_are_read_and_half_lines_wait(self):
        second = line(id="m2")
        self.file.write_text(line() + second[:40], encoding="utf-8")
        self.assertEqual(len(self.read()[0]), 1)
        with open(self.file, "a", encoding="utf-8") as f:
            f.write(second[40:])
        self.assertEqual(len(self.read()[0]), 2)

    def test_broken_lines_are_skipped(self):
        self.file.write_text('{"type":"assistant"\n[]\nnull\n' + line(when="nonsense") + line(id="ok"), encoding="utf-8")
        self.assertEqual([s["id"] for s in self.read()[0]], ["ok"])

    def test_deleted_records_stay_in_the_history(self):
        self.file.write_text(line(), encoding="utf-8")
        self.read()
        self.file.unlink()
        self.assertEqual(len(self.read()[0]), 1)

    def test_names_and_tools(self):
        said = json.dumps({"type": "user", "sessionId": "c1", "message": {"content": "<b>x</b> Fix  my shop"}},
                          separators=(",", ":")) + "\n"
        named = '{"type":"ai-title","sessionId":"c1","aiTitle":"Shop fixes"}\n'
        self.file.write_text(said + line(content=[{"type": "tool_use", "id": "t1", "name": "Bash"}]), encoding="utf-8")
        _, tools, titles = self.read()
        self.assertEqual((titles["c1"], tools["m1"]), ("Fix my shop", ["Bash"]))
        with open(self.file, "a", encoding="utf-8") as f:
            f.write(named)
        self.assertEqual(self.read()[2]["c1"], "Shop fixes")

    def test_project_names(self):
        self.assertEqual(engine.project_name(r"C:\work\shop\.claude\worktrees\fix"), "shop")
        self.assertEqual(engine.project_name(str(Path.home())), "Home folder")
        self.assertEqual(engine.project_name(None), "Home folder")


class Numbers(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.store = engine.Store()
        cls.now = datetime(2026, 12, 23, 18)
        demo.fill(cls.store, now=cls.now)
        cls.today = cls.now.date()

    @classmethod
    def tearDownClass(cls):
        cls.store.db.close()

    def test_every_view_adds_up_to_the_same_total(self):
        for first, last in ((self.today, None), (self.today - timedelta(6), None), (None, None),
                            (date(2026, 10, 1), date(2026, 10, 31))):
            with self.subTest(first=first):
                s = engine.summary(self.store, first, last, today=self.today)
                cost = s["total"]["cost"]
                self.assertGreater(cost, 0)
                for name in ("models", "projects", "chats", "heat"):
                    self.assertAlmostEqual(sum(x["cost"] for x in s[name]), cost, msg=name)
                self.assertAlmostEqual(sum(s["parts"].values()), cost)
                bars = sum(b["cost"] for x in s["series"] for k, b in x.items() if k != "key")
                self.assertAlmostEqual(bars, cost)

    def test_chat_story_matches_the_list(self):
        top = engine.summary(self.store, today=self.today)["chats"][0]
        story = engine.chat_detail(self.store, top["id"])
        self.assertAlmostEqual(story["cost"], top["cost"])
        self.assertEqual(story["steps"], top["steps"])

    def test_memory_saving_counts_what_saving_costs(self):
        store = engine.Store()
        row = ("a", "c", self.now.timestamp(), "claude-opus-5-6", "p", 0, 0, 0, 1_000_000, 0, 1_000_000, 0, 0, 0)
        store.add([row])
        # Full price $4 instead of $0.20 for reading, but $8 instead of $4 for saving.
        self.assertAlmostEqual(engine.summary(store, today=self.today)["saved"], 3.8 - 4)
        store.db.close()

    def chat(self, sizes, model="claude-opus-5-6", gap=60, helper=0, chat="c", out=0):
        """Steps that read `size` tokens again. A size given as (n,) is saved to memory instead."""
        t = datetime(2026, 12, 23, 1).timestamp()
        return [(f"{chat}{helper}{i}", chat, t + i * gap, model, "p", helper, 0, out,
                 0 if isinstance(n, tuple) else n, 0, n[0] if isinstance(n, tuple) else 0, 0, 0, 0)
                for i, n in enumerate(sizes)]

    def of(self, *chats):
        store = engine.Store()
        self.addCleanup(store.db.close)
        for c in chats:
            store.add(c)
        return store, engine.summary(store, self.today, today=self.today)

    def test_only_the_part_over_the_limit_is_waste(self):
        store, s = self.of(self.chat([100_000, 200_000, 300_000, 400_000]))
        # 100,000 + 200,000 tokens too many, read again at $0.20 for a million
        self.assertAlmostEqual(s["waste"]["long"], 0.06)
        self.assertEqual(engine.chat_detail(store, "c")["over"], 3)
        self.assertAlmostEqual(engine.chat_detail(store, "c")["long"], 0.06)

    def test_helpers_do_not_make_a_chat_long(self):
        self.assertEqual(self.of(self.chat([500_000], helper=1))[1]["waste"]["long"], 0)

    def test_a_break_counts_only_when_the_chat_is_saved_again(self):
        self.assertAlmostEqual(self.of(self.chat([(50_000,), (50_000,)], gap=3700))[1]["waste"]["back"], 0.4)
        self.assertEqual(self.of(self.chat([(50_000,), (50_000,)], gap=3500))[1]["waste"]["back"], 0)
        self.assertEqual(self.of(self.chat([(50_000,), 50_000], gap=3700))[1]["waste"]["back"], 0)

    def test_small_jobs_are_compared_with_sonnet(self):
        _, s = self.of(self.chat([50_000] * 3, out=100), self.chat([50_000] * 30, chat="long"),
                       self.chat([50_000], chat="sonnet", model="claude-sonnet-5-6"))
        cost = 3 * (0.01 + 0.002)
        self.assertEqual(s["waste"]["small_chats"], 1)
        self.assertAlmostEqual(s["waste"]["small"], cost / 2)

    def test_tips_name_the_chat_and_the_saving(self):
        _, s = self.of(self.chat([1_000_000] * 40, chat="big"), self.chat([210_000] * 2, chat="less"))
        t = s["tips"][0]
        self.assertEqual((t["kind"], t["chat"], t["count"], t["step"]), ("long", "big", 2, 1))
        self.assertAlmostEqual(t["value"], s["waste"]["long"])
        self.assertAlmostEqual(t["own"], 40 * 0.16)

    def test_waste_is_never_more_than_the_cost_and_tokens_add_up(self):
        for first in (self.today, self.today - timedelta(6), None):
            s = engine.summary(self.store, first, today=self.today)
            self.assertLess(sum(s["waste"][k] for k in ("long", "back", "small")), s["total"]["cost"])
            self.assertTrue(all(0 <= c["save"] <= c["cost"] for c in s["chats"]))
            self.assertLessEqual(len(s["tips"]), 4)
            tokens = sum(s["total"][k] for k in ("input", "read", "written", "output"))
            for name in ("models", "projects", "chats"):
                self.assertEqual(sum(x["tokens"] for x in s[name]), tokens, name)
            self.assertEqual(s["total"]["tokens"], tokens)

    def test_no_records(self):
        store = engine.Store()
        s = engine.summary(store, today=self.today)
        store.db.close()
        self.assertTrue(s["empty"])
        self.assertEqual(s["total"]["cost"], 0)


class Page(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        store = engine.Store()
        demo.fill(store, days=5)
        cls.srv = server.Server(0, store, [], demo=True)
        cls.port = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()

    def get(self, path, method="GET", data=None, **headers):
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            with e:
                return e.code, e.read()

    def test_pages_answer(self):
        for path in ("/", "/style.css", "/app.js", "/icon.svg", "/api/summary", "/api/status", "/api/prices", "/api/glass"):
            self.assertEqual(self.get(path)[0], 200, path)

    def test_the_glass_takes_a_reading(self):
        said = json.dumps({"used": 40, "resets": datetime.now().timestamp() + 86400}).encode()
        code, body = self.get("/api/glass", "POST", said)
        self.assertEqual((code, json.loads(body)["used"]), (200, 40))
        for bad in (b"", b"[]", b'{"used": 40}', b'{"used": "x", "resets": 1}'):
            self.assertEqual(self.get("/api/glass", "POST", bad)[0], 400)

    def test_bad_requests(self):
        self.assertEqual(self.get("/api/summary?first=soon")[0], 400)
        self.assertEqual(self.get("/api/chat?id=nope")[0], 404)
        self.assertEqual(self.get("/../start.py")[0], 404)

    def test_other_websites_are_refused(self):
        self.assertEqual(self.get("/api/summary", Host="evil.example")[0], 403)
        self.assertEqual(self.get("/api/summary", Origin="https://evil.example")[0], 403)
        self.assertEqual(self.get("/api/scan", "POST", Origin="https://evil.example")[0], 403)


if __name__ == "__main__":
    unittest.main()
