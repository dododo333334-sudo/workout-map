// 前端用的 GET action，後端都要有明確分支：train.js 送什麼，Code.gs 就要認什麼。
// 用法：node scripts/checks/actions.js（由 scripts/check.sh 呼叫）
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', '..');
const train = fs.readFileSync(path.join(root, 'train.js'), 'utf8');
const code = fs.readFileSync(path.join(root, 'apps-script', 'Code.gs'), 'utf8');
const used = new Set();
for (const m of train.matchAll(/action:\s*'([^']+)'/g)) used.add(m[1]);
const handled = new Set();
for (const m of code.matchAll(/p\.action === '([^']+)'/g)) handled.add(m[1]);
const missing = [...used].filter(a => !handled.has(a));
if (missing.length) {
  console.error('train.js 用的 action，Code.gs 沒有明確分支：' + missing.join(', '));
  process.exit(1);
}
console.log('actions ok (' + [...used].join(', ') + ')');
