#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  scan.sh — Run a one-shot security scan on an npm project
#
#  Usage:
#    scripts/scan.sh                  Scan current directory
#    scripts/scan.sh /path/to/project Scan a specific project
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

TARGET="${1:-.}"

node "$ROOT_DIR/agent.js" scan "$TARGET"
