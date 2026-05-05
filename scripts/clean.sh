#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  clean.sh — Remove scan reports and build cache (safe clean)
#  Keeps latest.json and does NOT touch memory or logs.
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

echo ""
echo -e "${CYAN}  Clean — reports & cache${NC}"
echo    "  ─────────────────────────────────────────────────"

# ── Scan reports (keep latest.json) ──────────────────────────────────────────
removed=0
while IFS= read -r -d '' f; do
  [[ "$(basename "$f")" == "latest.json" ]] && continue
  rm -f "$f"
  (( removed++ )) || true
done < <(find "$ROOT_DIR/reports" -maxdepth 1 -name "*.json" -print0 2>/dev/null)

echo -e "${GREEN}  ✔  Removed $removed report(s) from reports/${NC}"

# ── Node modules cache ────────────────────────────────────────────────────────
if [[ -d "$ROOT_DIR/node_modules/.cache" ]]; then
  rm -rf "$ROOT_DIR/node_modules/.cache"
  echo -e "${GREEN}  ✔  Cleared node_modules/.cache${NC}"
fi

echo ""
echo    "  To also clear memory:  scripts/clean-memory.sh"
echo    "  Full reset:            scripts/clean-all.sh"
echo ""
