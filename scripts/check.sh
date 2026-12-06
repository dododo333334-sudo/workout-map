#!/usr/bin/env bash
# Run the same checks locally and in CI. Paths are relative to the repo root.
set -u
cd "$(dirname "$0")/.."

status=0
node scripts/checks/wm_lint.js || status=$?
python3 scripts/checks/dead_code.py . || status=$?
exit "$status"
