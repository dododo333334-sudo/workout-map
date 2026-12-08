/**
 * 健身紀錄 workout-log｜Google 試算表後端（Apps Script 網頁應用程式）
 * 「菜單」：Luna 寫每次的訓練菜單（一列一個動作）。
 * 「紀錄」：網頁每完成一組就寫一列。
 * 「說明」：給 Luna 看的填寫說明。
 * 網頁 workout-map 的「今日訓練」分頁用 GET 讀菜單、用 text/plain POST 寫紀錄（避開 CORS 預檢）。
 */
var MENU_SHEET = '菜單';
var LOG_SHEET = '紀錄';
var HELP_SHEET = '說明';
var MENU_HEAD = ['日期', '課表', '順序', '動作', '組數', '目標次數', '建議重量', '單位', '單邊', '休息秒數', '備註'];
var LOG_HEAD = ['時間戳', '日期', '課表', '動作', '組次', '重量', '單位', '次數', '備註', 'ID'];
var TZ = 'Asia/Taipei';

// 初始菜單：照 workout-map 最近一次實際用的機器和重量；Luna 之後直接改或往下加。
var SEED_MENU = [
  ['2026-12-08', 'Day B', 1, '坐姿腿彎舉', 3, '10–12', 27.5, 'kg', '', 90, ''],
  ['2026-12-08', 'Day B', 2, '划船（公斤機）', 3, '8–10', 35, 'kg', '', 120, ''],
  ['2026-12-08', 'Day B', 3, '插銷式上斜胸推', 3, '10–12', 15, 'lb', '', 120, ''],
  ['2026-12-08', 'Day B', 4, '反向飛鳥（第二台）', 3, '12–15', 18, 'kg', '', 60, ''],
  ['2026-12-08', 'Day B', 5, 'Cable 二頭彎舉（繩索）', 2, '12', 7.5, 'lb', '', 60, ''],
  ['2026-12-08', 'Day B', 6, '髖外展機', 2, '15', 35, 'lb', '', 60, ''],
  ['2026-12-14', 'Day A', 1, '腿推機', 3, '8–10', 270, 'lb', '', 120, ''],
  ['2026-12-14', 'Day A', 2, '坐姿器械胸推（掛槓片）', 3, '8–10', 35, 'lb', '是', 120, ''],
  ['2026-12-14', 'Day A', 3, '寬握 Cable 下拉', 3, '10', 35, 'lb', '', 90, ''],
  ['2026-12-14', 'Day A', 4, '站立式側平舉機（插銷）', 3, '12–15', 15, 'lb', '', 60, ''],
  ['2026-12-14', 'Day A', 5, 'Cable 三頭下壓', 2, '12', 12.5, 'lb', '', 60, '']
];

var HELP_ROWS = [
  ['給 Luna：怎麼寫菜單'],
  ['1. 到「菜單」分頁，在最後一列下面新增，一列一個動作。舊的菜單不用刪，網頁會依日期挑。'],
  ['2. 日期：計畫哪天練，格式 2026-12-10。同一天的所有動作日期要一樣。日期空白的列網頁會略過（可當範本）。'],
  ['3. 課表：Day A、Day B、Day C 或自訂名稱，例如「全身」。'],
  ['4. 順序：1、2、3…，網頁照這個排。'],
  ['5. 動作：用跟網頁訓練紀錄一模一樣的機器名稱（例如「坐姿器械胸推（掛槓片）」「寬握 Cable 下拉」），網頁才會對到「上次」的成績。換機器就換名字。'],
  ['6. 組數：數字，例如 3。'],
  ['7. 目標次數：例如 8–10 或 12。網頁會用第一個數字當預設次數。'],
  ['8. 建議重量：數字，例如 35。不確定可以空白，網頁會改用上次的重量。'],
  ['9. 單位：lb 或 kg。同一台機器一直用同一個單位。'],
  ['10. 單邊：兩邊各掛這個重量（掛槓片）寫「是」，其他空白。'],
  ['11. 休息秒數：組間休息倒數，例如複合動作 120、單關節 60–90。空白就用 90。'],
  ['12. 備註：給 Adam 的提醒，例如「最後一組力竭」。'],
  [''],
  ['「紀錄」分頁是網頁自動寫的，一列一組。Luna 安排下一次時可以直接讀這裡的實際重量和次數。請不要手動改「ID」欄。'],
  ['網頁：https://dododo333334-sudo.github.io/workout-map/#today']
];

