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
// 「步數」：iPhone「捷徑」自動化定時把 Apple 健康的今日步數 POST 進來，一天一列。
var STEPS_SHEET = '步數';
var STEPS_HEAD = ['日期', '步數', '更新時間'];
var MENU_HEAD = ['日期', '課表', '順序', '動作', '組數', '目標次數', '建議重量', '單位', '每邊', '休息秒數', '備註'];
// 前 8 欄給人看；時間戳、備註、ID 放後面，ID 用來修改或撤銷同一組。
// 「實際順序」加在最後，舊表補欄時不會把既有欄位往右推。
var LOG_HEAD = ['日期', '課表', '動作', '第幾組', '重量', '單位', '每邊', '次數', '時間戳', '備註', 'ID', '實際順序'];
var ORDER_HELP = '「紀錄」的「實際順序」由網頁自動寫入：1 是 Adam 這天第一個開始做的動作，2 是第二個（同一動作每一組相同）。跟「菜單」的建議順序不一定一樣，可以用來判斷實際訓練順序和強度。舊紀錄沒有這欄也沒關係，請不要改它。';
var TZ = 'Asia/Taipei';
// 試算表讀取快取約 5 分鐘。單鍵上限 100KB，太大就切塊；再大就略過，改每次讀表。
// 菜單和紀錄分開放。記一組、刪除、撤銷、復原都會把兩份暫存清掉。
// 沒有人寫入時，Luna／Adam 直接改試算表，最久要等這段時間才會出現在網頁上。
var CACHE_TTL_SEC = 300;
var CACHE_GEN_TTL_SEC = 21600;
var CACHE_CHUNK_CHARS = 30000;
var CACHE_MAX_CHUNKS = 8;
var CACHE_MAX_BYTES = 90000;
var MENU_RANGE_MAX = 14;

// 初始菜單：照 workout-map 最近一次實際用的機器和重量；Luna 之後直接改或往下加。
var SEED_MENU = [
  ['2026-12-08', 'Day B', 1, '坐姿腿彎舉', 3, '10-12', 27.5, 'kg', '否', 75, ''],
  ['2026-12-08', 'Day B', 2, '划船（公斤機）', 3, '8-10', 35, 'kg', '否', 120, ''],
  ['2026-12-08', 'Day B', 3, '插銷式上斜胸推', 3, '10-12', 15, 'lb', '否', 120, ''],
  ['2026-12-08', 'Day B', 4, '反向飛鳥（第二台）', 3, '12-15', 18, 'kg', '否', 75, ''],
  ['2026-12-08', 'Day B', 5, 'Cable 二頭彎舉（繩索）', 2, '12', 7.5, 'lb', '否', 75, ''],
  ['2026-12-08', 'Day B', 6, '髖外展機', 2, '15', 35, 'lb', '否', 75, ''],
  ['2026-12-14', 'Day A', 1, '腿推機', 3, '8-10', 270, 'lb', '否', 120, ''],
  ['2026-12-14', 'Day A', 2, '坐姿器械胸推（掛槓片）', 3, '8-10', 35, 'lb', '是', 165, ''],
  ['2026-12-14', 'Day A', 3, '寬握 Cable 下拉', 3, '10', 35, 'lb', '否', 120, ''],
  ['2026-12-14', 'Day A', 4, '站立式側平舉機（插銷）', 3, '12-15', 15, 'lb', '否', 75, ''],
  ['2026-12-14', 'Day A', 5, 'Cable 三頭下壓', 2, '12', 12.5, 'lb', '否', 75, '']
];

