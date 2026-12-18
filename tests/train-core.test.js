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

// 伺服器紀錄 + 離線佇列 = 每一組目前的狀態
const logged = [{ exercise: '腿推機', set: 1, id: 's1', weight: 270, unit: 'lb', reps: 10 }];
const day = '2026-12-08';
const del = { op: 'delete', id: 's1', date: day, exercise: '腿推機', set: 1 };
const relog = { op: 'log', id: 's2', date: day, exercise: '腿推機', set: 1, weight: 270, unit: 'lb', reps: 8 };
assert.deepStrictEqual(T.setRecords(logged, [del], day), {}, '記了又撤銷：同 id 的 delete 拿掉那組');
assert.deepStrictEqual(T.setRecords(logged, [del, relog], day)['腿推機|1'], relog, '撤銷後又重記：delete 後的 log 回來');
assert.strictEqual(T.setRecords(logged, [{ op: 'log', id: 's3', date: day, exercise: '腿推機', set: 1, weight: 270, unit: 'lb', reps: 8 }], day)['腿推機|1'].reps, 8, '同一組編輯：後面的 log 蓋掉前面的');
assert.deepStrictEqual(T.setRecords(logged, [{ op: 'delete', id: 'other', date: day, exercise: '腿推機', set: 1 }], day), { '腿推機|1': logged[0] }, 'delete 的 id 對不上：伺服器紀錄留著');
assert.deepStrictEqual(T.setRecords(logged, [del], '2026-12-09'), { '腿推機|1': logged[0] }, '不同日期的佇列不影響今天');

// 預設值集中：新增動作 3 組、休息 90 秒
assert.deepStrictEqual(T.DEFAULTS, { rest: 90, sets: 3, unit: 'lb' });
assert.strictEqual(T.buildCards([], { added: [{ key: 'x1', name: '器械捲腹' }] }, [])[0].sets, 3);
assert.strictEqual(T.buildCards([], { added: [{ key: 'x1', name: '器械捲腹' }] }, [])[0].rest, 90);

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

// 重量可以到 4 位數，也可以有小數；次數只留數字
assert.strictEqual(T.sanitizeWeight('270'), '270');
assert.strictEqual(T.sanitizeWeight('1000'), '1000');
assert.strictEqual(T.sanitizeWeight('10000'), '1000');
assert.strictEqual(T.sanitizeWeight('27.5'), '27.5');
assert.strictEqual(T.sanitizeWeight('12.5'), '12.5');
assert.strictEqual(T.sanitizeWeight('12,5'), '12.5');
assert.strictEqual(T.sanitizeWeight('1000.5'), '1000.5');
assert.strictEqual(T.sanitizeWeight('12.345'), '12.34');
assert.strictEqual(T.sanitizeWeight('12.5.6'), '12.56');
assert.strictEqual(T.sanitizeWeight('abc'), '');
assert.strictEqual(T.sanitizeWeight(null), '');
assert.strictEqual(T.sanitizeReps('12'), '12');
assert.strictEqual(T.sanitizeReps('8a'), '8');
assert.strictEqual(T.sanitizeReps('1000'), '100');

// 點「完成」時的驗證：次數一定要填，重量空白算沒填，填了就要是數字
assert.deepStrictEqual(T.parseSetInput('270', '10'), { weight: 270, reps: 10 });
assert.deepStrictEqual(T.parseSetInput('', '10'), { weight: '', reps: 10 });
assert.deepStrictEqual(T.parseSetInput('.', '10'), { weight: '', reps: 10 });
assert.deepStrictEqual(T.parseSetInput('270', ''), { error: '請先填次數' });
assert.deepStrictEqual(T.parseSetInput('270', '0'), { error: '請先填次數' });
assert.deepStrictEqual(T.parseSetInput('abc', '10'), { error: '重量請填數字' });

// 教練建議寫在原本的橘色標籤：重量 × 組數 × 次數
assert.strictEqual(T.coachLabel({ weight: 35, unit: 'lb', perSide: false, sets: 3, reps: '8-10' }), '教練建議 35 lb × 3 組 × 8-10 下');
assert.strictEqual(T.coachLabel({ weight: 35, unit: 'lb', perSide: true, sets: 3, reps: '8-10' }), '教練建議 35 lb 每邊 × 3 組 × 8-10 下');
assert.strictEqual(T.coachLabel({ weight: 27.5, unit: 'kg', sets: 3, reps: '10-12' }), '教練建議 27.5 kg × 3 組 × 10-12 下');
assert.strictEqual(T.coachLabel({ weight: null, unit: 'lb', sets: 3, reps: '10' }), '教練建議 3 組 × 10 下');
assert.strictEqual(T.coachLabel({ added: true, weight: 20, unit: 'lb', sets: 3, reps: '10' }), '');

