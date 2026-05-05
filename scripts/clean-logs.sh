#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  clean-logs.sh — Clear the application log file
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
LOG_FILE="$ROOT_DIR/logs/app.log"

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

if [[ -f "$LOG_FILE" ]]; then
  size=$(du -sh "$LOG_FILE" 2>/dev/null | cut -f1)
  > "$LOG_FILE"
  echo -e "${GREEN}  ✔  Log file cleared${NC}  (was $size)"
else
  echo -e "${YELLOW}  No log file found at logs/app.log${NC}"
fi
