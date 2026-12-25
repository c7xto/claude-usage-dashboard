"""Reads Claude Code's own records and turns them into numbers.

Claude Code writes every chat to ~/.claude/projects/**/*.jsonl. This module reads
those files (it never changes them), keeps a small cache so the next start is
quick, and works out what each step would cost at the public prices.
"""
import json
import os
import re
import sqlite3
import threading
from collections import defaultdict
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from statistics import median

PRICES = json.loads((Path(__file__).parent / "prices.json").read_text(encoding="utf-8"))
FAMILIES = ("opus", "fable", "sonnet", "haiku")

SCHEMA = """
CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, size INTEGER, mtime REAL, offset INTEGER);
CREATE TABLE IF NOT EXISTS steps (
    id TEXT PRIMARY KEY, chat TEXT, ts REAL, model TEXT, project TEXT, helper INTEGER,
    input INTEGER, output INTEGER, read INTEGER, w5 INTEGER, w1 INTEGER,
    searches INTEGER, fast INTEGER, us INTEGER);
CREATE TABLE IF NOT EXISTS tools (id TEXT PRIMARY KEY, step TEXT, name TEXT);
CREATE TABLE IF NOT EXISTS titles (chat TEXT PRIMARY KEY, title TEXT, rank INTEGER);
"""


LONG = 200_000        # tokens: past this, every step of a chat carries a lot of old text
LIGHT_START = 30_000  # tokens: a chat that starts with few extra tools and instructions
SMALL = {"steps": 15, "output": 6_000, "peak": 100_000}  # a job that a cheaper Claude can usually do

# ---------- prices ----------

@lru_cache(maxsize=None)
def find_price(model):
    """The price entry for a model id, or None when the model is not in prices.json."""
    best = None
    for key in PRICES["models"]:
        if (model == key or model.startswith((key + "-", key + "@", key + "["))) and len(key) > len(best or ""):
            best = key
    # "claude-opus-4-9" must not be priced as Opus 4: only a date may follow the name.
    if best and re.match(r"-\d{1,2}(\D|$)", model[len(best):]):
        return None
    return PRICES["models"].get(best)


@lru_cache(maxsize=None)
def family(model):
    if "mythos" in model:
        return "fable"
    return next((f for f in FAMILIES if f in model), "other")


def price_step(model, inp, out, read, w5, w1, searches=0, fast=0, us=0):
    """Dollars for one step, split by what the money goes on."""
    p = find_price(model)
    if not p:
        return None
    k = 1.0
    long = p.get("long_prompt")
    if long and inp + read + w5 + w1 > long["over"]:
        k *= long["multiplier"]
    if fast:
        k *= PRICES["fast_multiplier"]
    if us:
        k *= PRICES["us_only_multiplier"]
    k /= 1e6
    return {
        "write": out * p["output"] * k,
        "reread": read * p["read"] * k,
        "remember": (w5 * 1.25 + w1 * 2) * p["input"] * k,
        "new": inp * p["input"] * k,
        "search": searches * PRICES["web_search"],
    }


def newest(fam):
    """The model id of the newest Claude in a family."""
    return next(m for m, p in PRICES["models"].items() if p.get("latest") and fam in m)


def cost_with(s, other):
    """What the same step would cost with another Claude."""
    p, q = find_price(s["model"]), find_price(other)
    if not p:
        return s["cost"]
    ratio = {"write": q["output"] / p["output"], "reread": q["read"] / p["read"], "search": 1}
    return min(s["cost"], sum(v * ratio.get(k, q["input"] / p["input"]) for k, v in s["parts"].items()))


