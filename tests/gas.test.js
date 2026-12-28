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

// 上次成績：下一次同動作會帶出這天的每一組。
// 直接改試算表不會清快取，測試要看新列時先忘掉快取（等同 TTL 過了）。
g.sheets['菜單'].data.push(['2026-12-15', 'Day B', 1, '划船（公斤機）', 3, '8', '', 'kg', '', 120, '']);
g.forgetCache();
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
g.forgetCache();
assert.strictEqual(g.get({ date: '2026-12-17' }).items[0].reps, '10-12');
assert.strictEqual(g.get({ date: '2026-12-17' }).items[0].unit, '', '單位空白交給網頁用上次的');
assert.strictEqual(g.get({ date: '2026-12-17' }).items[0].perSide, null);

// 試算表把日期轉成 Date 也讀得懂
g.sheets['菜單'].data.push([new Date('2026-12-16T00:00:00+08:00'), 'Day A', 1, '腿推機', 3, '10', 270, 'lb', '', '', '']);
g.forgetCache();
res = g.get({ date: '2026-12-16' });
assert.strictEqual(res.items.length, 1);
assert.strictEqual(res.items[0].rest, null, '空白保留給前端分類');

// 欄位依標題對應：Luna 加欄、換順序都不影響；空白或沒有的選填欄位略過
const g2 = loadGas();
g2.get({});
const menu = g2.sheets['菜單'];
menu.data = [
  ['動作', 'RPE', '日期', '組數', '節奏', '休息秒數', '熱身組', ''],
  ['腿推機', '8', '2026-12-20', 3, '', 120, '1', 'x'],
  ['側平舉', '', '2026-12-20', '', '', '', '', '']
];
g2.forgetCache();
res = g2.get({ date: '2026-12-20' });
assert.strictEqual(res.result, 'success', res.error);
assert.deepStrictEqual(res.items.map(i => i.exercise + i.sets + '/' + i.rest + '/' + i.unit), ['腿推機3/120/', '側平舉3/null/']);
assert.strictEqual(res.items[1].sets, T.DEFAULTS.sets, '組數空白用預設值');
assert.strictEqual(res.items[1].rest, null, '空白保留給前端分類');
assert.deepStrictEqual(res.items[0].extra, [{ name: 'RPE', value: '8' }, { name: '熱身組', value: '1' }]);
assert.deepStrictEqual(res.items[1].extra, []);
assert.strictEqual(res.items[1].weight, null);
menu.data[0][0] = '項目';
g2.forgetCache();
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

// 一次讀一段日期。每一天跟單日 menu 同形，沒有菜單的日子也在，方便前端先放進快取。
const range = g.get({ action: 'menuRange', from: '2026-12-08', to: '2026-12-14', today: '2026-12-14' });
assert.strictEqual(range.result, 'success', range.error);
assert.strictEqual(range.from, '2026-12-08');
assert.strictEqual(range.to, '2026-12-14');
assert.strictEqual(Object.keys(range.menus).length, 7);
assert.strictEqual(range.menus['2026-12-08'].result, 'success');
assert.strictEqual(range.menus['2026-12-08'].date, '2026-12-08');
assert.ok(range.menus['2026-12-08'].items.length > 0);
assert.deepStrictEqual(range.menus['2026-12-08'].items, g.get({ date: '2026-12-08' }).items);
assert.strictEqual(range.menus['2026-12-09'].items.length, 0);
assert.ok(range.menus['2026-12-14'].dates.length >= 2);
assert.strictEqual(g.get({ action: 'menuRange', from: '2026-12-01', to: '2026-12-14' }).result, 'success');
assert.strictEqual(g.get({ action: 'menuRange', from: '2026-12-01', to: '2026-12-15' }).result, 'error');
assert.ok(g.get({ action: 'menuRange', from: '2026-12-01', to: '2026-12-15' }).error.includes('14'));
assert.strictEqual(g.get({ action: 'menuRange', from: '2026-12-14', to: '2026-12-08' }).result, 'error');
assert.strictEqual(g.get({ action: 'menuRange', from: 'nope', to: '2026-12-14' }).result, 'error');
assert.strictEqual(g.get({ action: 'menuRange', from: '2026-02-31', to: '2026-03-01' }).result, 'error');
// 舊欄位都還在。steps 是新欄位：沒同步時為 null，menuRange 的每一天也有。
const one = g.get({ date: '2026-12-14', today: '2026-12-14' });
assert.deepStrictEqual(Object.keys(one).sort(), ['date', 'dates', 'items', 'last', 'logged', 'result', 'steps', 'today']);
assert.strictEqual(one.steps, null);
assert.strictEqual(range.menus['2026-12-09'].steps, null);

