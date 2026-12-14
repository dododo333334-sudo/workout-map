// Proposed workout-map check: validates window.TRAINING_LOG in log.js (schema + machine-name consistency).
// log.js is frozen at 2026-12-07: new sessions go in the Google Sheet, not here.
const FROZEN_AFTER = '2026-12-07';
const fs = require('fs'), vm = require('vm'), path = require('path');
const file = path.resolve(process.argv[2] || 'log.js');
// 凍結只針對 log.js 本身：train-core.test.js 會拿同一支檢查去驗試算表
// 轉出來的 sessions（日期都在 2026-12-07 之後），那份不適用凍結。
const isLogFile = path.basename(file) === 'log.js';
const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
const log = ctx.window.TRAINING_LOG, errs = [];
const err = (loc, m) => errs.push(`${loc}: ${m}`);
if (!Array.isArray(log)) { console.error('TRAINING_LOG missing'); process.exit(1); }
const seen = new Map(), unitsBy = new Map(), names = new Set();
const norm = s => s.replace(/[\s（）()]/g, '').toLowerCase();
log.forEach((s, i) => {
  const loc = `${s.date || '#' + i}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date) || isNaN(Date.parse(s.date))) err(loc, 'date must be a real YYYY-MM-DD');
  if (isLogFile && s.date > FROZEN_AFTER) err(loc, `log.js 已凍結到 ${FROZEN_AFTER}，新紀錄請記在試算表，不要加進 log.js`);
  if (!['A', 'B', 'C', 'other'].includes(s.day)) err(loc, `day must be A|B|C|other, got ${s.day}`);
  if (s.day === 'other' && !s.label) err(loc, "day 'other' needs a label");
  if (s.status && s.status !== 'in-progress') err(loc, `status must be 'in-progress' or omitted`);
  if (s.status === 'in-progress' && i !== log.length - 1) err(loc, "only the last session may be in-progress; delete the status line once it's finished");
  if (i > 0 && log[i - 1].date > s.date) err(loc, `entries must be appended in date order (previous is ${log[i - 1].date})`);
  const key = s.date + '|' + s.day; if (seen.has(key)) err(loc, `duplicate session ${key}; merge into one entry`); seen.set(key, 1);
  if (!(s.exercises && s.exercises.length) && !(s.runs && s.runs.length)) err(loc, 'session has neither exercises nor runs');
  (s.exercises || []).forEach(e => {
    names.add(e.machine);
    if (!e.machine) err(loc, 'exercise without machine');
    (e.sets || []).forEach((set, j) => {
      if (!['lb', 'kg'].includes(set.unit) && !set.emptyBar) err(`${loc} ${e.machine}`, `set ${j}: unit must be lb|kg`);
      if (set.unit) { const u = unitsBy.get(e.machine) || new Set(); u.add(set.unit); unitsBy.set(e.machine, u); }
      const reps = Array.isArray(set.reps) ? set.reps : [set.reps];
      if (!reps.length || reps.some(r => !Number.isInteger(r) || r <= 0)) err(`${loc} ${e.machine}`, `set ${j}: reps must be positive integers`);
      if (set.weight == null && !set.emptyBar) err(`${loc} ${e.machine}`, `set ${j}: weight missing (use emptyBar:true for the bare bar)`);
    });
  });
  (s.runs || []).forEach(r => {
    if (!(r.distanceKm > 0)) err(loc, 'run.distanceKm must be > 0');
    if (!/^\d{1,2}(:\d{2}){1,2}$/.test(r.time || '')) err(loc, `run.time must be m:ss or h:mm:ss, got ${r.time}`);
    if (r.pace && !/^\d{1,2}:\d{2}$/.test(r.pace)) err(loc, `run.pace must be m:ss, got ${r.pace}`);
  });
});
unitsBy.forEach((u, m) => { if (u.size > 1) err(m, 'mixes lb and kg; split into two machine names'); });
const arr = [...names];
for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) if (norm(arr[i]) === norm(arr[j])) err(arr[i], `differs from '${arr[j]}' only by spacing/brackets/case; use one name`);
console.log(errs.join('\n') || 'ok'); process.exit(errs.length ? 1 : 0);