// 實際順序：第一個開始的動作是 1，同一動作的下一組沿用；沒寫 order 的舊列靠時間戳
assert.strictEqual(T.assignOrder([], {}, '腿推機'), 1);
assert.strictEqual(T.assignOrder([{ exercise: '腿推機', order: 1, set: 1 }], {}, '腿推機'), 1);
assert.strictEqual(T.assignOrder([{ exercise: '腿推機', order: 1, set: 2 }], {}, '胸推'), 2);
assert.strictEqual(T.assignOrder([
  { exercise: '胸推', at: '2026-12-10T10:05:00' },
  { exercise: '腿推機', at: '2026-12-10T10:00:00' }
], {}, '腿推機'), 1);
assert.strictEqual(T.assignOrder([
  { exercise: '胸推', at: '2026-12-10T10:05:00' },
  { exercise: '腿推機', at: '2026-12-10T10:00:00' }
], {}, '胸推'), 2);
assert.strictEqual(T.assignOrder([{ exercise: '腿推機', at: '2026-12-10T10:00:00' }], {}, '胸推'), 2);
assert.strictEqual(T.assignOrder([], { '腿推機': 1 }, '胸推'), 2);
assert.strictEqual(T.assignOrder([{ exercise: '腿推機', order: 2 }], { '腿推機': 1 }, '腿推機'), 2, '試算表上的順序優先');
assert.strictEqual(T.assignOrder([{ exercise: '腿推機', order: 1 }, { exercise: '胸推', at: '2026-12-10T09:00:00' }], {}, '下拉'), 3);

// 練完摘要
assert.deepStrictEqual(T.sessionSummary([
  { exercise: '腿推機', at: '2026-12-10T02:00:00.000Z', set: 1 },
  { exercise: '腿推機', at: '2026-12-10T02:10:00.000Z', set: 2 },
  { exercise: '胸推', at: '2026-12-10T02:40:00.000Z', set: 1 }
]), { exercises: 2, sets: 3, minutes: 40 });
assert.deepStrictEqual(T.sessionSummary([
  { exercise: '腿推機', at: '2026-12-10 10:00:00' },
  { exercise: '胸推', at: '2026-12-10 10:35:00' }
]), { exercises: 2, sets: 2, minutes: 35 });
assert.strictEqual(T.sessionSummary([{ exercise: '腿推機', at: '2026-12-10T02:00:00.000Z' }]).minutes, null);
assert.strictEqual(T.sessionSummary([
  { exercise: '腿推機', at: '2026-12-10T02:00:00.000Z' },
  { exercise: '腿推機', at: '2026-12-10T02:00:20.000Z' }
]).minutes, 0);
assert.strictEqual(T.summaryLine({ exercises: 2, sets: 6, minutes: 48 }), '2 個動作、6 組，總時間約 48 分鐘');
assert.strictEqual(T.summaryLine({ exercises: 1, sets: 1, minutes: null }), '1 個動作、1 組');
assert.strictEqual(T.summaryLine({ exercises: 1, sets: 2, minutes: 0 }), '1 個動作、2 組，總時間不到 1 分鐘');

// 休息環只是把剩餘時間畫出來：起點滿圓、終點空、一半在正中。total 小於 1 時跟舊公式一樣用 1 當分母。
function near(actual, expected, msg) {
  assert.ok(Math.abs(actual - expected) < 1e-6, (msg || '') + ' ' + actual + ' vs ' + expected);
}
const ringLen = 2 * Math.PI * 54;
near(T.ringDash(90000, 90000, 54).length, ringLen);
near(T.ringDash(90000, 90000, 54).offset, 0, '剛開始是滿的');
near(T.ringDash(0, 90000, 54).offset, ringLen, '時間到是空的');
near(T.ringDash(45000, 90000, 54).offset, ringLen / 2, '一半');
near(T.ringDash(1000, 0, 54).offset, ringLen * (1 - 1000 / 1), 'total 為 0 時分母用 1');
near(T.ringDash(30000, 90000, 54).offset, ringLen * (1 - 30000 / 90000));