var HELP_ROWS = [
  ['給 Luna：怎麼寫菜單'],
  ['1. 到「菜單」分頁，在最後一列下面新增，一列一個動作。舊菜單不用刪，網頁會依日期挑。欄位用第一列的標題對應，順序可以換，但標題文字請照下面寫。'],
  ['2. 日期：計畫哪天練，格式 2026-12-10。同一天的動作日期要一樣。日期空白的列網頁會略過。'],
  ['3. 課表：Day A、Day B、Day C 或自訂名稱，例如「全身」。'],
  ['4. 順序：1、2、3…，只是建議順序。Adam 可以照任何順序做，也可以臨時換機器或加動作。他實際先做哪個，會記在「紀錄」的「實際順序」。'],
  ['5. 動作：用網頁訓練紀錄裡一模一樣的機器名稱，例如「划船（公斤機）」「寬握 Cable 下拉」。不同機器分開寫，網頁才對得到「上次」的成績。'],
  ['6. 組數：數字，例如 3。'],
  ['7. 目標次數：文字，例如 10-12 或 12，網頁照原樣顯示，預設次數用第一個數字。'],
  ['8. 建議重量：照機器上的數字寫，例如 45，不要換算。空白的話網頁用上次的重量。'],
  ['9. 單位：kg 或 lb，跟機器一樣。'],
  ['10. 每邊：掛槓片、兩邊各掛這個重量寫「是」，否則寫「否」或空白。網頁會顯示「45 lb 每邊」。'],
  ['11. 休息秒數：優先使用本欄正整數秒數。未填或無效時依動作套用 165、120 或 75 秒，其他動作 90 秒。'],
  ['12. 備註：給 Adam 的提醒。'],
  [''],
  ['「紀錄」分頁由網頁自動寫入，一列一組，記的是 Adam 實際做的動作、重量、單位和次數（包含臨時換的機器）。log.js 的舊紀錄也已搬進來（ID 開頭是 legacy-）。請不要改「ID」欄。'],
  [ORDER_HELP],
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
    var mr = menu.getMaxRows() - 1;
    menu.getRange(2, 1, mr, 1).setNumberFormat('@');
    menu.getRange(2, 6, mr, 1).setNumberFormat('@');
    menu.getRange(2, 9, mr, 1).setNumberFormat('@');
    menu.getRange(2, 1, SEED_MENU.length, MENU_HEAD.length).setValues(SEED_MENU);
    menu.setFrozenRows(1);
  }
  var log = ss.getSheetByName(LOG_SHEET);
  if (!log) {
    log = ss.insertSheet(LOG_SHEET);
    log.getRange(1, 1, 1, LOG_HEAD.length).setValues([LOG_HEAD]);
    var lr = log.getMaxRows() - 1;
    log.getRange(2, 1, lr, 1).setNumberFormat('@');
    log.getRange(2, 9, lr, 1).setNumberFormat('@');
    log.setFrozenRows(1);
  }
  ensureSteps_(ss);
  ensureHelp_(ss);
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
    var loaded = loadSheetsCached_(sh);
    var menu = loaded.menu;
    var records = loaded.records;
    if (p.action === 'records') return json_({ result: 'success', records: records });
    var dates = menuDates_(menu);
    if (p.action === 'dates') return json_({ result: 'success', dates: dates, today: today });
    // 'menu'（或沒有 action）就是讀當天菜單；其他 action 一律明確報錯，不要靜靜回菜單。
    // train.js 用的 action 都要在這裡出現，scripts/checks/actions.js 會對照，少了就讓 check.sh 失敗。
    var steps = loadStepsCached_(ss);
    if (p.action === 'menu' || !p.action) return json_(menuResponse_(menu, records, dates, today, p, steps));
    if (p.action === 'menuRange') return json_(menuRangeResponse_(menu, records, dates, today, p, steps));
    return json_({ result: 'error', error: '不認得的動作：' + p.action });
  } catch (err) {
    return json_({ result: 'error', error: '讀取失敗：' + err.message });
  }
}

// 讀當天菜單：挑日期、列出該天動作、當天已記的組、上次成績。
function menuResponse_(menu, records, dates, today, p, steps) {
  var date = p.date && isIso_(p.date) ? p.date : pickDate_(dates, today);
  var items = menu.filter(function (m) { return m.date === date; });
  items.sort(function (a, b) { return a.order - b.order; });
  var names = items.map(function (m) { return m.exercise; });
  return {
    result: 'success', today: today, date: date, dates: dates, items: items,
    logged: records.filter(function (r) { return r.date === date; }),
    last: lastResults_(records, names, date),
    // 這天的步數 { count, updatedAt }；還沒同步就是 null。
    steps: stepsFor_(steps, date)
  };
}

// 一次讀一段日期的菜單。每一天的形狀跟 action=menu 一樣，舊的 menu 回應不變。
// 含頭尾最多 MENU_RANGE_MAX 天，避免一次把整本紀錄算太久。
function menuRangeResponse_(menu, records, dates, today, p, steps) {
  if (!isRealIso_(p.from) || !isRealIso_(p.to)) return { result: 'error', error: '日期格式不對' };
  if (p.from > p.to) return { result: 'error', error: '結束日期要比開始日期晚' };
  var days = inclusiveDays_(p.from, p.to);
  if (days > MENU_RANGE_MAX) return { result: 'error', error: '一次最多讀 ' + MENU_RANGE_MAX + ' 天' };
  var menus = {};
  var cursor = p.from;
  while (cursor <= p.to) {
    menus[cursor] = menuResponse_(menu, records, dates, today, { date: cursor }, steps);
    cursor = shiftIso_(cursor, 1);
    if (Object.keys(menus).length > MENU_RANGE_MAX) break;
  }
  return { result: 'success', today: today, from: p.from, to: p.to, dates: dates, menus: menus };
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ result: 'error', error: '無效的 JSON' });
  }
  if (body && body.action === 'fitness') return fitnessRead_(body);
  if (body && body.action === 'recovery') return recoverySync_(body);
  if (body && body.action === 'body') return bodySync_(body);

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (err) {
    return json_({ result: 'error', error: '太多人同時寫入，請稍後再試。' });
  }
  try {
    // iPhone「捷徑」同步步數：{ action: 'steps', steps: 8420, date?: 'YYYY-MM-DD' }
    if (body && !Array.isArray(body) && body.action === 'steps') return json_(writeSteps_(body));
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
    // 記一組、改一組、撤銷、刪掉之後把後面組號往前補，都走這裡。
    // 寫完就清掉菜單和紀錄的暫存，下一筆讀取才不會拿回舊的。
    invalidateReadCache_();
    return json_({ result: 'success', done: done });
  } catch (err) {
    return json_({ result: 'error', error: '寫入失敗：' + err.message });
  } finally {
    lock.releaseLock();
  }
}

