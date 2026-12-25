import unittest
from datetime import datetime

from app import engine
from app.glass import WEEK, Glass
from app.week import week

RESET = datetime(2026, 12, 30, 22, 0).timestamp()
START = RESET - WEEK
HOUR = 3600


def store(*steps):
    """steps: (hours after the reset, chat, words written, helper)"""
    s = engine.Store()
    s.add([(f"s{i}", chat, START + h * HOUR, "claude-opus-5-6", "shop", helper, 0, out, 0, 0, 0, 0, 0, 0)
           for i, (h, chat, out, helper) in enumerate(steps)],
          [("t0", "s0", "Bash")], [(c, c.upper(), 3) for c in {x[1] for x in steps}])
    return s


class WeekTest(unittest.TestCase):
    # One million written tokens of Opus cost $20. 80% used is worth $80, so a full week is $100.
    def setUp(self):
        self.store = store((-24, "old", 500_000, 0), (1, "a", 1_000_000, 0), (30, "b", 2_000_000, 0),
                           (47.5, "b", 500_000, 1), (47.9, "a", 500_000, 0))
        self.glass = Glass()
        self.now = START + 48 * HOUR
        self.glass.add(80, RESET, self.now)
        self.week = week(self.store, self.glass, self.now)

    def test_days_follow_the_glass(self):
        days = self.week["days"]
        self.assertEqual([d["day"][-2:] for d in days], ["23", "24", "25", "26", "27", "28", "29", "30"])
        self.assertEqual([round(d["to"]) for d in days[:3]], [80, 80, 20])
        self.assertEqual(round(days[0]["from"]), 100)
        self.assertEqual([d["today"] for d in days].index(True), 2)
        self.assertTrue(days[3]["future"])
        self.assertAlmostEqual(days[2]["to"], self.week["glass"]["percent"])

    def test_what_used_the_week(self):
        used = self.week["used"]
        self.assertEqual([(c["id"], round(c["cost"])) for c in used["week"]["chats"]], [("b", 50), ("a", 30)])
        self.assertEqual(round(used["day"]["cost"]), 60)
        self.assertEqual(round(used["hour"]["cost"]), 20)
        self.assertAlmostEqual(used["week"]["chats"][0]["helper"], 10)
        self.assertAlmostEqual(sum(d["cost"] for d in self.week["days"]), used["week"]["cost"])

    def test_speed_and_earlier_weeks(self):
        self.assertAlmostEqual(self.week["pace"]["hour"], 20)
        self.assertAlmostEqual(self.week["pace"]["day"], 60 / 24)
        self.assertAlmostEqual(self.week["weeks"][0]["cost"], 10)
        self.assertEqual(self.week["weeks"][1]["cost"], 0)

    def test_only_chats_of_the_last_minutes_are_live(self):
        live = self.week["live"]
        self.assertEqual([c["id"] for c in live], ["a"])
        self.assertAlmostEqual(live[0]["cost"], 30)
        self.assertAlmostEqual(live[0]["hour"], 10)

    def test_without_a_reading_it_shows_the_last_seven_days(self):
        w = week(self.store, Glass(), self.now)
        self.assertEqual((w["days"], w["resets"]), ([], None))
        self.assertAlmostEqual(w["used"]["week"]["cost"], 90)
        self.assertEqual(week(engine.Store(), Glass(), self.now)["live"], [])

    def test_a_reading_from_last_week_rolls_over(self):
        w = week(self.store, self.glass, RESET + HOUR)
        self.assertEqual(w["start"], RESET)
        self.assertEqual(w["used"]["week"]["count"], 0)
        self.assertAlmostEqual(w["weeks"][0]["cost"], 80)

    def test_work_past_an_empty_glass_does_not_change_earlier_days(self):
        s = store((1, "a", 2_500_000, 0), (30, "a", 2_000_000, 0), (50, "b", 1_500_000, 0))
        g = Glass()
        g.add(90, RESET, START + 48 * HOUR)
        self.assertEqual([round(d["to"]) for d in week(s, g, START + 49 * HOUR)["days"][:3]], [50, 50, 10])
        self.assertEqual([round(d["to"]) for d in week(s, g, START + 51 * HOUR)["days"][:4]], [50, 50, 10, 0])

    def test_the_last_day_and_hour_go_past_the_reset(self):
        s = store((-3, "old", 1_000_000, 0), (0.5, "a", 100_000, 0))
        w = week(s, self.glass, START + HOUR)
        self.assertEqual((w["used"]["day"]["count"], w["used"]["week"]["count"]), (2, 1))
        self.assertAlmostEqual(w["pace"]["day"], 22 / 24)

    def test_a_live_chat_keeps_its_own_size_while_a_helper_works(self):
        s = engine.Store()
        s.add([("m", "a", START, "claude-opus-5-6", "p", 0, 0, 10, 300_000, 0, 0, 0, 0, 0),
               ("h", "a", START + 75 * 60, "claude-haiku-5-5", "p", 1, 0, 10, 9_000, 0, 0, 0, 0, 0)])
        c = week(s, Glass(), START + 77 * 60)["live"][0]
        self.assertEqual((c["size"], c["family"], c["steps"], c["helpers"]), (300_000, "opus", 1, 1))


