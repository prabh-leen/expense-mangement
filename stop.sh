#!/usr/bin/env bash
# Stop the locally running Paisa server.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_FILE="$ROOT/backend/data/server.pid"

if [ ! -f "$PID_FILE" ]; then
  echo "Paisa does not appear to be running (no PID file)."
  exit 0
fi

PID="$(cat "$PID_FILE")"
if kill -0 "$PID" 2>/dev/null; then
  kill "$PID"
  for _ in $(seq 1 20); do
    kill -0 "$PID" 2>/dev/null || break
    sleep 0.25
  done
  echo "Paisa stopped."
else
  echo "Paisa was not running; removed the stale PID file."
fi
rm -f "$PID_FILE"