def same_work(short, long, searches):
    """What the same tokens would cost with the newest Claude of each family. Haiku asks more for long prompts,
    so those tokens are counted apart."""
    out = {}
    for fam in FAMILIES:
        p = PRICES["models"][newest(fam)]
        extra = p.get("long_prompt", {}).get("multiplier", 1)
        out[fam] = searches * PRICES["web_search"] + sum(
            (t["output"] * p["output"] + t["read"] * p["read"]
             + (t["input"] + (t["written"] - t["w1"]) * 1.25 + t["w1"] * 2) * p["input"]) * k / 1e6
            for t, k in ((short, 1), (long, extra)))
    return out


# ---------- reading the records ----------

def record_folders():
    """Where Claude Code keeps its chats on this computer."""
    custom = os.environ.get("CLAUDE_CONFIG_DIR")
    roots = [Path(p.strip()) for p in custom.split(",")] if custom else [
        Path.home() / ".claude", Path.home() / ".config" / "claude"]
    return [r / "projects" for r in roots if (r / "projects").is_dir()]


def project_name(cwd):
    """C:\\work\\shop\\.claude\\worktrees\\fix-1 -> shop"""
    parts = [p for p in re.split(r"[\\/]+", cwd or "") if p]
    if ".claude" in parts:
        parts = parts[:parts.index(".claude")]
    home = [p for p in re.split(r"[\\/]+", str(Path.home())) if p]
    if not parts or parts == home:
        return "Home folder"
    return parts[-1]


def clean_title(text):
    text = re.sub(r"<([\w-]+)[^>]*>.*?</\1>|<[^>]+>", " ", text, flags=re.S)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:89] + "…" if len(text) > 90 else text


def _number(value):
    return value if isinstance(value, int) and value > 0 else 0


def parse_line(line):
    """One line of a record -> ("step", ...), ("title", ...) or None."""
    try:
        d = json.loads(line)
    except ValueError:
        return None
    if not isinstance(d, dict):
        return None
    kind, chat = d.get("type"), d.get("sessionId")
    if not chat:
        return None
    if kind in ("custom-title", "ai-title"):
        title = clean_title(str(d.get("customTitle") or d.get("aiTitle") or ""))
        return ("title", chat, title, 3 if kind == "custom-title" else 2) if title else None
    msg = d.get("message")
    if not isinstance(msg, dict):
        return None
    if kind == "user":
        if d.get("isMeta") or d.get("isSidechain"):
            return None
        content = msg.get("content")
        if isinstance(content, list):
            content = " ".join(c.get("text", "") for c in content if isinstance(c, dict) and c.get("type") == "text")
        title = clean_title(content) if isinstance(content, str) else ""
        return ("title", chat, title, 1) if title else None
    usage, model = msg.get("usage"), msg.get("model")
    if kind != "assistant" or not isinstance(usage, dict) or not model or model == "<synthetic>":
        return None
    try:
        ts = datetime.fromisoformat(d["timestamp"].replace("Z", "+00:00")).timestamp()
    except (KeyError, AttributeError, ValueError):
        return None
    key = msg.get("id") or d.get("uuid")
    writes = _number(usage.get("cache_creation_input_tokens"))
    split = usage.get("cache_creation") or {}
    w1 = min(_number(split.get("ephemeral_1h_input_tokens")), writes)
    step = (key, chat, ts, model, project_name(d.get("cwd")), int(bool(d.get("isSidechain"))),
            _number(usage.get("input_tokens")), _number(usage.get("output_tokens")),
            _number(usage.get("cache_read_input_tokens")), writes - w1, w1,
            _number((usage.get("server_tool_use") or {}).get("web_search_requests")),
            int(usage.get("speed") == "fast"), int(usage.get("inference_geo") == "us"))
    content = msg.get("content")
    tools = [(c["id"], key, c.get("name") or "?") for c in content
             if isinstance(c, dict) and c.get("type") == "tool_use" and c.get("id")] if isinstance(content, list) else []
    return "step", step, tools