// 休息結束用結束時間判斷，不靠倒數累加；已經響過就不要再響
assert.strictEqual(T.alarmPending({ endAt: 10000, fired: false }, 10000), true);
assert.strictEqual(T.alarmPending({ endAt: 10000, fired: false }, 4000), false);
assert.strictEqual(T.alarmPending({ endAt: 10000, fired: true }, 12000), false);
assert.strictEqual(T.alarmPending(null, 12000), false);

// 試算表紀錄 → 訓練紀錄格式，並通過 log.js 同一套檢查
const sessions = T.recordsToSessions([
  { date: '2026-12-08', day: 'Day B', exercise: '划船（公斤機）', set: 2, weight: 35, unit: 'kg', reps: 8, order: 2 },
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

// 動作名字合併：舊寫法、簡稱、大小寫都對回現在菜單在用的名字；不同機器不要合併
assert.strictEqual(T.canonicalName('坐姿器械胸推'), '坐姿器械胸推（掛槓片）');
assert.strictEqual(T.canonicalName('滑輪下拉'), '滑輪下拉（橫握把）');
assert.strictEqual(T.canonicalName('側平舉'), '器械側平舉');
assert.strictEqual(T.canonicalName('cable 三頭下壓'), 'Cable 三頭下壓');
assert.strictEqual(T.canonicalName('CABLE 三頭下壓'), 'Cable 三頭下壓');
assert.strictEqual(T.canonicalName('cable 二頭彎舉'), 'Cable 二頭彎舉（繩索）');
assert.strictEqual(T.canonicalName('坐姿划船機'), '坐姿划船機（插銷）');
assert.strictEqual(T.canonicalName('器械上斜胸推'), '插銷式上斜胸推');
assert.strictEqual(T.canonicalName('坐姿器械胸推(掛槓片)'), '坐姿器械胸推（掛槓片）', '半形括號也對得回來');
assert.strictEqual(T.canonicalName('划船（公斤機）'), '划船（公斤機）', '不同機器不要合併');
assert.strictEqual(T.canonicalName('器械二頭彎舉'), '器械二頭彎舉', '不同機器不要合併');
assert.strictEqual(T.canonicalName('跑步機'), '跑步機', '對應不到就原樣回傳');

// 舊名字寫的紀錄會併到現在的名字底下：上次成績、當天紀錄、課表卡片都一樣
assert.strictEqual(T.lastFromRecords([
  { exercise: '坐姿器械胸推', date: '2026-12-07', set: 1, weight: 35, unit: 'lb', reps: 10 }
], '坐姿器械胸推（掛槓片）', '2026-12-08').date, '2026-12-07');
assert.deepStrictEqual(Object.keys(T.setRecords(
  [{ exercise: '坐姿器械胸推', set: 1, id: 's1', weight: 35, unit: 'lb', reps: 10 }],
  [], '2026-12-08')), ['坐姿器械胸推（掛槓片）|1']);
// 刪一組後面的組往前補號：delete s2 + log s3 set=2，舊的第 3 組位置不能留著
const renumbered = T.setRecords(
  [{ exercise: '腿推機', set: 2, id: 's2', weight: 270, unit: 'lb', reps: 10 },
   { exercise: '腿推機', set: 3, id: 's3', weight: 270, unit: 'lb', reps: 8 }],
  [{ op: 'delete', id: 's2', date: '2026-12-08', exercise: '腿推機', set: 2 },
   { op: 'log', id: 's3', date: '2026-12-08', exercise: '腿推機', set: 2, weight: 270, unit: 'lb', reps: 8 }],
  '2026-12-08');
assert.deepStrictEqual(Object.keys(renumbered), ['腿推機|2']);
assert.strictEqual(renumbered['腿推機|2'].id, 's3');
const mergedCards = T.buildCards(
  [{ exercise: '坐姿器械胸推', sets: 3, reps: '8-10', rest: 165, weight: 35, unit: 'lb', perSide: true }],
  {}, [{ exercise: '滑輪下拉', set: 1, unit: 'lb', reps: 10 }]);
assert.strictEqual(mergedCards[0].name, '坐姿器械胸推（掛槓片）');
assert.strictEqual(mergedCards[0].planned, '坐姿器械胸推（掛槓片）');
assert.strictEqual(mergedCards[1].name, '滑輪下拉（橫握把）');

// 2026-12-16 是週三。當週一到日是 12/14–12/20，前後各兩天就是 12/12–12/22。
assert.deepStrictEqual(T.prefetchWindow('2026-12-16', 2), {
  from: '2026-12-12', to: '2026-12-22',
  dates: ['2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22']
});
assert.strictEqual(T.prefetchWindow('2026-12-16', 2).dates.length, 11);
assert.deepStrictEqual([T.prefetchWindow('2026-12-14', 2).from, T.prefetchWindow('2026-12-20', 2).to], ['2026-12-12', '2026-12-22']);
assert.strictEqual(T.prefetchWindow('2026-12-20', 0).dates.length, 7, '週日也算在同一週');
assert.ok(T.prefetchWindow('2026-12-16', 3).dates.length <= 14);

// 日期導覽要含每個日曆日。2026-12-18 是週五、休息日，前後是有排課的日子。
assert.strictEqual(new Date(2026, 11, 18).getDay(), 5);
assert.strictEqual(T.shortDateLabel('2026-12-18'), '12/18（五）');
assert.strictEqual(T.dateTitle('2026-12-18', '2026-12-18'), '12/18（五） 今天');
assert.strictEqual(T.dateTitle('2026-12-17', '2026-12-18'), '12/17（四）');
assert.strictEqual(T.dateOptionLabel('2026-12-18', '休息日'), '12/18（五） 休息日');
assert.strictEqual(T.dateOptionLabel('2026-12-17', 'Day C'), '12/17（四） Day C');
assert.strictEqual(T.dateOptionLabel('2026-01-01', '休息日'), '1/1（四） 休息日');
assert.strictEqual(T.dateTitle('2025-12-31', '2026-12-18'), '12/31（三）');
assert.ok(!T.dateOptionLabel('2026-12-18', '休息日').includes('今天'), '下拉選項不加今天');
assert.strictEqual(T.dateOptionLabel('2026-12-17', ''), '12/17（四）');

const liveMenus = [
  { date: '2026-12-08', day: 'Day B' },
  { date: '2026-12-10', day: 'Day C' },
  { date: '2026-12-15', day: 'Day A' },
  { date: '2026-12-16', day: 'Day B' },
  { date: '2026-12-17', day: 'Day C' },
  { date: '2026-12-21', day: 'Day A' },
  { date: '2026-12-22', day: 'Day B' },
  { date: '2026-12-24', day: 'Day C' }
];
const adam = T.calendarDates(liveMenus, '2026-12-18');
assert.strictEqual(adam[0].date, '2026-12-08');
assert.strictEqual(adam[adam.length - 1].date, '2026-12-24');
assert.strictEqual(adam.length, 17, '12/8 到 12/24 每個日曆日');
const byAdam = {};
adam.forEach(function (d) { byAdam[d.date] = d; });
assert.deepStrictEqual(byAdam['2026-12-18'], { date: '2026-12-18', day: '休息日', rest: true });
assert.deepStrictEqual(byAdam['2026-12-17'], { date: '2026-12-17', day: 'Day C', rest: false });
assert.strictEqual(byAdam['2026-12-19'].rest, true);
assert.strictEqual(byAdam['2026-12-20'].rest, true);
assert.strictEqual(byAdam['2026-12-21'].day, 'Day A');
assert.strictEqual(byAdam['2026-12-09'].rest, true);
assert.strictEqual(byAdam['2026-12-23'].rest, true);
const todayIdx = adam.findIndex(function (d) { return d.date === '2026-12-18'; });
assert.strictEqual(adam[todayIdx - 1].date, '2026-12-17', '前一天不要從 12/18 跳回 12/17 以外');
assert.strictEqual(adam[todayIdx + 1].date, '2026-12-19', '後一天不要從 12/18 直接跳到 12/21');

const month = T.calendarDates([
  { date: '2026-01-30', day: 'Day A' },
  { date: '2026-02-02', day: 'Day B' }
], '2026-01-31');
assert.deepStrictEqual(month.map(function (d) { return d.date; }), [
  '2026-01-30', '2026-01-31', '2026-02-01', '2026-02-02'
]);
assert.strictEqual(month[1].rest, true);
assert.strictEqual(month[2].rest, true);

const year = T.calendarDates([
  { date: '2025-12-30', day: 'Day C' },
  { date: '2026-01-02', day: '上肢' }
], '2026-01-01');
assert.deepStrictEqual(year.map(function (d) { return d.date + '|' + d.day + '|' + d.rest; }), [
  '2025-12-30|Day C|false',
  '2025-12-31|休息日|true',
  '2026-01-01|休息日|true',
  '2026-01-02|上肢|false'
]);

const leap = T.calendarDates([{ date: '2024-02-28', day: 'Day A' }], '2024-03-01');
assert.deepStrictEqual(leap.map(function (d) { return d.date; }), ['2024-02-28', '2024-02-29', '2024-03-01']);
assert.strictEqual(leap[1].day, '休息日');
assert.strictEqual(leap[2].rest, true);

assert.deepStrictEqual(T.calendarDates([], '2026-12-18'), [
  { date: '2026-12-18', day: '休息日', rest: true }
]);
assert.deepStrictEqual(T.calendarDates(null, '2026-12-18'), [
  { date: '2026-12-18', day: '休息日', rest: true }
]);
assert.deepStrictEqual(T.calendarDates(undefined, ''), []);
assert.deepStrictEqual(T.calendarDates([{ date: '2026-02-29', day: 'Day A' }], '2026-03-01'), [
  { date: '2026-03-01', day: '休息日', rest: true }
], '2026 不是閏年，2/29 不能算進導覽');

const early = T.calendarDates([{ date: '2026-12-21', day: 'Day A' }], '2026-12-18');
assert.strictEqual(early[0].date, '2026-12-18');
assert.strictEqual(early[0].rest, true);
assert.strictEqual(early[early.length - 1].date, '2026-12-21');
assert.strictEqual(early[early.length - 1].day, 'Day A');

const late = T.calendarDates([{ date: '2026-12-17', day: 'Day C' }], '2026-12-18');
assert.deepStrictEqual(late.map(function (d) { return d.date; }), ['2026-12-17', '2026-12-18']);
assert.strictEqual(late[1].rest, true);

const bad = T.calendarDates([
  { date: '2026-02-31', day: 'Day A' },
  { date: 'nope', day: 'Day B' },
  { date: '2026-03-01', day: 'Day C' }
], '2026-03-01');
assert.deepStrictEqual(bad, [{ date: '2026-03-01', day: 'Day C', rest: false }]);

const src = [{ date: '2026-12-17', day: 'Day C' }];
T.calendarDates(src, '2026-12-18');
assert.deepStrictEqual(src, [{ date: '2026-12-17', day: 'Day C' }]);

const dup = T.calendarDates([
  { date: '2026-12-18', day: 'Day A' },
  { date: '2026-12-18', day: 'Day B' }
], '2026-12-18');
assert.strictEqual(dup.length, 1);
assert.strictEqual(dup[0].day, 'Day A');
assert.strictEqual(dup[0].rest, false);

const unsorted = T.calendarDates([
  { date: '2026-12-21', day: 'Day A' },
  { date: '2026-12-19', day: '  自訂  ' }
], '2026-12-20');
assert.deepStrictEqual(unsorted.map(function (d) { return d.date + d.day; }), [
  '2026-12-19自訂', '2026-12-20休息日', '2026-12-21Day A'
]);
assert.strictEqual(unsorted[0].rest, false);
assert.strictEqual(unsorted[1].rest, true);

assert.strictEqual(T.emptyDayMessage(true), '這天是休息日，沒有排訓練菜單。可按下面「＋ 加一個動作」自己記。');
assert.strictEqual(T.emptyDayMessage(false), '這天沒有菜單。可以請 Luna 在試算表「菜單」分頁寫，或按下面「＋ 加一個動作」自己記。');

const warmed = { result: 'success', date: '2026-12-19', steps: null, items: [] };
assert.strictEqual(T.menuFetchNeeded(warmed, true, false), false, '預抓過的休息日不要再打 menu');
assert.strictEqual(T.menuFetchNeeded({ result: 'success', date: '2026-12-17', steps: { count: 7650 }, items: [{}] }, true, false), false);
assert.strictEqual(T.menuFetchNeeded(warmed, true, true), true, '按重試仍要向後端要');
assert.strictEqual(T.menuFetchNeeded(warmed, false, false), true, '這次開啟還沒預抓過');
assert.strictEqual(T.menuFetchNeeded({ result: 'success', date: '2026-12-19', items: [] }, true, false), true, '舊快取沒有 steps');
assert.strictEqual(T.menuFetchNeeded(null, true, false), true);

assert.strictEqual(T.menuRangeUnsupported(null, '不認得的動作：menuRange'), true);
assert.strictEqual(T.menuRangeUnsupported({ result: 'success', date: '2026-12-16', items: [] }), true, '舊後端把不明 action 回成一份菜單');
assert.strictEqual(T.menuRangeUnsupported({ result: 'success', menus: { '2026-12-16': {} } }), false);
assert.strictEqual(T.menuRangeUnsupported(null, 'HTTP 500'), false);
assert.strictEqual(T.menuRangeUnsupported(null, '試算表還沒開通或暫時連不上'), false);
assert.strictEqual(T.menuRangeUnsupported({ result: 'error', error: '一次最多讀 14 天' }), false);

assert.strictEqual(T.STEPS_GOAL, 7000);
const stepsBlank = {
  synced: false, countText: '', meta: '', status: '尚未同步',
  percent: null, percentText: '', goalLabel: '', goalHint: '', ratio: 0, met: false
};
assert.deepStrictEqual(T.stepsDisplay(null, '2026-12-17'), stepsBlank);
assert.deepStrictEqual(T.stepsDisplay(undefined, '2026-12-17'), stepsBlank);
assert.strictEqual(T.stepsDisplay({}, '2026-12-17').status, '尚未同步');
assert.strictEqual(T.stepsDisplay({}, '2026-12-17').percent, null);
assert.strictEqual(T.stepsDisplay({}, '2026-12-17').percentText, '');
assert.strictEqual(T.stepsDisplay({}, '2026-12-17').goalLabel, '');
assert.strictEqual(T.stepsDisplay({ count: -3 }, '2026-12-17').synced, false);
assert.strictEqual(T.stepsDisplay({ count: -3 }, '2026-12-17').percent, null);
assert.deepStrictEqual(T.stepsDisplay({ count: 8420, updatedAt: '2026-12-17 14:30' }, '2026-12-17'), {
  synced: true, countText: '8,420', meta: '14:30 更新', status: '8,420 步，120%，目標 7,000，14:30 更新',
  percent: 120, percentText: '120%', goalLabel: '120% · 目標 7,000', goalHint: ' · 目標 7,000',
  ratio: 1, met: true
});
assert.strictEqual(T.stepsDisplay({ count: 0, updatedAt: '2026-12-17 00:05' }, '2026-12-17').status, '0 步，0%，目標 7,000，00:05 更新');
assert.strictEqual(T.stepsDisplay({ count: 0, updatedAt: '2026-12-17 00:05' }, '2026-12-17').percent, 0);
assert.strictEqual(T.stepsDisplay({ count: 0 }, '2026-12-17').goalLabel, '0% · 目標 7,000');
assert.strictEqual(T.stepsDisplay({ count: 0 }, '2026-12-17').met, false);
assert.strictEqual(T.stepsDisplay({ count: 0 }, '2026-12-17').ratio, 0);
assert.strictEqual(T.stepsDisplay({ count: '8,420', updatedAt: '2026-12-17 14:30' }, '2026-12-17').countText, '8,420');
assert.strictEqual(T.stepsDisplay({ count: '8,420' }, '2026-12-17').percent, 120);
assert.strictEqual(T.stepsDisplay({ count: 12050, updatedAt: '2026-12-16 23:40' }, '2026-12-17').meta, '12/16 23:40 更新');
assert.strictEqual(T.stepsDisplay({ count: 100, updatedAt: '2025-12-31 09:01' }, '2026-12-17').meta, '2025/12/31 09:01 更新');
assert.strictEqual(T.stepsDisplay({ count: 8420, updatedAt: '2026-12-17 14:30:05' }, '2026-12-17').meta, '14:30 更新');
assert.strictEqual(T.stepsDisplay({ count: 8420 }, '2026-12-17').status, '8,420 步，120%，目標 7,000');
// 5,950 → 85%，未達標，進度條用未封頂的比例。8,420 → 120%，條寬封頂。剛好 7,000 是 100%。
assert.strictEqual(T.stepsDisplay({ count: 5950 }, '2026-12-17').percent, Math.round((5950 / 7000) * 100));
assert.strictEqual(T.stepsDisplay({ count: 5950 }, '2026-12-17').percentText, '85%');
assert.strictEqual(T.stepsDisplay({ count: 5950 }, '2026-12-17').goalLabel, '85% · 目標 7,000');
assert.strictEqual(T.stepsDisplay({ count: 5950 }, '2026-12-17').met, false);
assert.strictEqual(T.stepsDisplay({ count: 5950 }, '2026-12-17').ratio, 5950 / 7000);
assert.strictEqual(T.stepsDisplay({ count: '5,950' }, '2026-12-17').percent, 85);
assert.strictEqual(T.stepsDisplay({ count: 7000 }, '2026-12-17').percent, 100);
assert.strictEqual(T.stepsDisplay({ count: 7000 }, '2026-12-17').met, true);
assert.strictEqual(T.stepsDisplay({ count: 7000 }, '2026-12-17').ratio, 1);
assert.strictEqual(T.stepsDisplay({ count: 8420 }, '2026-12-17').percent, 120);
assert.strictEqual(T.stepsDisplay({ count: 6965 }, '2026-12-17').percent, 100);
assert.strictEqual(T.stepsDisplay({ count: 6965 }, '2026-12-17').met, true);
assert.strictEqual(T.stepsDisplay({ count: 6930 }, '2026-12-17').percent, 99);
assert.strictEqual(T.stepsDisplay({ count: 6930 }, '2026-12-17').met, false);
assert.strictEqual(T.stepsDisplay({ count: 20000 }, '2026-12-17').percent, 286);
assert.strictEqual(T.stepsDisplay({ count: 20000 }, '2026-12-17').ratio, 1);
assert.strictEqual(T.stepsDisplay({ count: 5950.4 }, '2026-12-17').percent, 85);

const serverRows = [{ id: 'a', reps: 8 }, { id: 'b', reps: 5 }];
const localRows = [{ id: 'a', reps: 10 }, { id: 'c', reps: 6 }];
assert.deepStrictEqual(T.mergeMenuLogged(serverRows, localRows, [], { trustServer: true }).map(r => r.id + r.reps), ['a8', 'b5'], '沒有較新的本地寫入時用伺服器');
assert.deepStrictEqual(T.mergeMenuLogged(serverRows, localRows, [], { trustServer: false }).map(r => r.id + r.reps), ['a10', 'b5', 'c6'], '請求途中有寫入：本地蓋過同一組，伺服器多的組留著');
assert.deepStrictEqual(T.mergeMenuLogged(serverRows, localRows, [], {
  trustServer: true, inflight: [{ op: 'log', id: 'c', reps: 6 }]
}).map(r => r.id), ['a', 'b', 'c']);
assert.deepStrictEqual(T.mergeMenuLogged(serverRows, null, [], {
  trustServer: true, inflight: [{ op: 'delete', id: 'b' }]
}).map(r => r.id), ['a']);
assert.deepStrictEqual(T.mergeMenuLogged(serverRows, localRows, [{ op: 'log', id: 'a', reps: 12 }], { trustServer: false }).map(r => r.reps), [12, 5, 6]);
assert.deepStrictEqual(T.mergeMenuLogged(serverRows, [{ id: 'a', reps: 10 }], [], {
  trustServer: false, tombstones: [{ id: 'b' }]
}).map(r => r.id), ['a'], '剛撤銷的組不能被舊回應補回來');
assert.deepStrictEqual(T.mergeMenuLogged(serverRows, null, [{ op: 'log', id: 'b', reps: 9 }], {
  trustServer: true, tombstones: [{ id: 'b' }]
}).map(r => r.id + r.reps), ['a8', 'b9'], '同一 id 又記上去就不要被撤銷紀錄拿掉');

const seen = [];
T.mapPool([1, 2, 3, 4], 2, function (n) {
  seen.push(n);
  return Promise.resolve(n);
}).then(function (out) {
  assert.deepStrictEqual(out, [1, 2, 3, 4]);
  assert.deepStrictEqual(seen.slice(0, 2), [1, 2], '一開始只開兩個');
  console.log('train-core ok');
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