// 捷徑只同步當天的體重和體脂率。驗證與訓練、步數、唯讀查詢完全分開。
function bodySync_(body) {
  var locked = false, lock;
  try {
    var props = PropertiesService.getScriptProperties();
    var key = props.getProperty('ADAM_BODY_WRITE_KEY');
    if (!key || !/^[!-~]{24,128}$/.test(key) || body.key !== key ||
        key === props.getProperty('ADAM_FITNESS_READ_KEY')) {
      return json_({ result: 'error', error: 'unauthorized' });
    }
    var fields = ['action', 'key', 'date', 'weight', 'bodyFat'];
    if (Object.keys(body).some(function (k) { return fields.indexOf(k) < 0; })) {
      return json_({ result: 'error', error: 'invalid_request' });
    }
    if ([body.weight, body.bodyFat].some(function (v) {
      return v == null || (typeof v === 'string' && !v.trim());
    })) return json_({ result: 'skipped', reason: 'missing_measurement' });

    var weight = bodyNumber_(body.weight, false);
    var pct = bodyNumber_(body.bodyFat, true);
    if (!isRealIso_(body.date) || body.date !== todayIso_() ||
        !(weight > 0 && weight <= 500) || !(pct >= 1 && pct < 100)) {
      return json_({ result: 'error', error: 'invalid_measurement' });
    }
    lock = LockService.getScriptLock();
    lock.waitLock(20000);
    locked = true;
    return json_(saveBody_(body.date, weight, pct));
  } catch (err) {
    // 錯誤訊息不帶試算表內容、請求或金鑰。
    return json_({ result: 'error', error: 'unavailable' });
  } finally {
    if (locked) lock.releaseLock();
  }
}

function bodyNumber_(raw, fat) {
  if (typeof raw !== 'number' && typeof raw !== 'string') return NaN;
  var text = String(raw).trim();
  var pattern = fat ? /^(\d+(?:\.\d+)?)\s*([%％])?$/ :
    /^(\d+(?:\.\d+)?)\s*(?:kg|公斤|千克)?$/i;
  var match = pattern.exec(text);
  if (!match) return NaN;
  var value = Number(match[1]);
  // 捷徑可能送出 0.23 或 23%。表格公式採用百分點 23。
  if (fat && !match[2] && value < 1) value *= 100;
  return Math.round(value * 100) / 100;
}

function saveBody_(date, weight, pct) {
  var spec = fitnessSchema_().body;
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(spec[0]);
  if (!sheet || !sheet.getLastRow()) return { result: 'error', error: 'missing_sheet' };
  var headers = sheet.getRange(1, 1, 1, spec[1].length).getValues()[0];
  if (spec[1].some(function (h, i) { return headers[i] !== h; })) {
    return { result: 'error', error: 'schema' };
  }

  // F:I 是整欄公式，不能用工作表最後一列判斷應寫入的位置。
  var n = sheet.getLastRow() - 1;
  var rows = n ? sheet.getRange(2, 1, n, 5).getValues() : [];
  var target = 0, next = 2;
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    if (row.some(function (cell) { return cell !== '' && cell != null; })) next = i + 3;
    if (isoOf_(row[0]) !== date) continue;
    if (target) return { result: 'error', error: 'duplicate_date' };
    target = i + 2;
  }
  var index = target || next;
  if (index > sheet.getMaxRows()) return { result: 'error', error: 'sheet_full' };
  var range = sheet.getRange(index, 1, 1, 3);
  if (range.getFormulas()[0].some(Boolean)) return { result: 'error', error: 'formula_conflict' };
  // 真實日期讓七日平均公式可比較日期。只寫 A:C，不碰手填的骨骼肌量、腰圍與公式。
  var day = new Date(date + 'T00:00:00+08:00');
  range.setValues([[day, weight, pct]]);
  SpreadsheetApp.flush();
  var saved = range.getValues()[0];
  if (isoOf_(saved[0]) !== date || saved[1] !== weight || saved[2] !== pct) {
    return { result: 'error', error: 'verification_failed' };
  }
  return { result: 'success', date: date };
}

// 每日恢復指標可分次送達。只接受當日彙總值，不傳原始健康樣本。
function recoverySync_(body) {
  var lock, locked = false;
  try {
    var props = PropertiesService.getScriptProperties();
    var key = props.getProperty('ADAM_RECOVERY_WRITE_KEY');
    if (!key || !/^[!-~]{24,128}$/.test(key) || body.key !== key ||
        key === props.getProperty('ADAM_FITNESS_READ_KEY') ||
        key === props.getProperty('ADAM_BODY_WRITE_KEY')) {
      return json_({ result: 'error', error: 'unauthorized' });
    }
    var names = ['sleepMinutes', 'restingHR', 'hrv'];
    var allowed = ['action', 'key', 'date'].concat(names);
    if (Object.keys(body).some(function (k) { return allowed.indexOf(k) < 0; })) {
      return json_({ result: 'error', error: 'invalid_request' });
    }
    var date = typeof body.date === 'string' ? body.date.trim() : '';
    if (!isRealIso_(date) || date !== todayIso_()) {
      return json_({ result: 'error', error: 'invalid_date' });
    }
    var metrics = [], limits = [1440, 300, 2000];
    for (var i = 0; i < names.length; i++) {
      var v = body[names[i]];
      if (v == null || (typeof v === 'string' && !v.trim())) {
        metrics.push(null);
        continue;
      }
      var n = Math.round(Number(v) * 100) / 100;
      if ((typeof v !== 'number' && typeof v !== 'string') ||
          !/^\d+(?:\.\d+)?$/.test(String(v).trim()) || !(n > 0 && n <= limits[i])) {
        return json_({ result: 'error', error: 'invalid_measurement', field: names[i] });
      }
      metrics.push(n);
    }
    if (!metrics.some(Boolean)) return json_({ result: 'skipped', reason: 'missing_measurement' });
    lock = LockService.getScriptLock();
    lock.waitLock(20000);
    locked = true;
    return json_(saveRecovery_(date, metrics));
  } catch (err) {
    return json_({ result: 'error', error: 'unavailable' });
  } finally {
    if (locked) lock.releaseLock();
  }
}

