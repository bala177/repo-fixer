#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  stop.sh — Stop the repo-fixer-agent dashboard server
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
PID_FILE="$ROOT_DIR/.agent.pid"
PORT=3500

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

echo ""
stopped=false

# ── Stop via PID file ─────────────────────────────────────────────────────────
if [[ -f "$PID_FILE" ]]; then
  pid=$(cat "$PID_FILE")
  if kill -0 "$pid" 2>/dev/null; then
    echo -e "${YELLOW}  Stopping agent (PID $pid)...${NC}"
    kill "$pid" 2>/dev/null || true
    # Give it a moment for graceful shutdown
    for i in 1 2 3; do
      sleep 1
      kill -0 "$pid" 2>/dev/null || break
    done
    # Force-kill if still alive
    if kill -0 "$pid" 2>/dev/null; then
      kill -9 "$pid" 2>/dev/null || true
    fi
    echo -e "${GREEN}  ✔  Stopped (PID $pid).${NC}"
    stopped=true
  fi
  rm -f "$PID_FILE"
fi

# ── Also clear anything still bound to port 3500 ─────────────────────────────
port_pid=$(lsof -ti :"$PORT" 2>/dev/null || true)
if [[ -n "$port_pid" ]]; then
  kill -9 $port_pid 2>/dev/null || true
  echo -e "${GREEN}  ✔  Released port $PORT (PID $port_pid).${NC}"
  stopped=true
fi

if [[ "$stopped" == false ]]; then
  echo -e "${YELLOW}  No running agent found.${NC}"
fi

echo ""
