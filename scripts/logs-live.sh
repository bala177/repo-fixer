#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  logs-live.sh — Stream application logs in real time (tail -f)
#
#  Usage:
#    scripts/logs-live.sh             Follow all output
#    scripts/logs-live.sh --errors    Follow only ERROR lines
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
LOG_FILE="$ROOT_DIR/logs/app.log"
PID_FILE="$ROOT_DIR/.agent.pid"

CYAN='\033[0;36m'
YELLOW='\033[1;33m'
NC='\033[0m'

# Auto-start if not running
if [[ ! -f "$LOG_FILE" ]]; then
  if [[ -f "$PID_FILE" ]] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
    : # running but no log yet — wait below
  else
    echo -e "${YELLOW}  Server is not running. Starting it now...${NC}"
    bash "$SCRIPT_DIR/start.sh"
  fi
fi

# Wait for the log file to appear (up to 5 s)
for i in $(seq 1 5); do
  [[ -f "$LOG_FILE" ]] && break
  sleep 1
done

if [[ ! -f "$LOG_FILE" ]]; then
  echo -e "${YELLOW}  Log file still not found. Check if the server started correctly.${NC}"
  exit 1
fi

echo ""
echo -e "${CYAN}  Live log stream — Ctrl+C to stop${NC}"
echo    "  ─────────────────────────────────────────────────"
echo ""

if [[ "${1:-}" == "--errors" ]] || [[ "${1:-}" == "-e" ]]; then
  tail -f "$LOG_FILE" | grep --line-buffered -i "error\|✘\|exception\|fatal\|uncaught"
else
  tail -f "$LOG_FILE"
fi
