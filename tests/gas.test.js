// 試算表後端的測試：node tests/gas.test.js
const assert = require('assert');
const { loadGas } = require('./gas-mock');

const g = loadGas();
let res = g.get({ action: 'dates', today: '2026-12-08' });
assert.strictEqual(res.result, 'success');
assert.deepStrictEqual(res.dates.map(d => d.date + ' ' + d.day), ['2026-12-08 Day B', '2026-12-14 Day A']);
assert.ok(g.sheets['菜單'] && g.sheets['紀錄'] && g.sheets['說明']);
assert.ok(!g.sheets['工作表1'], '空白的預設工作表會刪掉');

// 預設日期：今天 → 下一次 → 最近一次
assert.strictEqual(g.get({ today: '2026-12-08' }).date, '2026-12-08');
assert.strictEqual(g.get({ today: '2026-12-10' }).date, '2026-12-14');
assert.strictEqual(g.get({ today: '2026-12-20' }).date, '2026-12-14');
assert.strictEqual(g.get({ today: '2026-12-01' }).date, '2026-12-08');

res = g.get({ date: '2026-12-14' });
assert.deepStrictEqual(res.items.map(i => i.order), [1, 2, 3, 4, 5]);
const press = res.items[1];
assert.strictEqual(press.exercise, '坐姿器械胸推（掛槓片）');
assert.strictEqual(press.perSide, true);
assert.strictEqual(press.rest, 120);
assert.strictEqual(press.unit, 'lb');

// 記一組、重送同一 id 只更新、撤銷
const set = { op: 'log', id: 'x1', date: '2026-12-08', day: 'Day B', exercise: '划船（公斤機）', set: 1, weight: 35, unit: 'kg', reps: 9 };
assert.strictEqual(g.post(set).result, 'success');
assert.strictEqual(g.post({ ops: [Object.assign({}, set, { reps: 10 })] }).done[0].updated, true);
assert.strictEqual(g.sheets['紀錄'].data.length, 2);
res = g.get({ date: '2026-12-08' });
assert.strictEqual(res.logged.length, 1);
assert.strictEqual(res.logged[0].reps, 10);
g.post({ op: 'log', id: 'x2', date: '2026-12-08', day: 'Day B', exercise: '划船（公斤機）', set: 2, weight: 35, unit: 'kg', reps: 8 });
// 一筆壞的不會擋住同一批其他筆
res = g.post({ ops: [{ op: 'log', id: 'bad', date: 'nope', exercise: 'x', reps: 1 }, { op: 'delete', id: 'x2' }] });
assert.strictEqual(res.result, 'success');
assert.ok(res.done[0].error);
assert.strictEqual(res.done[1].found, true);
assert.strictEqual(g.get({ action: 'records' }).records.length, 1);

// 上次成績：下一次同動作會帶出這天的每一組
g.sheets['菜單'].data.push(['2026-12-15', 'Day B', 1, '划船（公斤機）', 3, '8', '', 'kg', '', 120, '']);
res = g.get({ date: '2026-12-15' });
assert.deepStrictEqual(res.last['划船（公斤機）'], { date: '2026-12-08', sets: [{ set: 1, weight: 35, unit: 'kg', reps: 10 }] });
assert.strictEqual(res.items[0].weight, null, '建議重量空白');

// 試算表把日期轉成 Date 也讀得懂
g.sheets['菜單'].data.push([new Date('2026-12-16T00:00:00+08:00'), 'Day A', 1, '腿推機', 3, '10', 270, 'lb', '', '', '']);
res = g.get({ date: '2026-12-16' });
assert.strictEqual(res.items.length, 1);
assert.strictEqual(res.items[0].rest, 90, '休息秒數空白用 90');

console.log('gas ok');
