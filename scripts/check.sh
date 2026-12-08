#!/usr/bin/env bash
# Run the same checks locally and in CI. Paths are relative to the repo root.
set -u
cd "$(dirname "$0")/.."

status=0
node scripts/checks/wm_lint.js || status=$?
python3 scripts/checks/dead_code.py . || status=$?
node tests/train-core.test.js || status=$?
node tests/gas.test.js || status=$?
for f in *.js; do node --check "$f" || status=$?; done
exit "$status"
