#!/usr/bin/env bash
# Build the React app and start the Paisa backend + frontend on one local port.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

# Prefer system tools; fall back to the local toolchain used in this workspace.
export PATH="$ROOT/.tools/node/bin:$HOME/.local/bin:$PATH"
PORT="${PORT:-8000}"

if ! command -v uv >/dev/null 2>&1; then
  echo "uv is required (https://docs.astral.sh/uv/). Install it, then run ./start.sh again." >&2
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js 22+ and npm are required. Install Node, then run ./start.sh again." >&2
  exit 1
fi

if [ ! -d backend/.venv ]; then
  echo "→ Installing Python dependencies…"
  (cd backend && uv sync)
fi
if [ ! -d frontend/node_modules ]; then
  echo "→ Installing frontend dependencies…"
  (cd frontend && npm install --no-audit --no-fund)
fi

echo "→ Building the React app…"
(cd frontend && VITE_LOCAL_API=false npm run build >/dev/null)

mkdir -p backend/data
if [ -f backend/data/server.pid ] && kill -0 "$(cat backend/data/server.pid)" 2>/dev/null; then
  kill "$(cat backend/data/server.pid)" 2>/dev/null || true
  for _ in $(seq 1 20); do
    kill -0 "$(cat backend/data/server.pid)" 2>/dev/null || break
    sleep 0.25
  done
fi

echo "→ Starting Paisa on port $PORT…"
(
  cd backend
  if command -v setsid >/dev/null 2>&1; then
    setsid uv run uvicorn app.main:app --host 0.0.0.0 --port "$PORT" > data/server.log 2>&1 < /dev/null &
  else
    nohup uv run uvicorn app.main:app --host 0.0.0.0 --port "$PORT" > data/server.log 2>&1 < /dev/null &
  fi
  echo $! > data/server.pid
)

for _ in $(seq 1 40); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    echo
    echo "  Paisa is running at http://localhost:$PORT"
    echo "  Demo login: demo@paisa.app / demo1234"
    echo "  API docs:   http://localhost:$PORT/docs"
    echo
    exit 0
  fi
  sleep 0.5
done

echo "The server did not become healthy in time. Check backend/data/server.log" >&2
exit 1
