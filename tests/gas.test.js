// 試算表後端的測試：node tests/gas.test.js
const assert = require('assert');
const { loadGas } = require('./gas-mock');
const T = require('../train-core.js');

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
assert.strictEqual(press.rest, 165);
assert.strictEqual(press.unit, 'lb');

// 記一組、重送同一 id 只更新、撤銷
const set = { op: 'log', id: 'x1', date: '2026-12-08', day: 'Day B', exercise: '划船（公斤機）', set: 1, weight: 35, unit: 'kg', reps: 9 };
assert.strictEqual(g.post(set).result, 'success');
assert.strictEqual(g.post({ ops: [Object.assign({}, set, { reps: 10 })] }).done[0].updated, true);
assert.strictEqual(g.sheets['紀錄'].data.length, 2);
assert.deepStrictEqual(g.sheets['紀錄'].data[0], ['日期', '課表', '動作', '第幾組', '重量', '單位', '每邊', '次數', '時間戳', '備註', 'ID', '實際順序']);
assert.deepStrictEqual(g.sheets['紀錄'].data[1].slice(0, 8), ['2026-12-08', 'Day B', '划船（公斤機）', 1, 35, 'kg', '否', 10]);
assert.strictEqual(g.sheets['紀錄'].data[1][11], '', '舊客戶端沒送 order 就留白');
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
assert.deepStrictEqual(res.last['划船（公斤機）'], { date: '2026-12-08', sets: [{ set: 1, weight: 35, unit: 'kg', perSide: false, reps: 10 }] });
assert.strictEqual(res.items[0].weight, null, '建議重量空白');

// 後端 lastResults_ 和前端 lastFromRecords：同一批紀錄，輸出要一樣
const recs = g.get({ action: 'records' }).records;
const frontLast = T.lastFromRecords(recs, '划船（公斤機）', '2026-12-15');
assert.deepStrictEqual(res.last['划船（公斤機）'], {
  date: frontLast.date,
  sets: frontLast.sets.map(r => ({ set: r.set, weight: r.weight, unit: r.unit, perSide: r.perSide, reps: r.reps }))
});
assert.deepStrictEqual(T.lastFromRecords(recs, '沒有這台', '2026-12-15'), null);

// 每邊、單位照原樣存
g.post({ op: 'log', id: 'p1', date: '2026-12-14', day: 'Day A', exercise: '坐姿器械胸推（掛槓片）', set: 1, weight: 45, unit: 'lb', perSide: true, reps: 10 });
const p1 = g.get({ action: 'records' }).records.filter(r => r.id === 'p1')[0];
assert.deepStrictEqual([p1.weight, p1.unit, p1.perSide], [45, 'lb', true]);
assert.strictEqual(g.get({ date: '2026-12-14' }).items[3].unit, 'lb');
// 目標次數 10-12 是文字；被試算表轉成日期也還原
g.sheets['菜單'].data.push(['2026-12-17', 'Day B', 1, '髖外展機', 2, new Date(2026, 9, 12), '', '', '', '', '']);
assert.strictEqual(g.get({ date: '2026-12-17' }).items[0].reps, '10-12');
assert.strictEqual(g.get({ date: '2026-12-17' }).items[0].unit, '', '單位空白交給網頁用上次的');
assert.strictEqual(g.get({ date: '2026-12-17' }).items[0].perSide, null);

// 試算表把日期轉成 Date 也讀得懂
g.sheets['菜單'].data.push([new Date('2026-12-16T00:00:00+08:00'), 'Day A', 1, '腿推機', 3, '10', 270, 'lb', '', '', '']);
res = g.get({ date: '2026-12-16' });
assert.strictEqual(res.items.length, 1);
assert.strictEqual(res.items[0].rest, T.DEFAULTS.rest, '休息秒數空白用預設值（跟 train-core.js 的 DEFAULTS.rest 一致）');