// 快取：第二次讀同一份資料不再讀儲存格；直接改表要等 TTL；記組和撤銷會立刻看到。
const gc = loadGas();
gc.post({ op: 'log', id: 'warm', date: '2026-12-08', day: 'Day B', exercise: '划船（公斤機）', set: 1, weight: 35, unit: 'kg', reps: 8 });
const warm = gc.get({ date: '2026-12-08' });
assert.strictEqual(warm.logged.length, 1);
const menuReads = gc.sheets['菜單'].reads;
const logReads = gc.sheets['紀錄'].reads;
const again = gc.get({ date: '2026-12-08' });
assert.strictEqual(again.logged[0].reps, 8);
assert.strictEqual(gc.sheets['菜單'].reads, menuReads, '菜單快取命中不再讀表');
assert.strictEqual(gc.sheets['紀錄'].reads, logReads, '紀錄快取命中不再讀表');
gc.sheets['菜單'].data.push(['2026-12-18', 'Day C', 1, '腿推機', 3, '8', 100, 'lb', '否', 90, '新的']);
assert.strictEqual(gc.get({ date: '2026-12-18' }).items.length, 0, '直接改菜單要等快取過期');
gc.sheets['紀錄'].data.push(['2026-12-08', 'Day B', '腿推機', 2, 200, 'lb', '否', 10, '', '', 'hand', '']);
assert.strictEqual(gc.get({ action: 'records' }).records.some(r => r.id === 'hand'), false, '直接改紀錄要等快取過期');
const genBeforeWrite = gc.ctx.cacheGen_('log');
const menuGenBeforeWrite = gc.ctx.cacheGen_('menu');
gc.post({ op: 'log', id: 'warm', date: '2026-12-08', day: 'Day B', exercise: '划船（公斤機）', set: 1, weight: 40, unit: 'kg', reps: 7 });
const logGenAfterWrite = gc.ctx.cacheGen_('log');
assert.notStrictEqual(logGenAfterWrite, genBeforeWrite, '記一組會換掉紀錄快取的世代');
assert.notStrictEqual(gc.ctx.cacheGen_('menu'), menuGenBeforeWrite, '記一組也清掉菜單快取');
assert.strictEqual(gc.ctx.cacheGen_('log'), logGenAfterWrite, '再讀一次不能把舊世代寫回去');
const afterLog = gc.get({ date: '2026-12-08' });
assert.strictEqual(afterLog.logged.filter(r => r.id === 'warm')[0].reps, 7, '記一組後快取失效，看得到新次數');
assert.ok(gc.sheets['紀錄'].reads > logReads);
assert.ok(gc.sheets['菜單'].reads > menuReads, '記一組後菜單也重讀');
assert.strictEqual(gc.get({ date: '2026-12-18' }).items.length, 1, '寫入清掉菜單暫存，直接改的菜單列會出現');
assert.ok(gc.get({ action: 'records' }).records.some(r => r.id === 'hand'), '寫入清掉紀錄暫存，直接改的紀錄列會出現');
gc.post({ op: 'delete', id: 'warm' });
assert.strictEqual(gc.get({ date: '2026-12-08' }).logged.some(r => r.id === 'warm'), false, '撤銷後快取失效，這一組消失');
// 復原就是再記一次同一組，然後還能再刪。兩次寫入都要清暫存。
gc.post({ op: 'log', id: 'warm', date: '2026-12-08', day: 'Day B', exercise: '划船（公斤機）', set: 1, weight: 35, unit: 'kg', reps: 6 });
assert.strictEqual(gc.get({ date: '2026-12-08' }).logged.filter(r => r.id === 'warm')[0].reps, 6, '復原再記一組後看得到');
gc.post({ op: 'delete', id: 'warm' });
assert.strictEqual(gc.get({ date: '2026-12-08' }).logged.some(r => r.id === 'warm'), false, '復原之後再刪，暫存也清掉');

