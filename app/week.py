"""This week, as the plan counts it: from one reset to the next. It answers what used the week up,
which chats are working right now, and when the glass will be empty."""
import time
from bisect import bisect_left
from datetime import datetime, timedelta
from itertools import accumulate

from .engine import _size, family, model_name
from .glass import WEEK

NOW = 600  # a chat with a step in the last 10 minutes is "working right now"
PAST = 8   # earlier weeks to show


def week(store, glass, now=None):
    now = now or time.time()
    steps, tools, titles = store.load()
    g = glass.left(steps, now)
    resets = g.get("resets")
    while resets and resets <= now:
        resets += WEEK
    start = resets - WEEK if resets else now - WEEK  # without a reading: simply the last 7 days
    recent = []
    for s in reversed(steps):  # newest first
        if s["ts"] < start - PAST * WEEK:
            break
        if s["ts"] <= now:
            recent.append(s)
    times = [s["ts"] for s in reversed(recent)]
    sums = list(accumulate((s["cost"] for s in reversed(recent)), initial=0.0))

    def cost(a, b):
        return sums[bisect_left(times, b)] - sums[bisect_left(times, a)]

    windows = {"week": start, "day": now - 86400, "hour": now - 3600}
    return {"glass": g, "start": start, "resets": resets, "now": now,
            "days": _days(g, start, resets, now, cost) if g["known"] else [],
            "used": {k: _used(recent, a, titles) for k, a in windows.items()},
            "pace": {k: cost(a, now + 1) / max(1, (now - a) / 3600) for k, a in windows.items()},
            "live": _live(steps, recent, tools, titles, now),
            "weeks": [{"start": start - i * WEEK, "end": start - (i - 1) * WEEK,
                       "cost": cost(start - i * WEEK, start - (i - 1) * WEEK)} for i in range(1, PAST + 1)]}


def _days(g, start, resets, now, cost):
    """How full the glass was at the start and the end of every day, counted back from what is left now."""
    def level(at):
        return max(0.0, min(100.0, (g["left"] - g["over"] + cost(at, now + 1)) / g["full"] * 100))

    out, a = [], start
    while a < resets:
        midnight = datetime.fromtimestamp(a).replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
        b = min(midnight.timestamp(), resets)
        end = min(b, now + 1)
        out.append({"start": a, "day": datetime.fromtimestamp(a).date().isoformat(), "future": a > now,
                    "today": a <= now < b, "cost": cost(a, end), "from": level(a), "to": level(end)})
        a = b
    return out


def _used(recent, start, titles, most=8):
    chats = {}
    for s in recent:
        if s["ts"] < start:
            break
        c = chats.setdefault(s["chat"], {"id": s["chat"], "title": titles.get(s["chat"]) or "Chat without a name",
                                         "project": s["project"], "last": s["ts"], "cost": 0.0, "steps": 0, "helper": 0.0})
        c["cost"] += s["cost"]
        c["steps"] += 1
        c["helper"] += s["cost"] if s["helper"] else 0
    top = sorted(chats.values(), key=lambda c: -c["cost"])
    return {"cost": sum(c["cost"] for c in top), "count": len(top), "chats": top[:most]}


def _live(steps, recent, tools, titles, now):
    chats = {}
    for s in recent:
        if s["ts"] < now - 3600:
            break
        if s["chat"] not in chats and s["ts"] < now - NOW:
            continue
        c = chats.setdefault(s["chat"], {
            "id": s["chat"], "title": titles.get(s["chat"]) or "Chat without a name", "project": s["project"],
            "last": s["ts"], "tool": None, "size": 0, "model": model_name(s["model"]), "family": family(s["model"]),
            "hour": 0.0, "steps": 0, "helpers": 0, "cost": 0.0})
        c["hour"] += s["cost"]
        c["steps"] += 1
        c["helpers"] += s["helper"]
        c["tool"] = c["tool"] or (tools.get(s["id"]) or [None])[-1]
    for s in steps if chats else ():  # oldest first, so the newest step of the chat itself, not of a helper, stays
        c = chats.get(s["chat"])
        if c:
            c["cost"] += s["cost"]
            if not s["helper"]:
                c.update(size=_size(s), model=model_name(s["model"]), family=family(s["model"]))
    return sorted(chats.values(), key=lambda c: -c["hour"])