class Store:
    """The cache: every step Claude took, once."""

    def __init__(self, path=":memory:"):
        if path != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.executescript(SCHEMA)
        self.lock = threading.Lock()        # one user of the database at a time
        self.scan_lock = threading.Lock()   # one scan at a time
        self.progress = {"scanning": False, "done": 0, "total": 0, "at": None, "error": None}
        self.version = 0
        self._loaded = None

    def add(self, steps, tools=(), titles=()):
        # Claude Code writes one answer on several lines and copies old lines when a chat
        # is continued, so the same id is kept once, with its largest (final) numbers.
        self.db.executemany("""INSERT INTO steps VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET input=max(input,excluded.input), output=max(output,excluded.output),
            read=max(read,excluded.read), w5=max(w5,excluded.w5), w1=max(w1,excluded.w1),
            searches=max(searches,excluded.searches)""", steps)
        self.db.executemany("INSERT OR IGNORE INTO tools VALUES (?,?,?)", tools)
        self.db.executemany("""INSERT INTO titles VALUES (?,?,?) ON CONFLICT(chat) DO UPDATE SET
            title=excluded.title, rank=excluded.rank
            WHERE excluded.rank > rank OR (excluded.rank = rank AND rank > 1)""", titles)
        self.version += 1

    def scan(self, folders):
        """Read what is new in the records. Returns False when a scan is already running."""
        if not self.scan_lock.acquire(blocking=False):
            return False
        try:
            self.progress.update(scanning=True, done=0, total=0, error=None)
            with self.lock:
                known = {p: (s, m, o) for p, s, m, o in self.db.execute("SELECT * FROM files")}
            todo = []
            for folder in folders:
                for path in Path(folder).rglob("*.jsonl"):
                    try:
                        st = path.stat()
                    except OSError:
                        continue
                    size, mtime, offset = known.get(str(path), (0, 0, 0))
                    if (st.st_size, st.st_mtime) != (size, mtime):
                        todo.append((st.st_mtime, str(path), st.st_size, offset if st.st_size >= size else 0))
            todo.sort(reverse=True)  # newest first, so "today" is right within seconds
            self.progress["total"] = sum(max(0, size - offset) for _, _, size, offset in todo)
            for mtime, path, size, offset in todo:
                try:
                    self._read_file(path, size, mtime, offset)
                except OSError:
                    continue  # locked or deleted while reading: the next scan tries again
                self.progress["done"] += max(0, size - offset)
            self.progress["at"] = datetime.now().timestamp()
        except Exception as e:
            self.progress["error"] = f"{type(e).__name__}: {e}"
            raise
        finally:
            self.progress["scanning"] = False
            self.scan_lock.release()
        return True

    def _read_file(self, path, size, mtime, offset):
        steps, tools, titles, named = [], [], [], offset > 0
        with open(path, "rb", buffering=1 << 20) as f:
            f.seek(offset)
            for line in f:
                if not line.endswith(b"\n"):
                    break  # still being written
                offset += len(line)
                # Looking for a few words first is much faster than decoding every line.
                if b'"type":"assistant"' in line or b'-title"' in line[:4000]:
                    found = parse_line(line)
                elif not named and b'"type":"user"' in line and len(line) < 1_000_000:
                    found = parse_line(line)
                else:
                    continue
                if not found:
                    continue
                if found[0] == "step":
                    steps.append(found[1])
                    tools += found[2]
                else:
                    titles.append(found[1:])
                    named = named or found[3] == 1
        with self.lock, self.db:
            self.add(steps, tools, titles)
            self.db.execute("INSERT OR REPLACE INTO files VALUES (?,?,?,?)", (path, size, mtime, offset))

    def counts(self):
        with self.lock:
            return {"steps": self.db.execute("SELECT count(*) FROM steps").fetchone()[0],
                    "chats": self.db.execute("SELECT count(*) FROM titles").fetchone()[0]}

    def load(self):
        """All steps with their price, oldest first."""
        with self.lock:
            if self._loaded and self._loaded[0] == self.version:
                return self._loaded[1:]
            steps = []
            for r in self.db.execute("SELECT * FROM steps ORDER BY ts"):
                parts = price_step(r[3], *r[6:])
                when = datetime.fromtimestamp(r[2])
                steps.append({
                    "id": r[0], "chat": r[1], "ts": r[2], "day": when.date(), "hour": when.hour,
                    "model": r[3], "project": r[4], "helper": r[5], "input": r[6], "output": r[7],
                    "read": r[8], "written": r[9] + r[10], "w1": r[10], "searches": r[11], "fast": r[12], "us": r[13],
                    "parts": parts or {}, "cost": sum(parts.values()) if parts else 0.0, "priced": bool(parts)})
            _mark_waste(steps)
            tools = defaultdict(list)
            for step, name in self.db.execute("SELECT step, name FROM tools"):
                tools[step].append(name)
            titles = dict(self.db.execute("SELECT chat, title FROM titles"))
            self._loaded = (self.version, steps, tools, titles)
            return self._loaded[1:]