// 切塊：備註長過一塊時仍能從快取還原；長到放不進去就略過，不要把讀取弄失敗。
const chunky = loadGas();
const longNote = '備'.repeat(40000);
chunky.post({ op: 'log', id: 'big', date: '2026-12-08', exercise: '腿推機', set: 1, weight: 1, unit: 'lb', reps: 1, note: longNote });
const bigOnce = chunky.get({ date: '2026-12-08' });
assert.strictEqual(bigOnce.logged[0].note, longNote);
const bigReads = chunky.sheets['紀錄'].reads;
assert.strictEqual(chunky.get({ date: '2026-12-08' }).logged[0].note, longNote);
assert.strictEqual(chunky.sheets['紀錄'].reads, bigReads, '切塊後的紀錄快取命中');
const huge = loadGas();
huge.post({ op: 'log', id: 'huge', date: '2026-12-08', exercise: '腿推機', set: 1, weight: 1, unit: 'lb', reps: 1, note: '太'.repeat(250000) });
assert.strictEqual(huge.get({ date: '2026-12-08' }).result, 'success');
assert.strictEqual(huge.get({ date: '2026-12-08' }).logged[0].note.length, 250000);
const hugeReads = huge.sheets['紀錄'].reads;
huge.get({ date: '2026-12-08' });
assert.ok(huge.sheets['紀錄'].reads > hugeReads, '超過快取上限就不要存，下次仍讀表');

// 讀表途中有人寫入：這份舊資料不能寫回新的世代。
const race = loadGas();
race.post({ op: 'log', id: 'c1', date: '2026-12-08', exercise: '腿推機', set: 1, weight: 100, unit: 'lb', reps: 8 });
race.forgetCache();
let bumped = false;
const raceLog = race.sheets['紀錄'];
const origRange = raceLog.getRange.bind(raceLog);
raceLog.getRange = (row, col, nrows, ncols) => {
  const range = origRange(row, col, nrows, ncols);
  if (row === 1) return range;
  const origGet = range.getValues.bind(range);
  range.getValues = () => {
    const values = origGet();
    if (!bumped) {
      bumped = true;
      race.bumpGen('log');
    }
    return values;
  };
  return range;
};
assert.strictEqual(race.get({ date: '2026-12-08' }).logged[0].id, 'c1');
assert.ok(bumped);
const raceReads = raceLog.reads;
race.get({ date: '2026-12-08' });
assert.ok(raceLog.reads > raceReads, '世代已換，不能把讀到一半的舊資料存進快取');

// menuRange 也吃同一份快取，而且剛記的組要在範圍裡看得到。
const ranged = loadGas();
ranged.post({ op: 'log', id: 'm1', date: '2026-12-14', day: 'Day A', exercise: '腿推機', set: 1, weight: 270, unit: 'lb', reps: 8 });
const rangedRes = ranged.get({ action: 'menuRange', from: '2026-12-12', to: '2026-12-16', today: '2026-12-16' });
assert.strictEqual(rangedRes.menus['2026-12-14'].logged.filter(r => r.id === 'm1')[0].reps, 8);
assert.strictEqual(rangedRes.menus['2026-12-14'].items[0].exercise, '腿推機');

