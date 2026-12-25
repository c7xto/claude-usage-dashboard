"""The small web server behind the page. It only answers this computer."""
import json
import threading
import time
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from . import engine, glass, rates, week

WEB = Path(__file__).parent / "web"
FILES = {"/": ("index.html", "text/html"), "/style.css": ("style.css", "text/css"),
         "/app.js": ("app.js", "text/javascript"), "/icon.svg": ("icon.svg", "image/svg+xml"),
         **{f"/figtree-{w}.woff2": (f"figtree-{w}.woff2", "font/woff2") for w in (400, 500, 600, 700)}}
LOCAL = ("127.0.0.1", "localhost")


class Server(ThreadingHTTPServer):
    allow_reuse_address = False  # on Windows, True would let two programs share the port
    daemon_threads = True
    request_queue_size = 64  # a browser opens many connections at once; the normal 5 drops some

    def __init__(self, port, store, folders, demo=False):
        super().__init__(("127.0.0.1", port), Handler)
        self.store, self.folders, self.demo = store, folders, demo
        self.rates = rates.Rates(Path.home() / ".claude-usage-dashboard" / "rates.json")
        self.glass = glass.Glass(None if demo else Path.home() / ".claude-usage-dashboard" / "glass.json")
        if demo:
            self.glass.add(88, time.time() + 1.8 * 86400)

    def scan(self):
        job, args = (self.pretend, ()) if self.demo else (self.store.scan, (self.folders,))
        threading.Thread(target=job, args=args, daemon=True).start()

    def pretend(self, seconds=9, total=4_200_000_000):
        """The demo has nothing to read, so it plays the reading scene for a few seconds."""
        p = self.store.progress
        if p["scanning"]:
            return
        p.update(scanning=True, done=0, total=total)
        for i in range(60):
            time.sleep(seconds / 60)
            p["done"] = total * (i + 1) // 60
        p.update(scanning=False, at=time.time())


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, body, kind="application/json", status=200):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        """Refuse other websites that try to read this page through the visitor's browser."""
        port = self.server.server_address[1]
        hosts = {f"{h}:{port}" for h in LOCAL}
        origin = self.headers.get("Origin")
        if self.headers.get("Host") in hosts and (not origin or origin in {f"http://{h}" for h in hosts}):
            return True
        self.send({"error": "This page only answers this computer."}, status=403)
        return False

    def do_GET(self):
        if not self.allowed():
            return
        url = urlparse(self.path)
        query = {k: v[0] for k, v in parse_qs(url.query).items()}
        store = self.server.store
        if url.path in FILES:
            name, kind = FILES[url.path]
            self.send((WEB / name).read_bytes(), kind)
        elif url.path == "/api/status":
            self.send({**store.progress, "version": store.version, "demo": self.server.demo,
                       "folders": len(self.server.folders), **store.counts()})
        elif url.path == "/api/prices":
            self.send(engine.PRICES)
        elif url.path == "/api/rates":
            self.send(self.server.rates.now)
        elif url.path == "/api/glass":
            self.send(self.server.glass.left(store.load()[0]))
        elif url.path == "/api/week":
            self.send(week.week(store, self.server.glass))
        elif url.path == "/api/summary":
            try:
                first, last = (date.fromisoformat(query[k]) if query.get(k) else None for k in ("first", "last"))
            except ValueError:
                return self.send({"error": "Dates look like 2026-12-31."}, status=400)
            if first and last and first > last:
                return self.send({"error": "The first day is after the last day."}, status=400)
            self.send(engine.summary(store, first, last))
        elif url.path == "/api/chat":
            found = engine.chat_detail(store, query.get("id", ""))
            self.send(found or {"error": "This chat is not in the records."}, status=200 if found else 404)
        else:
            self.send({"error": "Not found."}, status=404)

    def do_POST(self):
        if not self.allowed():
            return
        if self.path == "/api/rates":
            return self.send(self.server.rates.update())
        if self.path == "/api/glass":
            try:
                size = min(int(self.headers.get("Content-Length") or 0), 1000)
                said = json.loads(self.rfile.read(size))
                self.server.glass.add(said["used"], said["resets"])
            except (ValueError, TypeError, KeyError):
                return self.send({"error": "Type a number from 0 to 100, and a reset time in the next 7 days."}, status=400)
            return self.send(self.server.glass.left(self.server.store.load()[0]))
        if self.path != "/api/scan":
            return self.send({"error": "Not found."}, status=404)
        self.server.scan()
        self.send({"ok": True})