function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheets_(ss);
  return '健身紀錄已設定好';
}

function ensureSheets_(ss) {
  var menu = ss.getSheetByName(MENU_SHEET);
  if (!menu) {
    menu = ss.insertSheet(MENU_SHEET);
    menu.getRange(1, 1, 1, MENU_HEAD.length).setValues([MENU_HEAD]);
    menu.getRange(2, 1, 1000, 1).setNumberFormat('@');
    menu.getRange(2, 6, 1000, 1).setNumberFormat('@');
    menu.getRange(2, 1, SEED_MENU.length, MENU_HEAD.length).setValues(SEED_MENU);
    menu.setFrozenRows(1);
  }
  var log = ss.getSheetByName(LOG_SHEET);
  if (!log) {
    log = ss.insertSheet(LOG_SHEET);
    log.getRange(1, 1, 1, LOG_HEAD.length).setValues([LOG_HEAD]);
    log.getRange(2, 1, 5000, 2).setNumberFormat('@');
    log.setFrozenRows(1);
  }
  var help = ss.getSheetByName(HELP_SHEET);
  if (!help) {
    help = ss.insertSheet(HELP_SHEET);
    help.getRange(1, 1, HELP_ROWS.length, 1).setValues(HELP_ROWS);
  }
  var blank = ss.getSheetByName('工作表1') || ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
  return { menu: menu, log: log };
}

function doGet(e) {
  try {
    var p = (e && e.parameter) || {};
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ensureSheets_(ss);
    var today = p.today && isIso_(p.today) ? p.today : todayIso_();
    var menu = readMenu_(sh.menu);
    var records = readLog_(sh.log);
    if (p.action === 'records') return json_({ result: 'success', records: records });
    var dates = menuDates_(menu);
    if (p.action === 'dates') return json_({ result: 'success', dates: dates, today: today });
    var date = p.date && isIso_(p.date) ? p.date : pickDate_(dates, today);
    var items = menu.filter(function (m) { return m.date === date; });
    items.sort(function (a, b) { return a.order - b.order; });
    var names = items.map(function (m) { return m.exercise; });
    return json_({
      result: 'success', today: today, date: date, dates: dates, items: items,
      logged: records.filter(function (r) { return r.date === date; }),
      last: lastResults_(records, names, date)
    });
  } catch (err) {
    return json_({ result: 'error', error: '讀取失敗：' + err.message });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (err) {
    return json_({ result: 'error', error: '太多人同時寫入，請稍後再試。' });
  }
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var ops = Array.isArray(body.ops) ? body.ops : [body];
    var sh = ensureSheets_(SpreadsheetApp.getActiveSpreadsheet());
    var done = [];
    ops.forEach(function (op) {
      try {
        done.push(applyOp_(sh.log, op));
      } catch (err) {
        done.push({ id: op && op.id, error: err.message });
      }
    });
    return json_({ result: 'success', done: done });
  } catch (err) {
    return json_({ result: 'error', error: '寫入失敗：' + err.message });
  } finally {
    lock.releaseLock();
  }
}

