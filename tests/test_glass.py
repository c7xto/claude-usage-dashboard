import json
import tempfile
import unittest
from pathlib import Path

from app.glass import WEEK, Glass

RESET = 2_000_000_000.0
START = RESET - WEEK


def step(ts, cost, model="claude-opus-5-6"):
    return {"ts": START + ts, "cost": cost, "model": model}


class GlassTest(unittest.TestCase):
    def glass(self, *readings):
        g = Glass()
        for hours, used in readings:
            g.add(used, RESET, START + hours * 3600)
        return g

    def test_one_percent_is_worth_what_the_records_say(self):
        g = self.glass((10, 80))
        now = g.left([step(-60, 500), step(60, 50), step(120, 30)], START + 10 * 3600)
        self.assertAlmostEqual(now["full"], 100)  # the step before the reset is not counted
        self.assertAlmostEqual(now["left"], 20)
        self.assertAlmostEqual(now["percent"], 20)
        self.assertTrue(now["low"] < now["left"] < now["high"])

    def test_work_after_the_reading_empties_the_glass(self):
        g, steps = self.glass((10, 80)), [step(60, 80), step(11 * 3600, 5)]
        self.assertAlmostEqual(g.left(steps, START + 12 * 3600)["left"], 15)
        self.assertAlmostEqual(g.left(steps, START + 11.5 * 3600)["hour"], 5)
        self.assertEqual(g.left(steps + [step(12 * 3600, 99)], START + 13 * 3600)["left"], 0)

    def test_it_fills_up_after_the_reset(self):
        now = self.glass((10, 80)).left([step(60, 80), step(WEEK + 60, 10)], RESET + 3600)
        self.assertTrue(now["new_week"])
        self.assertAlmostEqual(now["left"], 90)
        self.assertEqual(now["resets"], RESET + WEEK)

    def test_the_highest_reading_sets_the_size_and_the_last_one_the_level(self):
        now = self.glass((10, 80), (20, 50)).left([step(60, 80)], START + 21 * 3600)
        self.assertAlmostEqual(now["full"], 100)
        self.assertAlmostEqual(now["left"], 50)

    def test_a_reading_of_this_week_beats_a_higher_one_of_last_week(self):
        g = Glass()
        g.add(99, START, START - 3600)
        g.add(4, RESET, START + 3600)
        steps = [step(-7200, 99), step(60, 8), step(5 * 3600, 72)]
        self.assertAlmostEqual(g.left(steps, START + 3600)["full"], 100)  # 4% is too rough
        g.add(40, RESET, START + 6 * 3600)
        self.assertAlmostEqual(g.left(steps, START + 6 * 3600)["full"], 200)

    def test_a_reading_without_any_records_uses_the_older_one(self):
        g = Glass()
        g.add(88, START, START - 3600)
        g.add(10, RESET, START + 3600)
        now = g.left([step(-7200, 88), step(2 * 3600, 40)], START + 3 * 3600)
        self.assertAlmostEqual(now["left"], 50)

    def test_steps_left_for_each_claude(self):
        steps = [step(60, 2), step(70, 4), step(80, 1, "claude-sonnet-5-6"), step(90, 1, "claude-sonnet-5-6")]
        now = self.glass((10, 80)).left(steps, START + 10 * 3600)
        self.assertAlmostEqual(now["left"], 2)
        self.assertAlmostEqual(now["steps"]["sonnet"], 2)
        self.assertAlmostEqual(now["steps"]["opus"], 2 / 3)

    def test_nothing_is_guessed_without_a_reading_or_records(self):
        self.assertFalse(Glass().left([step(60, 5)])["known"])
        self.assertFalse(self.glass((10, 0)).left([step(60, 5)], START + 11 * 3600)["known"])
        self.assertFalse(self.glass((10, 50)).left([], START + 11 * 3600)["known"])

    def test_impossible_readings_are_refused(self):
        for used, resets in ((101, RESET), (-1, RESET), (50, START), (50, RESET + WEEK), (float("nan"), RESET)):
            with self.assertRaises(ValueError):
                Glass().add(used, resets, START + 3600)

    def test_readings_are_kept_and_a_damaged_file_is_ignored(self):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "new" / "glass.json"
            Glass(file).add(88, RESET, START + 3600)
            self.assertEqual(Glass(file).readings[0]["used"], 88)
            file.write_text(json.dumps([{"used": 5}]), "utf-8")
            self.assertEqual(Glass(file).readings, [])


if __name__ == "__main__":
    unittest.main()