function saveRecovery_(date, metrics) {
  var spec = fitnessSchema_().health;
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(spec[0]);
  if (!sheet || !sheet.getLastRow()) return { result: 'error', error: 'missing_sheet' };
  var width = spec[1].length;
  var headers = sheet.getRange(1, 1, 1, width).getValues()[0];
  if (spec[1].some(function (h, i) { return headers[i] !== h; })) {
    return { result: 'error', error: 'schema' };
  }
  var count = sheet.getLastRow() - 1;
  var rows = count ? sheet.getRange(2, 1, count, width).getValues() : [];
  var target = 0, next = 2;
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].some(function (v) { return v !== '' && v != null; })) next = i + 3;
    if (isoOf_(rows[i][0]) !== date) continue;
    if (target) return { result: 'error', error: 'duplicate_date' };
    target = i + 2;
  }
  if (!target && next > sheet.getMaxRows()) return { result: 'error', error: 'sheet_full' };
  var range = sheet.getRange(target || next, 1, 1, 4);
  if (range.getFormulas()[0].some(Boolean)) return { result: 'error', error: 'formula_conflict' };
  var row = range.getValues()[0];
  if (!target) row[0] = new Date(date + 'T00:00:00+08:00');
  metrics.forEach(function (v, j) { if (v != null) row[j + 1] = v; });
  // 不把既有自由文字當公式重寫。
  if (row.some(function (v) { return typeof v === 'string' && v.charAt(0) === '='; })) {
    return { result: 'error', error: 'formula_conflict' };
  }
  range.setValues([row]);
  SpreadsheetApp.flush();
  var saved = range.getValues()[0];
  if (isoOf_(saved[0]) !== date || metrics.some(function (v, j) {
    return v != null && saved[j + 1] !== v;
  })) return { result: 'error', error: 'verification_failed' };
  return { result: 'success', date: date };
}

// ---- 步數（iPhone 捷徑同步）----

