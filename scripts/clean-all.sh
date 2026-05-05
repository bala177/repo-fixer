#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  clean-all.sh — Full reset: reports + memory + logs + build cache
#
#  Does NOT touch node_modules or package-lock.json.
#  For a full dependency reset use:  npm run clean:all && npm install
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

RED='\033[0;31m'
GREEN='\033[0;32m'
CYAN='\033[0;36m'
NC='\033[0m'

echo ""
echo -e "${RED}  Full clean — reports, memory, logs, cache${NC}"
echo    "  ─────────────────────────────────────────────────"
echo ""

bash "$SCRIPT_DIR/clean.sh"
bash "$SCRIPT_DIR/clean-memory.sh"
bash "$SCRIPT_DIR/clean-logs.sh"

echo ""
echo -e "${GREEN}  ✔  Full clean complete.${NC}"
echo ""