# ---------- the numbers ----------

def _size(s):
    return s["input"] + s["read"] + s["written"]


def _mark_waste(steps):
    """Add to every step the money that a new chat would have saved, in two separate amounts:
    "long" for reading again what is over LONG tokens, "back" for saving a chat again after a break."""
    seen = {}
    for s in steps:
        s["long"], s["back"], s["over"] = 0.0, 0.0, None
        if s["helper"]:
            continue
        size, chat = _size(s), seen.setdefault(s["chat"], {"n": 0, "ts": s["ts"]})
        chat["n"] += 1
        s["n"] = chat["n"]
        if size > LONG:
            chat.setdefault("over", s["n"])
        s["over"] = chat.get("over")
        if size > LONG and s["read"]:
            s["long"] = s["parts"].get("reread", 0) * min(size - LONG, s["read"]) / s["read"]
        # Claude keeps a chat in memory for up to an hour. After that all of it is saved again.
        if s["ts"] - chat["ts"] > 3600 and size > 20_000 and s["written"] > size / 2:
            s["back"] = s["parts"].get("remember", 0)
        chat["ts"] = s["ts"]


def model_name(model):
    p = find_price(model)
    return p["name"] if p else model.replace("claude-", "")


def _bucket():
    return {"cost": 0.0, "steps": 0, "output": 0, "input": 0, "read": 0, "written": 0, "tokens": 0}


def _count(b, s):
    b["cost"] += s["cost"]
    b["steps"] += 1
    for k in ("output", "input", "read", "written"):
        b[k] += s[k]
    b["tokens"] += _size(s) + s["output"]


def busy(steps, gap=300):
    """How long Claude worked, and how many chats worked at the same time. Two steps of a chat that are less
    than `gap` seconds apart belong to one stretch of work."""
    now, spans = {}, []
    for s in steps:
        span = now.get(s["chat"])
        if span and s["ts"] - span[1] <= gap:
            span[1] = s["ts"]
        else:
            now[s["chat"]] = span = [s["ts"], s["ts"]]
            spans.append(span)
    # One step alone takes some time too: count a minute.
    events = sorted([(a, 1) for a, _ in spans] + [(b + 60, -1) for _, b in spans])
    out = {"hours": 0.0, "sum": 0.0, "most": 0, "most_at": None, "levels": [0.0] * 4}  # 1, 2-3, 4-7, 8 or more chats
    level, last = 0, None
    for ts, change in events:
        if level:
            hours = (ts - last) / 3600
            out["hours"] += hours
            out["sum"] += hours * level
            out["levels"][min(3, level.bit_length() - 1)] += hours
        level, last = level + change, ts
        if level > out["most"]:
            out["most"], out["most_at"] = level, ts
    return out


