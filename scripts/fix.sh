#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  fix.sh — Run the AI fix agent on an npm project
#
#  Usage:
#    scripts/fix.sh                         Fix current directory
#    scripts/fix.sh /path/to/project        Fix a specific project
#    scripts/fix.sh /path/to/project --force   Allow semver-major upgrades
#
#  All extra flags are forwarded to the agent CLI:
#    --grade A|B|C|D     Target security grade (default: B)
#    --force             Allow breaking dependency updates
#    --no-git-safety     Skip the automatic git stash
# ─────────────────────────────────────────────────────────────────────────────
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

TARGET="${1:-.}"
shift 2>/dev/null || true   # remaining args forwarded to the agent

node "$ROOT_DIR/agent.js" fix "$TARGET" "$@"
