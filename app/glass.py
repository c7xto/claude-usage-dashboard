"""How much of the week is left. Claude only tells a rounded "88% used". The records know what the
work since the last reset was worth, so together they tell what one percent is worth."""
import json
import os
import time
from collections import defaultdict

from .engine import family

WEEK = 7 * 86400
ROUNDING = 0.5  # "88%" can be anything from 87.5 to 88.5
ENOUGH = 5      # percent: a reading below this is too rough to measure the glass with


class Glass:
    def __init__(self, file=None):
        self.file, self.readings = file, []
        try:
            self.readings = [self.check(r) for r in json.loads(file.read_text("utf-8"))] if file else []
        except (OSError, ValueError, TypeError, KeyError):
            pass

    @staticmethod
    def check(r):
        r = {k: float(r[k]) for k in ("at", "used", "resets")}
        if not (0 <= r["used"] <= 100 and r["at"] < r["resets"] <= r["at"] + WEEK + 3600):
            raise ValueError("Type a number from 0 to 100, and a reset time in the next 7 days.")
        return r

    def add(self, used, resets, now=None):
        self.readings = self.readings[-49:] + [self.check({"at": now or time.time(), "used": used, "resets": resets})]
        if self.file:
            self.file.parent.mkdir(parents=True, exist_ok=True)
            part = self.file.with_suffix(".part")
            part.write_text(json.dumps(self.readings), "utf-8")
            os.replace(part, self.file)

    def left(self, steps, now=None):
        """The money left until the reset, with the lowest and highest it can be."""
        now = now or time.time()
        if not self.readings:
            return {"known": False}
        last = self.readings[-1]

        def cost(start, end):
            total = 0.0
            for s in reversed(steps):
                if s["ts"] < start:
                    break
                total += s["cost"] if s["ts"] < end else 0
            return total

        # A high reading is the most exact one, because rounding matters less there. But one percent is not worth
        # the same every week, so a reading of this week wins as soon as it is good enough.
        same = [r for r in self.readings if abs(r["resets"] - last["resets"]) < 86400 and r["used"] >= ENOUGH
                and cost(r["resets"] - WEEK, r["at"])]  # nothing to measure with when the work was done elsewhere
        best = max(same or self.readings, key=lambda r: (r["used"], r["at"]))
        spent = cost(best["resets"] - WEEK, best["at"])
        if best["used"] < 1 or not spent:
            return {"known": False, "resets": last["resets"]}
        full, small, large = (spent / (best["used"] + x) * 100 for x in (0, ROUNDING, -ROUNDING))

        resets, new_week = last["resets"], False
        while resets <= now:
            resets, new_week = resets + WEEK, True
        if new_week:
            since = cost(resets - WEEK, now)
            left, low, high = full - since, small - since, large - since
        else:
            since, free = cost(last["at"], now), 100 - last["used"]
            left, low, high = (max(0, free + x) * f / 100 - since
                               for x, f in ((0, full), (-ROUNDING, small), (ROUNDING, large)))

        week = defaultdict(lambda: [0.0, 0])
        for s in reversed(steps):
            if s["ts"] < now - WEEK:
                break
            if s["cost"]:
                week[family(s["model"])][0] += s["cost"]
                week[family(s["model"])][1] += 1
        over, left = max(0, -left), max(0, left)
        return {"known": True, "left": left, "over": over, "low": max(0, low), "high": max(0, high), "full": full,
                "percent": left / full * 100, "resets": resets, "now": now, "read_at": last["at"],
                "used": last["used"], "new_week": new_week, "hour": cost(now - 3600, now),
                "steps": {f: left / (c / n) for f, (c, n) in week.items()}}