// 步數由捷徑 POST 寫入。menu / menuRange 讀同一天，別天維持 null；同一天再寫是覆寫。
const badSteps = g.post({ action: 'steps', steps: 'nope', date: '2026-12-14' });
assert.strictEqual(badSteps.ok, false);
const wroteSteps = g.post({ action: 'steps', steps: '8,420', date: '2026-12-14' });
assert.strictEqual(wroteSteps.ok, true);
assert.strictEqual(wroteSteps.date, '2026-12-14');
assert.strictEqual(wroteSteps.steps, 8420);
assert.ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(wroteSteps.updatedAt));
const stepped = g.get({ date: '2026-12-14', today: '2026-12-14' });
assert.strictEqual(stepped.steps.count, 8420);
assert.strictEqual(stepped.steps.updatedAt, wroteSteps.updatedAt);
assert.strictEqual(g.get({ date: '2026-12-08' }).steps, null);
const steppedRange = g.get({ action: 'menuRange', from: '2026-12-08', to: '2026-12-14', today: '2026-12-14' });
assert.strictEqual(steppedRange.menus['2026-12-14'].steps.count, 8420);
assert.strictEqual(steppedRange.menus['2026-12-08'].steps, null);
assert.strictEqual(g.post({ action: 'steps', steps: 9001, date: '2026-12-14' }).ok, true);
assert.strictEqual(g.sheets['步數'].data.length, 2, '同一天覆寫，不新增一列');
assert.strictEqual(g.get({ date: '2026-12-14' }).steps.count, 9001);
assert.strictEqual(g.post({ action: 'steps', steps: 0, date: '2026-12-08' }).ok, true);
assert.strictEqual(g.get({ date: '2026-12-08' }).steps.count, 0);

console.log('gas ok');

// Adam OS 僅用合成資料，讀取不應建立工作表、取得寫入鎖或變更任何儲存格。
{
  const api = loadGas();
  const { ctx, sheets } = api;
  const key = require('crypto').randomBytes(32).toString('hex');
  let configured = null;
  ctx.PropertiesService = { getScriptProperties: () => ({
    getProperty: name => name === 'ADAM_FITNESS_READ_KEY' ? configured : null
  }) };
  const req = { action: 'fitness', from: '2024-02-29', to: '2024-03-01', key };
  assert.equal(api.post(req).error, 'unauthorized');
  configured = key;
  assert.equal(api.post({ ...req, key: 'wrong' }).error, 'unauthorized');
  for (const change of [{ from: '2023-02-29' }, { to: '2024-01-01' },
    { to: '2025-03-01' }, { sections: ['__proto__'] }, { sections: ['說明'] },
    { sections: ['menu', 'menu'] }, { sections: [] }]) {
    assert.equal(api.post({ ...req, ...change }).error, 'invalid_request');
  }
  assert.deepEqual(Object.keys(sheets), ['工作表1']);
  const op = { op: 'log', id: 'fixture', date: req.from, exercise: 'Test', weight: 5,
    reps: 2, note: '熱身；空槓；private', day: 'A' };
  api.post(op);
  const log = sheets['紀錄'].data;
  log[0].push('RIR', '私有欄位');
  log[1].push(0, 'private');
  api.post({ ...op, reps: 3 });
  assert.strictEqual(log[1][12], 0);
  api.post({ ...op, id: 'other', date: '2024-03-02', note: '=1+1' });
  assert.equal(log[2][9], "'=1+1");
  assert.equal(api.get({ action: 'fitness' }).result, 'error');
  const ss = ctx.SpreadsheetApp.getActiveSpreadsheet();
  const schema = ctx.fitnessSchema_();
  for (const [name, cols, reference] of Object.values(schema)) {
    if (ss.getSheetByName(name)) continue;
    const sh = ss.insertSheet(name);
    sh.data = [cols, [reference ? 'Example' : req.to, 0]];
  }
  sheets['步數'].data = [ctx.STEPS_HEAD, [new Date('2024-02-28T16:01:00Z'), 0]];
  const before = JSON.stringify(sheets, (k, v) => k === 'reads' ? undefined : v);
  ctx.LockService = null;
  const result = api.post({ ...req, ops: [{ op: 'delete', id: 'fixture' }] });
  assert.equal(result.result, 'success');
  assert.equal(Object.keys(result.data).length, 9);
  assert.equal(result.data.records.length, 1);
  const record = result.data.records[0];
  assert.strictEqual(record.RIR, 0);
  assert.strictEqual(record['力竭'], null);
  assert.strictEqual(record['空槓'], true);
  assert.equal(record['熱身組'], '是');
  assert.equal(record['次數'], 3);
  assert(!JSON.stringify(result).includes('private'));
  assert(!JSON.stringify(result).includes(key));
  assert.strictEqual(result.data.steps[0]['步數'], 0);
  assert.equal(result.data.steps[0]['日期'], req.from);
  assert.equal(result.data.exercises[0]['統一名稱'], 'Example');
  assert.equal(JSON.stringify(sheets, (k, v) => k === 'reads' ? undefined : v), before);
  delete sheets['健康數據'];
  sheets['飲食紀錄'].data = [['日期']];
  const partial = api.post({ ...req, sections: ['records', 'health', 'nutrition'] });
  assert.equal(partial.result, 'partial');
  assert.deepEqual(partial.unavailable, ['health', 'nutrition']);
  assert.deepEqual(Object.keys(partial.data), ['records']);
  console.log('fitness read ok');
}