function ensureSteps_(ss) {
  var sheet = ss.getSheetByName(STEPS_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(STEPS_SHEET);
    sheet.getRange(1, 1, 1, STEPS_HEAD.length).setValues([STEPS_HEAD]);
    var n = sheet.getMaxRows() - 1;
    sheet.getRange(2, 1, n, 1).setNumberFormat('@');
    sheet.getRange(2, 3, n, 1).setNumberFormat('@');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// 步數容錯：數字或字串（可含逗號、空白、小數，例如 "8,420.5"），四捨五入成非負整數；不行就回 null。
function parseSteps_(v) {
  var n;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string') {
    var t = v.replace(/[\s,\uFF0C\u00A0]/g, '');
    if (!/^\d+(\.\d+)?$/.test(t)) return null;
    n = Number(t);
  } else return null;
  if (!isFinite(n) || n < 0) return null;
  return Math.round(n);
}

function writeSteps_(body) {
  var steps = parseSteps_(body.steps);
  if (steps == null) return { ok: false, error: '步數不是有效的數字' };
  var date;
  if (body.date == null || String(body.date).trim() === '') date = todayIso_();
  else {
    date = isoOf_(String(body.date).trim());
    if (!isRealIso_(date)) return { ok: false, error: '日期格式不對，請用 YYYY-MM-DD' };
  }
  var updatedAt = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm');
  var sheet = ensureSteps_(SpreadsheetApp.getActiveSpreadsheet());
  sheet.getRange(2, 1, Math.max(sheet.getMaxRows() - 1, 1), 1).setNumberFormat('@');
  var n = sheet.getLastRow() - 1;
  var row = 0;
  if (n > 0) {
    var dates = sheet.getRange(2, 1, n, 1).getValues();
    for (var i = 0; i < dates.length; i++) {
      if (isoOf_(dates[i][0]) === date) { row = i + 2; break; }
    }
  }
  var target = row || sheet.getLastRow() + 1;
  if (target > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 100);
  sheet.getRange(target, 1, 1, 3).setValues([[date, steps, updatedAt]]);
  // 清掉讀取暫存（含步數），下一次 menu / menuRange 就讀得到新步數。
  invalidateReadCache_();
  return { ok: true, date: date, steps: steps, updatedAt: updatedAt };
}

// 回傳 { 'YYYY-MM-DD': { count, updatedAt } }。讀不到就當沒有步數，不影響菜單。
function readSteps_(ss) {
  var out = {};
  try {
    var sheet = ss.getSheetByName(STEPS_SHEET);
    if (!sheet) return out;
    var n = sheet.getLastRow() - 1;
    if (n < 1) return out;
    sheet.getRange(2, 1, n, 3).getValues().forEach(function (r) {
      var d = isoOf_(r[0]);
      var c = parseSteps_(typeof r[1] === 'number' ? r[1] : String(r[1]));
      if (!d || c == null || String(r[1]).trim() === '') return;
      var at = r[2] instanceof Date ? Utilities.formatDate(r[2], TZ, 'yyyy-MM-dd HH:mm') : String(r[2] || '').trim();
      out[d] = { count: c, updatedAt: at };
    });
  } catch (err) {}
  return out;
}

function loadStepsCached_(ss) {
  var pack = cacheRead_('steps');
  if (pack.hit) return pack.value;
  var steps = readSteps_(ss);
  cacheWrite_('steps', steps, pack.gen);
  return steps;
}

function stepsFor_(steps, date) {
  return steps && Object.prototype.hasOwnProperty.call(steps, date) ? steps[date] : null;
}

function ensureHelp_(ss) {
  var help = ss.getSheetByName(HELP_SHEET);
  if (!help) {
    help = ss.insertSheet(HELP_SHEET);
    help.getRange(1, 1, HELP_ROWS.length, 1).setValues(HELP_ROWS);
    return help;
  }
  var n = help.getLastRow();
  if (n < 1) {
    help.getRange(1, 1, HELP_ROWS.length, 1).setValues(HELP_ROWS);
    return help;
  }
  var blob = help.getRange(1, 1, n, 1).getValues().map(function (r) { return String(r[0] || ''); }).join('\n');
  if (blob.indexOf('實際順序') < 0) help.getRange(n + 1, 1).setValues([[ORDER_HELP]]);
  return help;
}

function logColumns_(log) {
  var names = headerIndex_(log).names.slice();
  while (names.length && !names[names.length - 1]) names.pop();
  var missing = [];
  LOG_HEAD.forEach(function (h) { if (names.indexOf(h) < 0) missing.push(h); });
  if (missing.length) {
    log.getRange(1, names.length + 1, 1, missing.length).setValues([missing]);
    missing.forEach(function (h) { names.push(h); });
  }
  var col = {};
  LOG_HEAD.forEach(function (h) { col[h] = names.indexOf(h); });
  col[REST_HEADER] = names.indexOf(REST_HEADER);
  if (names.indexOf('單邊') >= 0 && col['每邊'] < 0) col['每邊'] = names.indexOf('單邊');
  if (col['ID'] < 0 || col['動作'] < 0 || col['日期'] < 0) throw new Error('「紀錄」第一列要有「日期」「動作」「ID」欄');
  return { col: col, width: Math.max(names.length, 1) };
}

var REST_HEADER = '實際組間休息（秒）';

// 不新增列或欄。只允許對唯一、同日、同動作的組別寫入一次，斷線重送相同值可確認。
function applyRest_(log, op) {
  if (!Number.isSafeInteger(op.seconds) || op.seconds < 0 || !isRealIso_(op.date) ||
      !op.exercise || typeof op.id !== 'string' || /^legacy-/.test(op.id)) throw new Error('實休資料不符');
  var names = headerIndex_(log).names;
  function column(name) {
    var i = names.indexOf(name);
    if (i < 0 || i !== names.lastIndexOf(name)) throw new Error('請檢查紀錄欄位');
    return i;
  }
  var idCol = column('ID'), restCol = column(REST_HEADER);
  var count = log.getLastRow() - 1;
  var ids = count ? log.getRange(2, idCol + 1, count, 1).getValues() : [];
  var row = 0;
  ids.forEach(function (r, i) {
    if (String(r[0]) !== op.id) return;
    if (row) throw new Error('紀錄 ID 重複');
    row = i + 2;
  });
  if (!row) throw new Error('找不到對應組別');
  var values = log.getRange(row, 1, 1, names.length).getValues()[0];
  if (isoOf_(values[column('日期')]) !== op.date ||
      String(values[column('動作')]).trim() !== op.exercise) throw new Error('組別不符');
  var cell = log.getRange(row, restCol + 1);
  if (cell.getFormulas()[0][0]) throw new Error('實休欄已有公式');
  if (values[restCol] === '') cell.setValues([[op.seconds]]);
  else if (values[restCol] !== op.seconds) throw new Error('已有不同實休紀錄');
  return { id: op.id, op: 'rest' };
}

function applyOp_(log, op) {
  if (!op || !op.id) throw new Error('缺少 id');
  if (op.op === 'rest') return applyRest_(log, op);
  var lc = logColumns_(log);
  var row = findRowById_(log, String(op.id), lc.col['ID']);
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
  var line = row ? log.getRange(row, 1, 1, lc.width).getValues()[0] : [];
  while (line.length < lc.width) line.push('');
  var put = function (h, v) { if (lc.col[h] >= 0) line[lc.col[h]] = v; };
  put('日期', op.date);
  put('課表', op.day || '');
  put('動作', String(op.exercise).trim());
  put('第幾組', Number(op.set) || 1);
  put('重量', weight);
  put('單位', unitOf_(op.unit) || 'lb');
  put('每邊', op.perSide ? '是' : '否');
  put('次數', reps);
  if (!row) put('時間戳', stamp_(op.at ? new Date(op.at) : new Date()));
  put('備註', op.note || '');
  put('ID', String(op.id));
  // 舊版網頁不送 order：新列留白，更新時保留已經寫過的實際順序。
  if (op.order != null && op.order !== '') {
    var orderNum = Number(op.order);
    if (isFinite(orderNum) && orderNum > 0) put('實際順序', orderNum);
  }
  var target = row || log.getLastRow() + 1;
  if (target > log.getMaxRows()) {
    log.insertRowsAfter(log.getMaxRows(), 500);
    log.getRange(target, 1, 500, 1).setNumberFormat('@');
  }
  // 避免將外部文字當成試算表公式執行。
  line = line.map(function (v) {
    return typeof v === 'string' && /^\s*=/.test(v) ? "'" + v : v;
  });
  // 編輯備註或重排組號時，只寫既有訓練欄。保留實休、額外欄位與公式。
  var formulas = log.getRange(target, 1, 1, lc.width).getFormulas()[0];
  var owned = LOG_HEAD.map(function (name) { return lc.col[name]; });
  var start = -1;
  for (var i = 0; i <= lc.width; i++) {
    if (owned.indexOf(i) >= 0 && !formulas[i]) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      log.getRange(target, start + 1, 1, i - start).setValues([line.slice(start, i)]);
      start = -1;
    }
  }
  return { id: op.id, op: 'log', updated: !!row };
}

