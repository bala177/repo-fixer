#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  restart.sh — Restart the repo-fixer-agent dashboard server
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

CYAN='\033[0;36m'
NC='\033[0m'

echo ""
echo -e "${CYAN}  repo-fixer-agent — Restarting...${NC}"
echo ""

bash "$SCRIPT_DIR/stop.sh"
sleep 1
bash "$SCRIPT_DIR/start.sh"
