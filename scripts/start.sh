#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  start.sh — Start the repo-fixer-agent dashboard server
#  Always runs on port 3500. If the port is occupied, the blocker is killed
#  first so the agent always claims its port.
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
PID_FILE="$ROOT_DIR/.agent.pid"
LOG_FILE="$ROOT_DIR/logs/app.log"
PORT=3500

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
CYAN='\033[0;36m'
NC='\033[0m'

mkdir -p "$ROOT_DIR/logs"

echo ""
echo -e "${CYAN}  repo-fixer-agent — Starting${NC}"
echo    "  ──────────────────────────────────────────────"

# ── If already running via PID file, bail early ──────────────────────────────
if [[ -f "$PID_FILE" ]]; then
  old_pid=$(cat "$PID_FILE")
  if kill -0 "$old_pid" 2>/dev/null; then
    echo -e "${YELLOW}  ⚠  Already running (PID $old_pid) on port $PORT.${NC}"
    echo    "     Use scripts/restart.sh to restart."
    echo ""
    exit 0
  fi
  rm -f "$PID_FILE"
fi

# ── Kill anything currently blocking port 3500 ───────────────────────────────
blocking_pid=$(lsof -ti :"$PORT" 2>/dev/null || true)
if [[ -n "$blocking_pid" ]]; then
  echo -e "${YELLOW}  ⚠  Port $PORT is in use (PID $blocking_pid) — releasing it...${NC}"
  kill -9 $blocking_pid 2>/dev/null || true
  sleep 1
fi

# ── Launch ────────────────────────────────────────────────────────────────────
echo -e "  ▶  Launching on port ${PORT}..."
echo    "     Log file: logs/app.log"
echo ""

nohup node "$ROOT_DIR/agent.js" serve --port "$PORT" >> "$LOG_FILE" 2>&1 &
NEW_PID=$!
echo "$NEW_PID" > "$PID_FILE"

# Wait briefly to confirm the process is still alive
sleep 2

if kill -0 "$NEW_PID" 2>/dev/null; then
  echo -e "${GREEN}  ✔  Server started${NC}"
  echo    "     PID:       $NEW_PID"
  echo    "     Dashboard: http://localhost:$PORT"
  echo    "     API:       http://localhost:$PORT/api/scans"
  echo    "     Logs:      scripts/logs-live.sh"
  echo    "     Stop:      scripts/stop.sh"
else
  echo -e "${RED}  ✘  Server failed to start. Last 20 log lines:${NC}"
  echo ""
  tail -20 "$LOG_FILE" 2>/dev/null || echo "  (no log output)"
  rm -f "$PID_FILE"
  exit 1
fi

echo ""
