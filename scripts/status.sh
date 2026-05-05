#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  status.sh — Show the current state of the repo-fixer-agent server
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
PID_FILE="$ROOT_DIR/.agent.pid"
LOG_FILE="$ROOT_DIR/logs/app.log"
PORT=3500

GREEN='\033[0;32m'
RED='\033[0;31m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

echo ""
echo -e "${CYAN}${BOLD}  repo-fixer-agent — Status${NC}"
echo    "  ─────────────────────────────────────────────────"

running=false

# ── Check via PID file ────────────────────────────────────────────────────────
if [[ -f "$PID_FILE" ]]; then
  pid=$(cat "$PID_FILE")
  if kill -0 "$pid" 2>/dev/null; then
    running=true
    uptime_str=$(ps -o etime= -p "$pid" 2>/dev/null | xargs 2>/dev/null || echo "unknown")
    mem_kb=$(ps -o rss= -p "$pid" 2>/dev/null | xargs 2>/dev/null || echo "?")
    mem_mb=$(( ${mem_kb:-0} / 1024 ))

    echo -e "  Status:    ${GREEN}● Running${NC}"
    echo    "  PID:       $pid"
    echo    "  Port:      $PORT"
    echo    "  Uptime:    $uptime_str"
    echo    "  Memory:    ~${mem_mb} MB"
    echo    "  Dashboard: http://localhost:$PORT"
    echo    "  API:       http://localhost:$PORT/api/scans"
  else
    rm -f "$PID_FILE"
  fi
fi

# ── Fallback: check port directly ────────────────────────────────────────────
if [[ "$running" == false ]]; then
  port_pid=$(lsof -ti :"$PORT" 2>/dev/null || true)
  if [[ -n "$port_pid" ]]; then
    echo -e "  Status:    ${YELLOW}● Running (no PID file — found PID $port_pid on port $PORT)${NC}"
    echo    "  Dashboard: http://localhost:$PORT"
  else
    echo -e "  Status:    ${RED}● Stopped${NC}"
    echo    "  Start:     scripts/start.sh"
  fi
fi

echo    "  ─────────────────────────────────────────────────"

# ── Log file info ─────────────────────────────────────────────────────────────
if [[ -f "$LOG_FILE" ]]; then
  size=$(du -sh "$LOG_FILE" 2>/dev/null | cut -f1)
  lines=$(wc -l < "$LOG_FILE" 2>/dev/null || echo "?")
  echo    "  Log file:  logs/app.log  ($size, $lines lines)"
else
  echo    "  Log file:  (none yet)"
fi

# ── Reports ───────────────────────────────────────────────────────────────────
report_count=$(find "$ROOT_DIR/reports" -maxdepth 1 -name "*.json" ! -name "latest.json" 2>/dev/null | wc -l | xargs)
echo    "  Reports:   $report_count scan(s) stored"

# ── Memory ────────────────────────────────────────────────────────────────────
mem_entries=0
for f in strategies packages failures; do
  fp="$ROOT_DIR/memory/${f}.json"
  if [[ -f "$fp" ]]; then
    count=$(python3 -c "import json,sys; d=json.load(open('$fp')); print(len(d) if isinstance(d,list) else sum(len(v) for v in d.values()))" 2>/dev/null || echo "?")
    echo    "  Memory:    ${f}.json — $count entries"
  fi
done

echo ""
