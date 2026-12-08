// 今日訓練純邏輯的測試：node tests/train-core.test.js
const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const T = require('../train-core.js');

// 倒數用結束時間計算：中間不管過了幾次 tick，剩餘時間只看現在幾點。
assert.strictEqual(T.remainingMs(10000, 4000), 6000);
assert.strictEqual(T.remainingMs(10000, 12000), 0);
assert.strictEqual(T.clockText(90000), '1:30');
assert.strictEqual(T.clockText(59001), '1:00');
assert.strictEqual(T.clockText(5000), '0:05');
// ±15 秒
assert.strictEqual(T.shiftEnd(10000, 15, 4000), 25000);
assert.strictEqual(T.shiftEnd(10000, -15, 4000), 4000);
assert.strictEqual(T.shiftEnd(3000, 15, 4000), 19000, '已經結束再加 15 秒，從現在算');

assert.strictEqual(T.firstNumber('8–10'), 8);
assert.strictEqual(T.firstNumber('12'), 12);
assert.strictEqual(T.firstNumber(''), null);

// 佇列：同一 id 只留最後一次；送出途中被改過的不刪
let q = [];
q = T.queueAdd(q, { id: 'a', op: 'log', v: 1 });
q = T.queueAdd(q, { id: 'b', op: 'log', v: 2 });
q = T.queueAdd(q, { id: 'a', op: 'delete', v: 3 });
assert.deepStrictEqual(q.map(x => x.id + x.op), ['blog', 'adelete']);
const sent = q.slice();
q = T.queueAdd(q, { id: 'b', op: 'log', v: 4 });
assert.deepStrictEqual(T.queueDrop(q, sent).map(x => x.id + x.v), ['b4']);

// 上次成績：從 log.js 找，熱身組不算
const log = [
  { date: '2026-12-02', day: 'A', exercises: [{ machine: '腿推機', sets: [{ weight: 270, unit: 'lb', reps: [9, 8, 7] }] }] },
  { date: '2026-12-07', day: 'A', exercises: [{ machine: '腿推機', sets: [{ weight: 200, unit: 'lb', warmup: true, reps: 10 }, { weight: 270, unit: 'lb', reps: [10, 10, 8] }] }] },
  { date: '2026-12-14', day: 'A', exercises: [{ machine: '腿推機', sets: [{ weight: 280, unit: 'lb', reps: [8] }] }] }
];
const last = T.lastFromLog(log, '腿推機', '2026-12-14');
assert.strictEqual(last.date, '2026-12-07');
assert.deepStrictEqual(last.sets.map(s => s.reps), [10, 10, 8]);
assert.strictEqual(T.lastFromLog(log, '沒有這台', '2026-12-14'), null);
assert.strictEqual(T.formatLast(last), '270 lb × 10、10、8');
assert.strictEqual(T.formatLast({ date: 'x', sets: [{ weight: 10, unit: 'lb', reps: 12 }, { weight: 12.5, unit: 'lb', reps: 7 }] }), '10 lb × 12，12.5 lb × 7');
assert.strictEqual(T.formatLast({ date: 'x', sets: [{ weight: 45, unit: 'lb', perSide: true, reps: 10 }] }), '45 lb 每邊 × 10');

// 紀錄裡的上次
const recs = [
  { date: '2026-12-02', exercise: '腿推機', set: 1, weight: 260, unit: 'lb', reps: 10 },
  { date: '2026-12-07', exercise: '腿推機', set: 2, weight: 270, unit: 'lb', reps: 8 },
  { date: '2026-12-07', exercise: '腿推機', set: 1, weight: 270, unit: 'lb', reps: 10 },
  { date: '2026-12-14', exercise: '腿推機', set: 1, weight: 280, unit: 'lb', reps: 8 }
];
const lr = T.lastFromRecords(recs, '腿推機', '2026-12-14');
assert.strictEqual(lr.date, '2026-12-07');
assert.deepStrictEqual(lr.sets.map(x => x.reps), [10, 8]);