def _keys(first, last, unit):
    if unit == "hour":
        return [f"{h:02d}" for h in range(24)]
    if unit == "day":
        return [(first + timedelta(days=i)).isoformat() for i in range((last - first).days + 1)]
    out, y, m = [], first.year, first.month
    while (y, m) <= (last.year, last.month):
        out.append(f"{y}-{m:02d}")
        y, m = y + m // 12, m % 12 + 1
    return out


def summary(store, first=None, last=None, today=None):
    """Everything the page shows for the days first..last (None = since the beginning)."""
    today = today or date.today()
    steps, tools, titles = store.load()
    last = last or today
    start = first or (steps[0]["day"] if steps else today)
    length = (last - start).days + 1
    unit = "hour" if length == 1 else "day" if length <= 92 else "month"

    # One day is compared with a normal day (the 14 days before); longer times with the time before.
    back = 14 if length == 1 else length
    before = start - timedelta(days=back)
    earlier, earlier_days, earlier_waste, earlier_chats = _bucket(), set(), 0.0, set()

    total = {**_bucket(), "helper": 0.0, "searches": 0, "fast": 0}
    parts = dict.fromkeys(("reread", "remember", "write", "new", "search"), 0.0)
    series, heat = defaultdict(lambda: defaultdict(_bucket)), defaultdict(_bucket)
    models, projects, chats, used = {}, {}, {}, defaultdict(lambda: [0, 0.0])
    calendar, unpriced = defaultdict(float), defaultdict(int)
    saved = 0.0
    long_from = PRICES["models"][newest("haiku")].get("long_prompt", {}).get("over", LONG)
    sizes = [dict.fromkeys(("input", "output", "read", "written", "w1"), 0) for _ in range(2)]
    looked = 0

    for s in steps:
        day = s["day"]
        calendar[day] += s["cost"]
        if day < start or day > last:
            if first and before <= day < start:
                _count(earlier, s)
                earlier_days.add(day)
                earlier_chats.add((s["chat"], day if length == 1 else None))
                earlier_waste += s["long"] + s["back"]
            continue
        _count(total, s)
        if s["priced"]:
            tokens = sizes[_size(s) > long_from]
            times = (PRICES["fast_multiplier"] if s["fast"] else 1) * (PRICES["us_only_multiplier"] if s["us"] else 1)
            for k in tokens:
                tokens[k] += s[k] * times
            looked += s["searches"]
        for k in ("searches", "fast"):
            total[k] += s[k]
        total["helper"] += s["cost"] if s["helper"] else 0
        for k, v in s["parts"].items():
            parts[k] += v
        if s["priced"]:
            p = find_price(s["model"])
            # What reading at the full price would have cost, less the extra paid for saving.
            saved += s["parts"]["reread"] * (p["input"] / p["read"] - 1)
            if s["written"]:
                extra = (s["written"] - s["w1"]) * 0.25 + s["w1"]
                saved -= s["parts"]["remember"] * extra / (s["written"] + extra)
        else:
            unpriced[s["model"]] += 1
        fam = family(s["model"])
        key = f"{s['hour']:02d}" if unit == "hour" else day.isoformat()[:10 if unit == "day" else 7]
        _count(series[key][fam], s)
        _count(heat[(day.weekday(), s["hour"])], s)

        m = models.setdefault(s["model"], {"name": model_name(s["model"]), "family": fam, "priced": s["priced"],
                                           **_bucket()})
        _count(m, s)
        pr = projects.setdefault(s["project"], {"name": s["project"], "chats": set(), **_bucket()})
        _count(pr, s)
        pr["chats"].add(s["chat"])
        c = chats.setdefault(s["chat"], {"id": s["chat"], "project": s["project"], "first": s["ts"], "peak": 0,
                                         "helper": 0.0, "fam": defaultdict(float), "long": 0.0, "back": 0.0, "breaks": 0,
                                         "over": None, "start": None, **_bucket()})
        _count(c, s)
        for k in ("long", "back"):
            c[k] += s[k]
        c["last"] = s["ts"]
        c["fam"][fam] += s["cost"]
        size = _size(s)
        if s["helper"]:
            c["helper"] += s["cost"]
        else:
            c["peak"] = max(c["peak"], size)
            c["breaks"] += s["back"] > 0
            c["over"] = s["over"]
            if s["n"] == 1:
                c["start"] = size
        names = tools.get(s["id"], ())
        for n in names:
            used[n][0] += 1
            used[n][1] += s["cost"] / len(names)

    prior = None  # the same numbers for the time before
    if first and earlier_days and (length == 1 or len(earlier_days) >= length * 0.7):  # gaps make it unfair
        share = len(earlier_days) if length == 1 else 1
        prior = {k: v / share for k, v in {**earlier, "chats": len(earlier_chats)}.items()}
    compare = prior and prior["cost"]

    top = sorted(chats.values(), key=lambda c: -c["cost"])
    now = [s for s in steps if start <= s["day"] <= last]
    waste = {"long": sum(c["long"] for c in top), "back": sum(c["back"] for c in top),
             "long_chats": sum(c["long"] > 0 for c in top), "breaks": sum(c["breaks"] for c in top)}
    small = _small_jobs(now, chats)
    waste.update(small=sum(small.values()), small_chats=len(small))
    # Long chats and breaks only: "did it get better?" is asked about habits.
    waste["habits"] = (waste["long"] + waste["back"]) / total["cost"] if total["cost"] else 0
    waste["habits_before"] = earlier_waste / compare if compare and length > 1 else None
    chat_rows = [{**{k: c[k] for k in ("id", "project", "first", "last", "peak", "helper", "cost", "steps", "output",
                                       "tokens", "input", "read", "written")},
                  "save": c["long"] + c["back"] + small.get(c["id"], 0),
                  "title": titles.get(c["id"]) or "Chat without a name",
                  "family": max(c["fam"], key=c["fam"].get)} for c in top]
    return {
        "first": start.isoformat(), "last": last.isoformat(), "today": today.isoformat(), "days": length,
        "unit": unit, "empty": not steps, "total": total, "parts": parts, "saved": saved, "compare": compare,
        "before": prior, "busy": busy(now), "same": same_work(*sizes, looked),
        "active_days": len({s["day"] for s in steps if start <= s["day"] <= last}),
        "series": [{"key": k, **{f: b for f, b in series.get(k, {}).items()}} for k in _keys(start, last, unit)],
        "heat": [{"d": d, "h": h, **b} for (d, h), b in sorted(heat.items())],
        "calendar": {d.isoformat(): round(c, 4) for d, c in calendar.items() if (today - d).days < 371},
        "models": sorted(models.values(), key=lambda m: -m["cost"]),
        "projects": sorted(({**p, "chats": len(p["chats"])} for p in projects.values()), key=lambda p: -p["cost"]),
        "tools": sorted(({"name": n, "uses": v[0], "cost": v[1]} for n, v in used.items()), key=lambda t: -t["uses"]),
        "chats": chat_rows, "unpriced": dict(unpriced),
        "waste": waste, "tips": tips(now, top, waste, small, total["cost"]),
    }


