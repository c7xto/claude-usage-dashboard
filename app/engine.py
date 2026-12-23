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
from pathlib import Path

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


# ---------- prices ----------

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
                    "read": r[8], "written": r[9] + r[10], "w1": r[10], "searches": r[11], "fast": r[12],
                    "parts": parts or {}, "cost": sum(parts.values()) if parts else 0.0, "priced": bool(parts)})
            tools = defaultdict(list)
            for step, name in self.db.execute("SELECT step, name FROM tools"):
                tools[step].append(name)
            titles = dict(self.db.execute("SELECT chat, title FROM titles"))
            self._loaded = (self.version, steps, tools, titles)
            return self._loaded[1:]


# ---------- the numbers ----------

def model_name(model):
    p = find_price(model)
    return p["name"] if p else model.replace("claude-", "")


def _bucket():
    return {"cost": 0.0, "steps": 0, "output": 0}


def _count(b, s):
    b["cost"] += s["cost"]
    b["steps"] += 1
    b["output"] += s["output"]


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
    earlier, earlier_days = 0.0, set()

    total = {**_bucket(), "input": 0, "read": 0, "written": 0, "helper": 0.0, "searches": 0, "fast": 0}
    parts = dict.fromkeys(("reread", "remember", "write", "new", "search"), 0.0)
    series, heat = defaultdict(lambda: defaultdict(_bucket)), defaultdict(_bucket)
    models, projects, chats, used = {}, {}, {}, defaultdict(lambda: [0, 0.0])
    calendar, unpriced = defaultdict(float), defaultdict(int)
    saved = 0.0

    for s in steps:
        day = s["day"]
        calendar[day] += s["cost"]
        if day < start or day > last:
            if first and before <= day < start:
                earlier += s["cost"]
                earlier_days.add(day)
            continue
        _count(total, s)
        for k in ("input", "read", "written", "searches", "fast"):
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
                                           "input": 0, "read": 0, "written": 0, **_bucket()})
        _count(m, s)
        for k in ("input", "read", "written"):
            m[k] += s[k]
        pr = projects.setdefault(s["project"], {"name": s["project"], "chats": set(), **_bucket()})
        _count(pr, s)
        pr["chats"].add(s["chat"])
        c = chats.setdefault(s["chat"], {"id": s["chat"], "project": s["project"], "first": s["ts"], "peak": 0,
                                         "helper": 0.0, "fam": defaultdict(float), "back": 0.0, "main": None, **_bucket()})
        _count(c, s)
        c["last"] = s["ts"]
        c["fam"][fam] += s["cost"]
        size = s["input"] + s["read"] + s["written"]
        if s["helper"]:
            c["helper"] += s["cost"]
        else:
            c["peak"] = max(c["peak"], size)
            # After an hour's break the saved copy of a chat has expired and must be saved again.
            if c["main"] and s["ts"] - c["main"] > 3600 and size > 20000 and s["written"] > size / 2:
                c["back"] += s["parts"].get("remember", 0)
            c["main"] = s["ts"]
        names = tools.get(s["id"], ())
        for n in names:
            used[n][0] += 1
            used[n][1] += s["cost"] / len(names)

    compare = None
    if first and length == 1 and earlier_days:
        compare = earlier / len(earlier_days)
    elif first and len(earlier_days) >= length * 0.7:  # a time with gaps is not a fair comparison
        compare = earlier

    top = sorted(chats.values(), key=lambda c: -c["cost"])
    came_back = sum(c["back"] for c in top)
    chat_rows = [{**{k: c[k] for k in ("id", "project", "first", "last", "peak", "helper", "cost", "steps", "output")},
                  "title": titles.get(c["id"]) or "Chat without a name",
                  "family": max(c["fam"], key=c["fam"].get)} for c in top]
    return {
        "first": start.isoformat(), "last": last.isoformat(), "today": today.isoformat(), "days": length,
        "unit": unit, "empty": not steps, "total": total, "parts": parts, "saved": saved, "compare": compare,
        "active_days": len({s["day"] for s in steps if start <= s["day"] <= last}),
        "series": [{"key": k, **{f: b for f, b in series.get(k, {}).items()}} for k in _keys(start, last, unit)],
        "heat": [{"d": d, "h": h, **b} for (d, h), b in sorted(heat.items())],
        "calendar": {d.isoformat(): round(c, 4) for d, c in calendar.items() if (today - d).days < 371},
        "models": sorted(models.values(), key=lambda m: -m["cost"]),
        "projects": sorted(({**p, "chats": len(p["chats"])} for p in projects.values()), key=lambda p: -p["cost"]),
        "tools": sorted(({"name": n, "uses": v[0], "cost": v[1]} for n, v in used.items()), key=lambda t: -t["uses"]),
        "chats": chat_rows, "unpriced": dict(unpriced),
        "tips": tips(total, parts, chat_rows, came_back, models),
    }


def tips(total, parts, chats, came_back, models):
    """Facts from this person's own numbers that can lower the total, biggest first."""
    cost, out = total["cost"], []
    if cost < 1:
        return out
    if came_back > cost * 0.02:
        out.append({"kind": "back", "value": came_back})
    big = [c for c in chats if c["peak"] > 200_000]
    if big:
        out.append({"kind": "long", "value": sum(c["cost"] for c in big), "count": len(big)})
    fable = sum(m["cost"] for m in models.values() if m["family"] == "fable")
    if fable > cost * 0.1:
        out.append({"kind": "fable", "value": fable})
    if total["helper"] > cost * 0.25:
        out.append({"kind": "helper", "value": total["helper"]})
    if parts["write"] < cost * 0.25:
        out.append({"kind": "memory", "value": parts["reread"] + parts["remember"]})
    return sorted(out, key=lambda t: -t["value"])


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
            line.append({"n": i + 1, "ts": s["ts"], "size": s["input"] + s["read"] + s["written"], "spent": spent})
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
        "parts": parts, "line": line,
        "models": [{"name": model_name(m), "family": family(m), "cost": c}
                   for m, c in sorted(models.items(), key=lambda x: -x[1])],
        "tools": [{"name": n, "uses": c} for n, c in sorted(used.items(), key=lambda x: -x[1])[:8]],
    }