// 身體組成同步使用自己的寫入金鑰，與唯讀報表及舊訓練寫入分流。
{
  const api = loadGas();
  const { ctx, sheets } = api;
  const secret = () => require('crypto').randomBytes(24).toString('base64url');
  const props = { ADAM_FITNESS_READ_KEY: require('crypto').randomBytes(32).toString('hex') };
  ctx.PropertiesService = { getScriptProperties: () => ({ getProperty: name => props[name] }) };
  const day = '2024-02-29';
  ctx.todayIso_ = () => day;
  const req = { action: 'body', key: secret(), date: day, weight: '70.5 公斤', bodyFat: '23%' };
  const post = changes => api.post({ ...req, ...changes });
  assert.equal(post().error, 'unauthorized');
  props.ADAM_BODY_WRITE_KEY = props.ADAM_FITNESS_READ_KEY;
  assert.equal(post({ key: props.ADAM_FITNESS_READ_KEY }).error, 'unauthorized');
  props.ADAM_BODY_WRITE_KEY = req.key;
  assert.equal(post({ key: props.ADAM_FITNESS_READ_KEY }).error, 'unauthorized');
  assert.equal(post({ action: 'fitness' }).error, 'unauthorized');
  assert.equal(post({ ops: [] }).error, 'invalid_request');
  assert.equal(post({ bodyFat: '' }).result, 'skipped');
  assert.equal(post({ weight: null }).result, 'skipped');
  for (const invalid of [{date: '2024-02-28'}, {date: '2024-02-30'}, {date: ''},
    {weight: 0}, {weight: '=1+1'}, {weight: '120 lb'}, {weight: [70]}, {weight: true},
    {bodyFat: -3}, {bodyFat: '0.23%'}, {bodyFat: '100%'}, {bodyFat: '二十'}]) {
    assert.equal(post(invalid).error, 'invalid_measurement');
  }
  assert.equal(post().error, 'missing_sheet');
  assert.deepEqual(Object.keys(sheets), ['工作表1']);
  const table = ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('身體組成');
  const header = ctx.fitnessSchema_().body[1];
  table.data = [['日期', 'wrong']];
  assert.equal(post().error, 'schema');
  const formulas = ['=ARRAYFORMULA(1)', '=ARRAYFORMULA(2)', '=ARRAYFORMULA(3)', '=MAP(4)'];
  table.data = [header, ['', '', '', '', '', ...formulas], [], []];
  const events = [];
  ctx.LockService.getScriptLock = () => ({
    waitLock() { events.push('lock'); }, releaseLock() { events.push('release'); }
  });
  ctx.SpreadsheetApp.flush = () => events.push('flush');
  assert.deepEqual(post(), {result:'success',date:day});
  assert.deepEqual(events, ['lock','flush','release']);
  const row = table.data[1];
  assert.equal(row[0].toISOString(), '2024-02-28T16:00:00.000Z');
  assert.deepEqual(row.slice(1, 3), [70.5,23]);
  row[3] = 26; row[4] = 80;
  assert.equal(post({ weight:'71 kg', bodyFat:0.225 }).result, 'success');
  assert.deepEqual(row.slice(1), [71,22.5,26,80,...formulas]);
  assert.deepEqual(table.data[2], []);
  const read = api.post({action:'fitness', key:props.ADAM_FITNESS_READ_KEY, from:day,to:day,sections:['body']});
  assert.equal(read.data.body.length, 1);
  assert.equal(read.data.body[0]['日期'],day);
  assert.equal(read.data.body[0]['體脂率 (%)'],22.5);
  assert.equal(read.data.body[0]['體重 (kg)'],71);
  table.data[2] = [day];
  assert.equal(post().error,'duplicate_date');
  assert.equal(row[1],71);
  table.data[2] = [];
  row[1] = '=1+1';
  assert.equal(post().error, 'formula_conflict');
  assert.equal(row[1], '=1+1');
  row[1] = 71;
  ctx.todayIso_ = () => '2024-03-01';
  table.maxRows = 2;
  assert.equal(post({date:ctx.todayIso_()}).error,'sheet_full');
  table.maxRows = 1000;
  ctx.SpreadsheetApp.flush = () => { throw new Error(req.key); };
  assert.deepEqual(post({date:ctx.todayIso_()}), {result:'error', error:'unavailable'});
  assert.equal(events.at(-1), 'release');
  ctx.SpreadsheetApp.flush = () => {};
  assert.equal(post({date:ctx.todayIso_()}).result,'success');
  assert.equal(table.data[2][1],70.5);
  assert.deepEqual(table.data[3], []);
  assert.deepEqual(Object.keys(sheets), ['工作表1','身體組成']);
  console.log('body sync ok');
}

