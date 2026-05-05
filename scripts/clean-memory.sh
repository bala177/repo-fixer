#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  clean-memory.sh — Clear the agent's persistent memory (the "database")
#
#  Deletes: memory/strategies.json  (what fix strategies worked/failed)
#           memory/packages.json    (known package fix patterns)
#           memory/failures.json    (what was tried and failed)
#
#  The agent will start fresh on the next run and learn from scratch.
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
MEMORY_DIR="$ROOT_DIR/memory"

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

echo ""
echo -e "${CYAN}  Clean — agent memory${NC}"
echo    "  ─────────────────────────────────────────────────"

found=false
for f in strategies packages failures; do
  fp="$MEMORY_DIR/${f}.json"
  if [[ -f "$fp" ]]; then
    size=$(du -sh "$fp" 2>/dev/null | cut -f1)
    rm -f "$fp"
    echo -e "${GREEN}  ✔  Deleted memory/${f}.json${NC}  (was $size)"
    found=true
  fi
done

if [[ "$found" == false ]]; then
  echo -e "${YELLOW}  Memory directory is already empty.${NC}"
fi

echo ""
echo    "  The agent will rebuild memory on future runs."
echo ""
