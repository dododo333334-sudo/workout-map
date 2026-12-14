#!/usr/bin/env bash
# Run the same checks locally and in CI. Paths are relative to the repo root.
set -u
cd "$(dirname "$0")/.."

status=0
node scripts/checks/wm_lint.js || status=$?
node scripts/checks/actions.js || status=$?
python3 scripts/checks/dead_code.py . || status=$?
# Deleted features stay deleted: these names must not come back in JS/Markdown.
if grep -rn --exclude-dir=.git --include='*.js' --include='*.md' -e 'log-ui' -e '訓練紀錄分頁' .; then
  echo 'dead phrase found (log-ui / 訓練紀錄分頁): remove it' >&2
  status=1
fi
node tests/train-core.test.js || status=$?
node tests/gas.test.js || status=$?
for f in *.js; do node --check "$f" || status=$?; done
exit "$status"