function applyOp_(log, op) {
  if (!op || !op.id) throw new Error('缺少 id');
  var row = findRowById_(log, String(op.id));
  if (op.op === 'delete') {
    if (row) log.deleteRow(row);
    return { id: op.id, op: 'delete', found: !!row };
  }
  if (op.op !== 'log') throw new Error('不認得的動作：' + op.op);
  if (!isIso_(op.date)) throw new Error('日期格式不對');
  if (!op.exercise) throw new Error('缺少動作名稱');
  var reps = Number(op.reps), weight = op.weight === '' || op.weight == null ? '' : Number(op.weight);
  if (!(reps > 0)) throw new Error('次數要大於 0');
  if (weight !== '' && !isFinite(weight)) throw new Error('重量不是數字');
  var values = [[
    stamp_(op.at ? new Date(op.at) : new Date()), op.date, op.day || '', op.exercise, Number(op.set) || 1,
    weight, op.unit === 'kg' ? 'kg' : 'lb', reps, op.note || '', String(op.id)
  ]];
  if (row) {
    values[0][0] = log.getRange(row, 1, 1, 1).getValues()[0][0];
    log.getRange(row, 1, 1, LOG_HEAD.length).setValues(values);
  } else {
    log.getRange(log.getLastRow() + 1, 1, 1, LOG_HEAD.length).setValues(values);
  }
  return { id: op.id, op: 'log', updated: !!row };
}

function findRowById_(log, id) {
  var n = log.getLastRow() - 1;
  if (n < 1) return 0;
  var ids = log.getRange(2, LOG_HEAD.length, n, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === id) return i + 2;
  return 0;
}

function readMenu_(sheet) {
  var n = sheet.getLastRow() - 1;
  if (n < 1) return [];
  return sheet.getRange(2, 1, n, MENU_HEAD.length).getValues().map(function (r, i) {
    return {
      date: isoOf_(r[0]), day: String(r[1]).trim(), order: Number(r[2]) || i + 1, exercise: String(r[3]).trim(),
      sets: Math.max(1, Math.min(10, Math.round(Number(r[4]) || 3))), reps: String(r[5]).trim(),
      weight: r[6] === '' ? null : Number(r[6]), unit: String(r[7]).trim().toLowerCase() === 'kg' ? 'kg' : 'lb',
      perSide: /^(是|y|yes|true|單邊)$/i.test(String(r[8]).trim()),
      rest: Number(r[9]) > 0 ? Math.round(Number(r[9])) : 90, note: String(r[10]).trim()
    };
  }).filter(function (m) { return m.date && m.exercise; });
}

function readLog_(sheet) {
  var n = sheet.getLastRow() - 1;
  if (n < 1) return [];
  return sheet.getRange(2, 1, n, LOG_HEAD.length).getValues().map(function (r) {
    return {
      at: String(r[0]), date: isoOf_(r[1]), day: String(r[2]), exercise: String(r[3]), set: Number(r[4]) || 1,
      weight: r[5] === '' ? null : Number(r[5]), unit: String(r[6]) === 'kg' ? 'kg' : 'lb', reps: Number(r[7]) || 0,
      note: String(r[8]), id: String(r[9])
    };
  }).filter(function (r) { return r.date && r.exercise && r.id; });
}

function menuDates_(menu) {
  var seen = {};
  menu.forEach(function (m) { if (!seen[m.date]) seen[m.date] = m.day; });
  return Object.keys(seen).sort().map(function (d) { return { date: d, day: seen[d] }; });
}

// 有今天的菜單就用今天；否則用最近的下一次；都沒有就用最近一次過去的。
function pickDate_(dates, today) {
  var list = dates.map(function (d) { return d.date; });
  if (list.indexOf(today) >= 0) return today;
  var next = list.filter(function (d) { return d > today; })[0];
  if (next) return next;
  return list.length ? list[list.length - 1] : today;
}

function lastResults_(records, names, beforeDate) {
  var out = {};
  names.forEach(function (name) {
    var past = records.filter(function (r) { return r.exercise === name && r.date < beforeDate; });
    if (!past.length) return;
    var last = past.reduce(function (a, r) { return r.date > a ? r.date : a; }, '');
    out[name] = {
      date: last,
      sets: past.filter(function (r) { return r.date === last; })
        .sort(function (a, b) { return a.set - b.set; })
        .map(function (r) { return { set: r.set, weight: r.weight, unit: r.unit, reps: r.reps }; })
    };
  });
  return out;
}

function isIso_(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
function isoOf_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  var s = String(v).trim().replace(/\//g, '-');
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : '';
}
function todayIso_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function stamp_(d) { return Utilities.formatDate(isNaN(d.getTime()) ? new Date() : d, TZ, 'yyyy-MM-dd HH:mm:ss'); }
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