class MoreNumbersTest(unittest.TestCase):
    def test_time_worked_and_chats_at_once(self):
        def step(minute, chat):
            return {"ts": minute * 60, "chat": chat}
        b = engine.busy([step(0, "a"), step(2, "b"), step(4, "a"), step(6, "b"), step(60, "a")])
        self.assertAlmostEqual(b["hours"] * 60, 7 + 1)      # 0 to 7, then one step alone
        self.assertAlmostEqual(b["sum"] * 60, 5 + 5 + 1)
        self.assertAlmostEqual(b["levels"][1] * 60, 3)      # both worked from 2 to 5
        self.assertEqual((b["most"], b["most_at"]), (2, 120))
        self.assertEqual(engine.busy([])["hours"], 0)

    def test_the_same_work_with_another_claude(self):
        s = store((1, "a", 1_000_000, 0))
        same = engine.summary(s)["same"]
        self.assertAlmostEqual(same["opus"], 20)
        self.assertAlmostEqual(same["fable"], 40)
        self.assertAlmostEqual(same["haiku"], 0.5)

    def test_the_same_claude_costs_the_same(self):
        s = engine.Store()
        s.add([(str(i), "c", START + i, "claude-haiku-5-5", "p", 0, 900, 70, size, 40, 30, 1, 0, 0)
               for i, size in enumerate((5_000, 99_000, 99_100, 250_000))])
        d = engine.summary(s)
        self.assertAlmostEqual(d["same"]["haiku"], d["total"]["cost"])

    def test_fast_steps_stay_fast_and_steps_without_a_price_are_left_out(self):
        s = engine.Store()
        s.add([("f", "c", START, "claude-opus-5-6", "p", 0, 10, 1_000_000, 500, 0, 0, 1, 1, 1),
               ("u", "c", START, "claude-opus-9", "p", 0, 0, 1_000_000, 0, 0, 0, 5, 0, 0)])
        d = engine.summary(s)
        self.assertAlmostEqual(d["same"]["opus"], d["total"]["cost"])

    def test_the_time_before(self):
        s = store((-24, "x", 1_000_000, 0), (0, "a", 2_000_000, 0), (0.1, "b", 0, 0))
        day = datetime.fromtimestamp(START).date()
        d = engine.summary(s, day, day, today=day)
        self.assertAlmostEqual(d["before"]["cost"], 20)
        self.assertEqual((d["before"]["chats"], d["before"]["steps"]), (1, 1))
        self.assertIsNone(engine.summary(s)["before"])

    def test_the_most_expensive_steps_of_a_chat(self):
        s = store((1, "a", 1_000, 0), (2, "a", 9_000, 0), (3, "a", 5_000, 0))
        self.assertEqual([x["n"] for x in engine.chat_detail(s, "a")["dear"]], [2, 3, 1])


if __name__ == "__main__":
    unittest.main()