// 欄位依標題對應：Luna 加欄、換順序都不影響；空白或沒有的選填欄位略過
const g2 = loadGas();
g2.get({});
const menu = g2.sheets['菜單'];
menu.data = [
  ['動作', 'RPE', '日期', '組數', '節奏', '休息秒數', '熱身組', ''],
  ['腿推機', '8', '2026-12-20', 3, '', 120, '1', 'x'],
  ['側平舉', '', '2026-12-20', '', '', '', '', '']
];
res = g2.get({ date: '2026-12-20' });
assert.strictEqual(res.result, 'success', res.error);
assert.deepStrictEqual(res.items.map(i => i.exercise + i.sets + '/' + i.rest + '/' + i.unit), ['腿推機3/120/', '側平舉3/90/']);
assert.strictEqual(res.items[1].sets, T.DEFAULTS.sets, '組數空白用預設值');
assert.strictEqual(res.items[1].rest, T.DEFAULTS.rest, '休息秒數空白用預設值');
assert.deepStrictEqual(res.items[0].extra, [{ name: 'RPE', value: '8' }, { name: '熱身組', value: '1' }]);
assert.deepStrictEqual(res.items[1].extra, []);
assert.strictEqual(res.items[1].weight, null);
menu.data[0][0] = '項目';
assert.strictEqual(g2.get({ date: '2026-12-20' }).result, 'error', '缺「動作」欄要回清楚的錯誤');

// 紀錄超過工作表列數時自動加列
const g3 = loadGas();
g3.get({});
g3.sheets['紀錄'].maxRows = 2;
g3.post({ op: 'log', id: 'a', date: '2026-12-08', exercise: '腿推機', set: 1, weight: 1, unit: 'lb', reps: 1 });
const r3 = g3.post({ op: 'log', id: 'b', date: '2026-12-08', exercise: '腿推機', set: 2, weight: 1, unit: 'lb', reps: 1 });
assert.ok(!r3.done[0].error, r3.done[0].error);
assert.strictEqual(g3.sheets['紀錄'].data.length, 3);

// 不認得的 action 要明確報錯，不要靜靜回菜單
assert.strictEqual(g.get({ action: 'nope' }).result, 'error');
assert.ok(g.get({ action: 'nope' }).error.includes('不認得的動作'));

// 說明要提到實際順序；舊的說明分頁會補上一列，不會整頁洗掉，也不會重複補
assert.ok(g.sheets['說明'].data.map(r => String(r[0])).join('\n').includes('實際順序'));
const g4 = loadGas();
g4.get({});
g4.sheets['說明'].data = [['給 Luna：怎麼寫菜單'], ['舊的說明']];
g4.get({});
const helpText = g4.sheets['說明'].data.map(r => String(r[0])).join('\n');
assert.ok(helpText.includes('實際順序'));
assert.ok(helpText.includes('舊的說明'));
const helpRows = g4.sheets['說明'].data.length;
g4.get({});
assert.strictEqual(g4.sheets['說明'].data.length, helpRows);

// 舊「紀錄」沒有「實際順序」欄：補在最後，既有列不位移；沒帶 order 的更新不把已寫的順序清掉
const g5 = loadGas();
g5.get({});
const log5 = g5.sheets['紀錄'];
log5.data = [
  ['日期', '課表', '動作', '第幾組', '重量', '單位', '每邊', '次數', '時間戳', '備註', 'ID'],
  ['2026-12-01', 'Day A', '腿推機', 1, 200, 'lb', '否', 10, '2026-12-01 10:00:00', '備', 'legacy-1']
];
const posted = g5.post({ op: 'log', id: 'n1', date: '2026-12-08', day: 'Day B', exercise: '划船（公斤機）', set: 1, weight: 35, unit: 'kg', reps: 9, order: 2 });
assert.ok(!posted.done[0].error, posted.done[0].error);
assert.strictEqual(log5.data[0][11], '實際順序');
assert.deepStrictEqual(log5.data[1].slice(0, 11), ['2026-12-01', 'Day A', '腿推機', 1, 200, 'lb', '否', 10, '2026-12-01 10:00:00', '備', 'legacy-1']);
assert.strictEqual(log5.data[2][2], '划船（公斤機）');
assert.strictEqual(log5.data[2][11], 2);
g5.post({ op: 'log', id: 'n1', date: '2026-12-08', day: 'Day B', exercise: '划船（公斤機）', set: 1, weight: 40, unit: 'kg', reps: 8 });
const recs5 = g5.get({ action: 'records' }).records;
assert.strictEqual(recs5.filter(r => r.id === 'legacy-1')[0].order, null);
assert.strictEqual(recs5.filter(r => r.id === 'n1')[0].order, 2);
assert.strictEqual(recs5.filter(r => r.id === 'n1')[0].weight, 40);

console.log('gas ok');