function findRowById_(log, id, idCol) {
  var n = log.getLastRow() - 1;
  if (n < 1) return 0;
  var ids = log.getRange(2, idCol + 1, n, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === id) return i + 2;
  return 0;
}

// 欄位用標題名稱對應，不看位置：Luna 之後加欄（例如 RPE、節奏、熱身組）或調換順序都不會壞。
// 認得的欄位轉成固定欄位；其他有標題、有填的欄位放進 extra，網頁會照標題原樣顯示。
var MENU_ALIASES = {
  date: ['日期'], day: ['課表'], order: ['順序'], exercise: ['動作'], sets: ['組數'], reps: ['目標次數', '次數'],
  weight: ['建議重量', '建議重量kg', '重量'], unit: ['單位'], perSide: ['每邊', '單邊'],
  rest: ['休息秒數', '休息'], note: ['備註']
};

function headerIndex_(sheet) {
  var lastCol = sheet.getLastColumn ? sheet.getLastColumn() : MENU_HEAD.length;
  if (lastCol < 1) return { cols: 0, names: [] };
  var names = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  return { cols: lastCol, names: names };
}

function menuColumns_(names) {
  var norm = function (h) { return h.replace(/[\s（）()]/g, '').toLowerCase(); };
  var map = {}, used = {};
  Object.keys(MENU_ALIASES).forEach(function (key) {
    var wanted = MENU_ALIASES[key].map(norm);
    for (var i = 0; i < names.length; i++) {
      if (!used[i] && names[i] && wanted.indexOf(norm(names[i])) >= 0) { map[key] = i; used[i] = true; break; }
    }
  });
  var extra = [];
  names.forEach(function (h, i) { if (h && !used[i]) extra.push({ name: h, index: i }); });
  return { map: map, extra: extra };
}

function readMenu_(sheet) {
  var n = sheet.getLastRow() - 1;
  if (n < 1) return [];
  var head = headerIndex_(sheet);
  var cols = menuColumns_(head.names);
  if (cols.map.date == null || cols.map.exercise == null) throw new Error('「菜單」第一列要有「日期」和「動作」欄');
  var cell = function (r, key) { var i = cols.map[key]; return i == null || r[i] == null ? '' : r[i]; };
  var text = function (v) { return v instanceof Date ? isoOf_(v) : String(v).trim(); };
  // 「10-12」被試算表當成日期時，還原成「月-日」那兩個數字。
  var repsText = function (v) { return v instanceof Date ? (v.getMonth() + 1) + '-' + v.getDate() : String(v).trim(); };
  return sheet.getRange(2, 1, n, head.cols).getValues().map(function (r, i) {
    var weight = cell(r, 'weight'), rest = cell(r, 'rest');
    var extra = [];
    cols.extra.forEach(function (c) {
      var v = text(r[c.index] == null ? '' : r[c.index]);
      if (v) extra.push({ name: c.name, value: v });
    });
    return {
      date: isoOf_(cell(r, 'date')), day: text(cell(r, 'day')), order: Number(cell(r, 'order')) || i + 1,
      exercise: text(cell(r, 'exercise')),
      sets: Math.max(1, Math.min(10, Math.round(Number(cell(r, 'sets')) || 3))), reps: repsText(cell(r, 'reps')),
      weight: weight === '' || !isFinite(Number(weight)) ? null : Number(weight),
      unit: unitOf_(text(cell(r, 'unit'))),
      perSide: yesNo_(text(cell(r, 'perSide'))),
      rest: (typeof rest === 'string' || typeof rest === 'number') &&
        Number.isSafeInteger(Number(rest)) && Number(rest) > 0 ? Number(rest) : null,
      note: text(cell(r, 'note')), extra: extra
    };
  }).filter(function (m) { return m.date && m.exercise; });
}

function readLog_(sheet) {
  var n = sheet.getLastRow() - 1;
  if (n < 1) return [];
  var lc = logColumns_(sheet);
  return sheet.getRange(2, 1, n, lc.width).getValues().map(function (r) {
    var get = function (h) { var i = lc.col[h]; return i >= 0 && r[i] != null ? r[i] : ''; };
    var w = get('重量');
    var orderRaw = get('實際順序');
    var orderNum = Number(orderRaw);
    return {
      date: isoOf_(get('日期')), day: String(get('課表')), exercise: String(get('動作')).trim(), set: Number(get('第幾組')) || 1,
      weight: w === '' || !isFinite(Number(w)) ? null : Number(w), unit: unitOf_(String(get('單位'))) || 'lb',
      perSide: yesNo_(String(get('每邊'))) === true, reps: Number(get('次數')) || 0,
      actualRest: get(REST_HEADER) === '' ? null : get(REST_HEADER),
      at: String(get('時間戳')), note: String(get('備註')), id: String(get('ID')),
      order: orderRaw === '' || !isFinite(orderNum) || !(orderNum > 0) ? null : orderNum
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
        .map(function (r) { return { set: r.set, weight: r.weight, unit: r.unit, perSide: r.perSide, reps: r.reps }; })
    };
  });
  return out;
}