// 恢復資料只接受當天的三項彙總值，缺項不能清掉舊值。
{
  const api = loadGas();
  const {ctx} = api;
  const secret = () => require('crypto').randomBytes(32).toString('hex');
  const props = {ADAM_FITNESS_READ_KEY:secret(), ADAM_BODY_WRITE_KEY:secret()};
  ctx.PropertiesService = { getScriptProperties: () => ({getProperty:k=>props[k]}) };
  const day = '2024-02-29';
  ctx.todayIso_ = () => day;
  const key = secret();
  const post = changes => api.post({action:'recovery', date:day, key, ...changes});
  assert.equal(post().error, 'unauthorized');
  for (const other of Object.values(props)) {
    props.ADAM_RECOVERY_WRITE_KEY = other;
    assert.equal(post({key:other}).error, 'unauthorized');
  }
  props.ADAM_RECOVERY_WRITE_KEY = key;
  assert.equal(post({key:props.ADAM_BODY_WRITE_KEY}).error, 'unauthorized');
  assert.equal(post({action:'fitness'}).error, 'unauthorized');
  assert.equal(post({action:'body'}).error, 'unauthorized');
  assert.equal(post({sleepMinutes:' ',hrv:null}).result, 'skipped');
  assert.equal(post({other:10}).error, 'invalid_request');
  for (const date of ['2024-02-28','2024-03-01',null]) assert.equal(post({date}).error,'invalid_date');
  for (const hrv of [0,-1,2001,[],true,'=1+1','42 ms']) assert.equal(post({hrv}).field,'hrv');
  assert.equal(post({sleepMinutes:1500}).field,'sleepMinutes');
  assert.equal(post({restingHR:301}).field,'restingHR');
  assert.equal(post({hrv:52}).error,'missing_sheet');
  const t = ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('健康數據');
  const header = ctx.fitnessSchema_().health[1];
  t.data = [['wrong']];
  assert.equal(post({hrv:52}).error,'schema');
  t.data = [header];
  assert.deepEqual(post({date:' '+day+' ',sleepMinutes:'420',restingHR:'62.7'}),{result:'success',date:day});
  t.data[1][4] = 300;
  t.data[1][10] = '=1+1';
  const origLock = ctx.LockService.getScriptLock;
  ctx.LockService.getScriptLock = () => ({waitLock(){throw Error('busy');}});
  assert.equal(post({hrv:52}).error,'unavailable');
  ctx.LockService.getScriptLock = origLock;
  for (let i=0;i<2;i++) assert.equal(post({sleepMinutes:'',hrv:'52.123'}).result,'success');
  assert.equal(t.data.length,2);
  assert.deepEqual(t.data[1].slice(1,5),[420,62.7,52.12,300]);
  assert.equal(t.data[1][10],'=1+1');
  const read = api.post({action:'fitness',key:props.ADAM_FITNESS_READ_KEY,from:day,to:day,sections:['health']});
  assert.equal(read.data.health.length,1);
  const item=read.data.health[0];
  assert.deepEqual(header.slice(0,4).map(k=>item[k]),[day,420,62.7,52.12]);
  t.data.push([day]);
  assert.equal(post({hrv:55}).error,'duplicate_date');
  t.data=[header,[day,'=SUM(3)']];
  assert.equal(post({hrv:55}).error,'formula_conflict');
  t.data=[header,['2024-02-28']];
  t.maxRows=2;
  assert.equal(post({hrv:55}).error,'sheet_full');
  console.log('recovery sync ok');
}

