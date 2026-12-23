#!/bin/sh
# Mac: double-click this file. Linux: run ./start-mac.command or python3 start.py
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  echo "Python is missing. Get it free at https://www.python.org/downloads/"
  exit 1
fi
exec python3 start.py "$@"
