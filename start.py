#!/usr/bin/env python3
"""Claude Usage Dashboard. Start it with:  python start.py"""
import argparse
import sys
import urllib.request
import webbrowser
from pathlib import Path

if sys.version_info < (3, 9):
    sys.exit("This needs Python 3.9 or newer. Get it free at https://www.python.org/downloads/")

from app import demo, engine, server


def main():
    ask = argparse.ArgumentParser(description="See what Claude Code does for you, in plain words.")
    ask.add_argument("--demo", action="store_true", help="show made-up chats instead of yours")
    ask.add_argument("--port", type=int, default=8642, help="address number of the page (default 8642)")
    ask.add_argument("--no-browser", action="store_true", help="do not open the browser")
    ask.add_argument("--folder", action="append", help="read chats from this folder instead of the usual one")
    args = ask.parse_args()

    port = args.port + (1 if args.demo and args.port == 8642 else 0)
    url = f"http://127.0.0.1:{port}"
    folders = args.folder or engine.record_folders()
    try:
        # Taking the port first makes sure a second start never touches the same cache.
        srv = server.Server(port, None, folders, args.demo)
    except OSError:
        try:
            ours = b"Claude Usage Dashboard" in urllib.request.urlopen(url, timeout=5).read()
        except OSError:
            ours = False
        if not ours:
            sys.exit(f"Another program is using {url}. Try:  python start.py --port {port + 10}")
        print(f"Already running: {url}")
        if not args.no_browser:
            webbrowser.open(url)
        return

    if args.demo:
        srv.store = engine.Store()
        demo.fill(srv.store)
        srv.scan()
    else:
        name = "custom.db" if args.folder else "usage.db"
        srv.store = engine.Store(Path.home() / ".claude-usage-dashboard" / name)
        srv.scan()
    print(f"\n  Claude Usage Dashboard is ready:  {url}\n\n  Keep this window open. Press Ctrl+C to stop.\n")
    if not args.no_browser:
        webbrowser.open(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("  Stopped.")


if __name__ == "__main__":
    main()