function unitOf_(s) {
  var u = String(s || '').trim().toLowerCase();
  return u === 'kg' || u === '公斤' ? 'kg' : u === 'lb' || u === 'lbs' || u === '磅' ? 'lb' : '';
}
// 是 → true，否 → false，空白或看不懂 → null（網頁改用上次的設定）
function yesNo_(s) {
  var v = String(s || '').trim();
  if (/^(是|y|yes|true|每邊|單邊|v|✓)$/i.test(v)) return true;
  if (/^(否|n|no|false)$/i.test(v)) return false;
  return null;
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

function isRealIso_(s) {
  if (!isIso_(s)) return false;
  var p = s.split('-');
  var y = Number(p[0]), m = Number(p[1]), d = Number(p[2]);
  var dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function inclusiveDays_(from, to) {
  var a = utcDay_(from), b = utcDay_(to);
  return Math.round((b - a) / 86400000) + 1;
}

function utcDay_(iso) {
  var p = iso.split('-');
  return Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}

function shiftIso_(iso, days) {
  var dt = new Date(utcDay_(iso) + days * 86400000);
  var m = dt.getUTCMonth() + 1;
  var d = dt.getUTCDate();
  return dt.getUTCFullYear() + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2);
}

function scriptCache_() {
  return CacheService.getScriptCache();
}

function cacheGenKey_(kind) { return 'wm:v2:' + kind + ':gen'; }

function newCacheGen_() {
  return String(new Date().getTime()) + '-' + Math.floor(Math.random() * 1000000000);
}

// 沒有世代標記時用 '0'。這裡只讀、不寫回：讀取若把舊標記再存一次，會把剛剛清掉的暫存救活。
function cacheGen_(kind) {
  try {
    return scriptCache_().get(cacheGenKey_(kind)) || '0';
  } catch (err) {
    return '0';
  }
}

function invalidateReadCache_() {
  try {
    var cache = scriptCache_();
    ['log', 'menu', 'steps'].forEach(function (kind) {
      var key = cacheGenKey_(kind);
      var old = cache.get(key) || '0';
      cache.put(key, newCacheGen_(), CACHE_GEN_TTL_SEC);
      var base = cacheBase_(kind, old);
      var keys = [base + ':m'];
      for (var i = 0; i < CACHE_MAX_CHUNKS; i++) keys.push(base + ':' + i);
      try { cache.removeAll(keys); } catch (err) {}
    });
  } catch (err) {}
}

function cacheBase_(kind, gen) { return 'wm:v2:' + kind + ':' + gen; }

function cacheRead_(kind) {
  try {
    var cache = scriptCache_();
    var gen = cacheGen_(kind);
    var base = cacheBase_(kind, gen);
    var metaRaw = cache.get(base + ':m');
    if (!metaRaw) return { hit: false, gen: gen };
    var meta = JSON.parse(metaRaw);
    if (!meta || !(meta.n > 0) || meta.n > CACHE_MAX_CHUNKS) return { hit: false, gen: gen };
    var keys = [];
    for (var i = 0; i < meta.n; i++) keys.push(base + ':' + i);
    var got = cache.getAll(keys) || {};
    var parts = [];
    for (var j = 0; j < meta.n; j++) {
      var part = got[keys[j]];
      if (part == null || part === '') return { hit: false, gen: gen };
      parts.push(part);
    }
    var json = parts.join('');
    if (meta.len != null && json.length !== meta.len) return { hit: false, gen: gen };
    return { hit: true, gen: gen, value: JSON.parse(json) };
  } catch (err) {
    return { hit: false, gen: '0' };
  }
}

function utf8Bytes_(s) {
  var n = 0;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xD800 && c <= 0xDBFF) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

function chunkString_(s) {
  var size = CACHE_CHUNK_CHARS;
  var n = Math.ceil(s.length / size) || 1;
  if (n > CACHE_MAX_CHUNKS) return null;
  var out = [];
  for (var i = 0; i < n; i++) {
    var part = s.substring(i * size, (i + 1) * size);
    if (utf8Bytes_(part) > CACHE_MAX_BYTES) return null;
    out.push(part);
  }
  return out;
}

// genAtStart 是開始讀表時的世代。中間如果有人寫入，世代會變，這份舊資料就不能存進去。
function cacheWrite_(kind, value, genAtStart) {
  try {
    var cache = scriptCache_();
    if (cacheGen_(kind) !== genAtStart) return;
    var json = JSON.stringify(value);
    var chunks = chunkString_(json);
    if (!chunks) return;
    var base = cacheBase_(kind, genAtStart);
    var payload = {};
    for (var i = 0; i < chunks.length; i++) payload[base + ':' + i] = chunks[i];
    var meta = JSON.stringify({ n: chunks.length, len: json.length });
    if (utf8Bytes_(meta) > CACHE_MAX_BYTES) return;
    payload[base + ':m'] = meta;
    if (cacheGen_(kind) !== genAtStart) return;
    cache.putAll(payload, CACHE_TTL_SEC);
  } catch (err) {}
}

function loadSheetsCached_(sh) {
  var menuPack = cacheRead_('menu');
  var logPack = cacheRead_('log');
  var menu = menuPack.hit ? menuPack.value : null;
  var records = logPack.hit ? logPack.value : null;
  if (!menu) {
    menu = readMenu_(sh.menu);
    cacheWrite_('menu', menu, menuPack.gen);
  }
  if (!records) {
    records = readLog_(sh.log);
    cacheWrite_('log', records, logPack.gen);
  }
  return { menu: menu, records: records };
}

// 獨立的唯讀路徑。不走 ensureSheets_、寫入鎖或舊版的共享快取。
function fitnessRead_(body) {
  try {
    var key = PropertiesService.getScriptProperties().getProperty('ADAM_FITNESS_READ_KEY');
    if (!key || !/^[a-f0-9]{64}$/i.test(key) || body.key !== key) {
      return json_({ result: 'error', error: 'unauthorized' });
    }
    var days = isRealIso_(body.from) && isRealIso_(body.to) ?
      inclusiveDays_(body.from, body.to) : 0;
    var schema = fitnessSchema_();
    var parts = body.sections === undefined ? Object.keys(schema) : body.sections;
    if (days < 1 || days > 366 || !Array.isArray(parts) || !parts.length ||
        parts.length > Object.keys(schema).length || parts.some(function (p, i) {
          return typeof p !== 'string' || !Object.prototype.hasOwnProperty.call(schema, p) ||
            parts.indexOf(p) !== i;
        })) return json_({ result: 'error', error: 'invalid_request' });

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var data = {}, unavailable = [];
    parts.forEach(function (p) {
      try {
        data[p] = fitnessRows_(ss, schema[p], body.from, body.to);
      } catch (err) {
        unavailable.push(p);
      }
    });
    return json_({ result: unavailable.length ? 'partial' : 'success', version: 1,
      from: body.from, to: body.to, today: todayIso_(), timeZone: TZ,
      fetchedAt: new Date().toISOString(), data: data, unavailable: unavailable });
  } catch (err) {
    return json_({ result: 'error', error: 'unavailable' });
  }
}

function fitnessSchema_() {
  // 第一欄是日期或識別欄；第三項 true 表示不限日期的參考表。
  return {
    menu: [MENU_SHEET, MENU_HEAD.filter(function (h) { return h !== '備註'; })],
    records: [LOG_SHEET, LOG_HEAD.filter(function (h) { return h !== '備註'; }).concat([
      'RIR', REST_HEADER, '訓練總時間（分鐘）', '熱身組', '力竭', '動作替換原因', '訓練平均心率（bpm）'
    ])],
    steps: [STEPS_SHEET, STEPS_HEAD],
    body: ['身體組成', '日期|體重 (kg)|體脂率 (%)|骨骼肌量 (kg)|腰圍 (cm)|脂肪量 (kg)|除脂體重 (kg)|BMI|七日平均體重 (kg)'.split('|')],
    health: ['健康數據', '日期|睡眠 (分鐘)|靜止心率 (bpm)|HRV (ms)|活動熱量 (kcal)|運動 (分鐘)|深層睡眠 (分鐘)|REM 睡眠 (分鐘)|血氧 (%)|VO₂ Max (mL/kg/min)|呼吸速率 (次/分)'.split('|')],
    nutrition: ['飲食紀錄', '日期|總熱量 (kcal)|蛋白質 (g)|碳水化合物 (g)|脂肪 (g)|飲水量 (mL)'.split('|')],
    reviews: ['教練分析', '週起始日|肌力變化|各肌群訓練量|恢復狀況|減脂保肌成效|停滯動作|課表調整與原因|上次調整成效|是否需要減量週'.split('|')],
    exercises: ['動作資料庫', '統一名稱|舊名稱（以｜分隔）|主要肌群|次要肌群'.split('|'), true],
    settings: ['個人設定', '項目|設定值|單位或填寫方式'.split('|'), true]
  };
}

function fitnessRows_(ss, spec, from, to) {
  var sheet = ss.getSheetByName(spec[0]);
  if (!sheet || !sheet.getLastRow()) throw new Error('missing');
  var values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
  var headers = values.shift().map(function (v) { return String(v).trim(); });
  var fields = spec[1];
  var indexes = fields.map(function (name) {
    var i = headers.indexOf(name);
    if (i !== headers.lastIndexOf(name) ||
        (i < 0 && !(spec[0] === LOG_SHEET && LOG_HEAD.indexOf(name) < 0))) {
      throw new Error('schema');
    }
    return i;
  });
  var rows = [];
  values.forEach(function (line) {
    var first = line[indexes[0]];
    if (first === '' || first == null) return;
    var date = spec[2] ? null : isoOf_(first);
    if (!spec[2] && (!isRealIso_(date) || date < from || date > to)) return;
    var item = {};
    fields.forEach(function (name, i) {
      var value = line[indexes[i]];
      if (i === 0 && date) value = date;
      if (value instanceof Date) value = stamp_(value);
      item[name] = value === '' || value == null ? null : value;
    });
    if (spec[0] === LOG_SHEET) {
      // 匯入的舊組數只在備註標記熱身、空槓，不回傳其他自由文字。
      var tags = String(line[headers.indexOf('備註')] || '').split(/[;；]/);
      if (item['熱身組'] == null && tags.indexOf('熱身') >= 0) item['熱身組'] = '是';
      item['空槓'] = tags.indexOf('空槓') >= 0;
    }
    rows.push(item);
  });
  return rows;
}