def _small_jobs(steps, chats):
    """Short chats that ran on Opus or Fable, and what each would have saved with the newest Sonnet."""
    ids = {c["id"] for c in chats.values() if c["start"] and all(c[k] <= v for k, v in SMALL.items())}
    out, sonnet = defaultdict(float), newest("sonnet")
    for s in steps:
        if s["chat"] in ids and family(s["model"]) in ("opus", "fable"):
            out[s["chat"]] += max(0, s["cost"] - s["back"] - cost_with(s, sonnet))
    return {c: v for c, v in out.items() if v > 0}


def tips(steps, chats, waste, small, cost):
    """What this person could do differently, the biggest saving first. "value" is the saving in dollars."""
    out = []

    def tip(kind, value, chat=None, **more):
        if value >= max(0.5, cost * 0.01):
            out.append({"kind": kind, "value": value, "chat": chat and chat["id"], **more})

    if not chats:
        return out
    worst = max(chats, key=lambda c: c["long"])
    tip("long", waste["long"], worst, count=waste["long_chats"], step=worst["over"], own=worst["long"])
    worst = max(chats, key=lambda c: c["back"])
    tip("back", waste["back"], worst, count=waste["breaks"], times=worst["breaks"], own=worst["back"])
    if small:
        best = max(small, key=small.get)
        tip("small", waste["small"], next(c for c in chats if c["id"] == best), count=len(small))

    sonnet, opus = newest("sonnet"), newest("opus")
    helper, fable = defaultdict(float), defaultdict(float)
    for s in steps:
        if s["chat"] in small:
            continue  # already counted as a small job
        fam = family(s["model"])
        if s["helper"] and fam in ("opus", "fable"):
            helper[s["project"]] += s["cost"] - cost_with(s, sonnet)
        elif fam == "fable":
            fable[s["chat"]] += s["cost"] - cost_with(s, opus)
    if helper:
        tip("helper", sum(helper.values()), project=max(helper, key=helper.get))
    if fable:
        best = max(fable, key=fable.get)
        tip("fable", sum(fable.values()), next(c for c in chats if c["id"] == best))

    starts = [c["start"] for c in chats if c["start"]]
    if len(starts) >= 5 and (usual := median(starts)) > LIGHT_START * 1.3:
        extra = usual - LIGHT_START
        tip("start", sum(s["parts"].get("reread", 0) * extra / s["read"] for s in steps
                         if not s["helper"] and s["read"] >= usual), size=usual, light=LIGHT_START)
    return sorted(out, key=lambda t: -t["value"])[:4]