// 以模擬的 J、N 欄驗證訓練網站、單格補寫與 Adam OS 的唯讀格式。
{
  const api = loadGas();
  api.get({});
  const menu = api.sheets['菜單'].data;
  const date = '2026-12-20';
  for (const [i, value] of [90, 137, '', 0, -1, 'abc', true].entries()) {
    menu.push([date, 'Day A', i+1, '器械側平舉', 3, 10, 20, 'kg', '', value]);
  }
  api.forgetCache();
  const items = api.get({date}).items;
  assert.deepStrictEqual(items.map(m => m.rest), [90,137,null,null,null,null,null]);
  assert.deepStrictEqual(T.buildCards(items).map(c => c.rest), [90,137,75,75,75,75,75]);
  const log = api.sheets['紀錄'].data;
  const field = '實際組間休息（秒）';
  log[0].push('RIR', field, '其他公式');
  const record = {...set, date, id:'rest-case', exercise:'器械側平舉'};
  const op = {op:'rest', id:record.id, date, exercise:record.exercise, seconds:105};
  const send = change => api.post({...op,...change}).done[0];
  assert.ok(send().error);
  assert.equal(log.length, 1);
  api.post({...record,id:'another'});
  api.post(record);
  log[2].push(2,'','=A3');
  const before = JSON.stringify(log);
  for (const change of [{seconds:-1},{seconds:1.5},{seconds:null},{date:'2026-12-21'},{exercise:'其他'}]) {
    assert.ok(send(change).error);
  }
  assert.equal(JSON.stringify(log),before);
  log[2][13]='=A1';
  assert.ok(send().error);
  assert.equal(log[2][13],'=A1');
  log[2][13]='';
  log.push(log[2].slice());
  assert.ok(send().error);
  log.pop();
  assert.equal(send().op, 'rest');
  assert.equal(send().op, 'rest');
  assert.ok(send({seconds:70}).error);
  const expected = JSON.parse(before);
  expected[2][13]=105;
  assert.deepStrictEqual(log,expected);
  api.post({...record, note:'更新'});
  assert.deepStrictEqual(log[2].slice(12), [2,105,'=A3']);
  const key = require('crypto').randomBytes(32).toString('hex');
  api.ctx.PropertiesService = { getScriptProperties:()=>({getProperty:()=>key}) };
  const read = () => api.post({action:'fitness', from:date, to:date, key, sections:['records']});
  assert.deepStrictEqual(read().data.records.map(r => r[field]), [null,105]);
  const another = {...record,id:'new'};
  assert.deepStrictEqual(api.post({ops:[another,{...op,id:'new',seconds:70}]}).done.map(o=>o.op), ['log','rest']);
  assert.equal(read().data.records[2][field],70);
  api.post({op:'delete',id:record.id});
  assert.ok(send().error);
  assert.equal(log.length,3);
  assert.equal(send({id:'another',seconds:0}).op,'rest');
  assert.deepStrictEqual(read().data.records.map(r=>r[field]),[0,70]);
  log[0][13]='其他欄位';
  assert.ok(send({id:'new'}).error);
  console.log('rest sync ok');
}
