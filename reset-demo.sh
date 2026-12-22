#!/usr/bin/env bash
# Wipe all local Paisa data and start again with a fresh demo workspace.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

if [ "${1:-}" != "--yes" ]; then
  read -r -p "This deletes all local accounts, statements, transactions and splits. Continue? [y/N] " answer
  case "$answer" in
    y|Y|yes|YES) ;;
    *) echo "Cancelled."; exit 0 ;;
  esac
fi

"$ROOT/stop.sh" >/dev/null 2>&1 || true
rm -f backend/data/paisa.db backend/data/paisa.db-* backend/data/server.log
rm -rf backend/data/uploads
"$ROOT/start.sh"