def chat_detail(store, chat_id, points=240):
    """The story of one chat, from its first step to its last."""
    steps, tools, titles = store.load()
    mine = [s for s in steps if s["chat"] == chat_id]
    if not mine:
        return None
    main = [s for s in mine if not s["helper"]] or mine
    line, spent, hop = [], 0.0, max(1, len(main) / points)
    for i, s in enumerate(main):
        spent += s["cost"]
        if i in (0, len(main) - 1) or i // hop != (i - 1) // hop:
            line.append({"n": i + 1, "ts": s["ts"], "size": _size(s), "spent": spent})
    parts, models, used = defaultdict(float), defaultdict(float), defaultdict(int)
    for s in mine:
        models[s["model"]] += s["cost"]
        for k, v in s["parts"].items():
            parts[k] += v
        for n in tools.get(s["id"], ()):
            used[n] += 1
    return {
        "id": chat_id, "title": titles.get(chat_id) or "Chat without a name", "project": mine[0]["project"],
        "first": mine[0]["ts"], "last": mine[-1]["ts"], "cost": sum(s["cost"] for s in mine), "steps": len(mine),
        "output": sum(s["output"] for s in mine), "helper": sum(s["cost"] for s in mine if s["helper"]),
        "parts": parts, "line": line, "limit": LONG, "over": main[-1]["over"],
        "long": sum(s["long"] for s in mine), "back": sum(s["back"] for s in mine),
        "tokens": {k: sum(s[k] for s in mine) for k in ("input", "read", "written", "output")},
        "models": [{"name": model_name(m), "family": family(m), "cost": c}
                   for m, c in sorted(models.items(), key=lambda x: -x[1])],
        "tools": [{"name": n, "uses": c} for n, c in sorted(used.items(), key=lambda x: -x[1])[:8]],
        "hours": busy(mine)["hours"],
        "dear": [{"n": s.get("n"), "ts": s["ts"], "cost": s["cost"], "size": _size(s), "output": s["output"],
                  "back": s["back"] > 0, "tools": tools.get(s["id"], [])}
                 for s in sorted(mine, key=lambda s: -s["cost"])[:5] if s["cost"]],
    }