// 卡片：改名後不用原本那台的建議重量；自己加的動作；當天記了但不在菜單的動作也會出現
const items = [
  { exercise: '滑輪下拉（橫握把）', sets: 3, reps: '10', rest: 120, weight: 36, unit: 'lb', perSide: false, day: 'Day A' },
  { exercise: '腿推機', sets: 3, reps: '8-10', rest: 120, weight: 270, unit: 'lb', perSide: null, day: 'Day A' }
];
const cards = T.buildCards(items, { rename: { m0: '寬握 Cable 下拉' }, unit: { m1: 'kg' }, added: [{ key: 'x1', name: '器械捲腹' }] },
  [{ exercise: '腿推機', set: 1 }, { exercise: '划船（公斤機）', set: 2, unit: 'kg', perSide: false, day: 'Day A' }]);
assert.deepStrictEqual(cards.map(c => c.name), ['寬握 Cable 下拉', '腿推機', '器械捲腹', '划船（公斤機）']);
assert.strictEqual(cards[0].planned, '滑輪下拉（橫握把）');
assert.strictEqual(cards[0].weight, null);
assert.deepStrictEqual(T.loadSetup(cards[0], { sets: [{ unit: 'lb', perSide: false }] }), { unit: 'lb', perSide: false });
assert.deepStrictEqual(T.loadSetup(cards[1], null), { unit: 'kg', perSide: false }, '手動切的單位優先');
assert.deepStrictEqual(T.loadSetup({ unit: '', perSide: null }, { sets: [{ unit: 'lb', perSide: true }] }), { unit: 'lb', perSide: true }, '菜單空白用上次');
assert.deepStrictEqual(T.loadSetup({ unit: 'lb', perSide: true }, null), { unit: 'lb', perSide: true });

// 預填：菜單建議重量優先，沒有就用上次同一組
assert.deepStrictEqual(T.prefill({ weight: 280, reps: '8–10' }, last, 1), { weight: 280, reps: 8 });
assert.deepStrictEqual(T.prefill({ weight: null, reps: '' }, last, 3), { weight: 270, reps: 8 });
assert.deepStrictEqual(T.prefill({ weight: null, reps: '' }, last, 5), { weight: 270, reps: 8 }, '超過上次組數用最後一組');
assert.deepStrictEqual(T.prefill({ weight: null, reps: '12' }, null, 1), { weight: '', reps: 12 });

// 試算表紀錄 → 訓練紀錄格式，並通過 log.js 同一套檢查
const sessions = T.recordsToSessions([
  { date: '2026-12-08', day: 'Day B', exercise: '划船（公斤機）', set: 2, weight: 35, unit: 'kg', reps: 8 },
  { date: '2026-12-08', day: 'Day B', exercise: '划船（公斤機）', set: 1, weight: 35, unit: 'kg', reps: 9 },
  { date: '2026-12-08', day: 'Day B', exercise: '划船（公斤機）', set: 3, weight: 30, unit: 'kg', reps: 10 },
  { date: '2026-12-10', day: '全身', exercise: '腿推機', set: 1, weight: 270, unit: 'lb', reps: 10 },
  { date: '2026-12-07', day: 'Day A', exercise: '腿推機', set: 1, weight: 270, unit: 'lb', reps: 10, id: 'legacy-2026-12-07-A-1' }
]);
assert.deepStrictEqual(JSON.parse(JSON.stringify(sessions)), [
  { date: '2026-12-08', day: 'B', exercises: [{ machine: '划船（公斤機）', sets: [{ weight: 35, unit: 'kg', reps: [9, 8] }, { weight: 30, unit: 'kg', reps: [10] }] }] },
  { date: '2026-12-10', day: 'other', label: '全身', exercises: [{ machine: '腿推機', sets: [{ weight: 270, unit: 'lb', reps: [10] }] }] }
]);
const tmp = path.join(require('os').tmpdir(), 'wm-sheet-log.js');
fs.writeFileSync(tmp, 'window.TRAINING_LOG = ' + JSON.stringify(sessions) + ';');
require('child_process').execFileSync('node', [path.join(__dirname, '..', 'scripts/checks/wm_lint.js'), tmp]);
vm.runInNewContext(fs.readFileSync(tmp, 'utf8'), { window: {} });

console.log('train-core ok');
