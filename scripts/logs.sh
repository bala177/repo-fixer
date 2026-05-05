#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  logs.sh — Show stored application logs
#
#  Usage:
#    scripts/logs.sh            Show last 100 lines
#    scripts/logs.sh 200        Show last 200 lines
#    scripts/logs.sh --errors   Show only ERROR lines
#    scripts/logs.sh --warn     Show only WARN / WARNING lines
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
LOG_FILE="$ROOT_DIR/logs/app.log"

CYAN='\033[0;36m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

if [[ ! -f "$LOG_FILE" ]]; then
  echo -e "${YELLOW}  No log file found at logs/app.log${NC}"
  echo    "  Start the server first:  scripts/start.sh"
  exit 1
fi

MODE=""
LINES=100

for arg in "$@"; do
  case "$arg" in
    --errors|-e) MODE="errors" ;;
    --warn|-w)   MODE="warn"   ;;
    --all|-a)    LINES=99999   ;;
    ''|*[0-9]*)  [[ "$arg" =~ ^[0-9]+$ ]] && LINES="$arg" ;;
  esac
done

echo ""
echo -e "${CYAN}  logs/app.log${NC}"
echo    "  ─────────────────────────────────────────────────"

case "$MODE" in
  errors)
    echo    "  Filter: ERROR lines only"
    echo    "  ─────────────────────────────────────────────────"
    echo ""
    grep -i "error\|✘\|exception\|fatal\|uncaught" "$LOG_FILE" | tail -n "$LINES" \
      | sed $'s/.*error.*/\033[0;31m&\033[0m/I' || echo "  (no error lines found)"
    ;;
  warn)
    echo    "  Filter: WARN lines only"
    echo    "  ─────────────────────────────────────────────────"
    echo ""
    grep -i "warn\|⚠\|deprecat" "$LOG_FILE" | tail -n "$LINES" \
      | sed $'s/.*/\033[1;33m&\033[0m/' || echo "  (no warning lines found)"
    ;;
  *)
    echo    "  Last $LINES lines"
    echo    "  ─────────────────────────────────────────────────"
    echo ""
    tail -n "$LINES" "$LOG_FILE"
    ;;
esac

echo ""
echo    "  ─────────────────────────────────────────────────"
echo    "  Live stream:  scripts/logs-live.sh"
echo    "  Clear log:    scripts/clean-logs.sh"
echo ""
