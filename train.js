// 今日訓練：讀試算表「菜單」，每組填重量和次數，按完成寫回「紀錄」，並開始組間休息倒數。
(function () {
  'use strict';
  // Apps Script 網頁應用程式（試算表「健身紀錄 workout-log」）的 /exec 網址。
  var SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzSymt5VIeszrfpBFbBAP7dCKQ8QizmnXb-XqA6J5PVrlTNA8egX3K6lQz-t9gbmPs6kA/exec';
  var KEY_QUEUE = 'workout-map.queue';
  var KEY_CACHE = 'workout-map.menu-cache';
  var KEY_REST = 'workout-map.rest';
  var KEY_RECORDS = 'workout-map.sheet-records';
  var KEY_EDITS = 'workout-map.today-edits';
  var T = window.WMTrain;
  var WEEK = '日一二三四五六';

  var state = { data: null, date: null, dates: [], loading: false, error: '' };
  var restTimer = null;
  var wakeLock = null;
  var audio = null;
  var master = null;
  var keepAlive = null;
  var scheduledNodes = [];
  var scheduledEnd = 0;
  var alertOnVisible = false;
  var flashTimer = null;
  var initialRecords = null;
  var flushing = false;
  var syncFailed = false;
  var failedLogs = new Map();
  var openCard = null;
  // 跳過的動作只藏在這次開啟的畫面裡（不存手機、不動試算表），重新整理就會回來。
  var hiddenCards = {}; // date -> { cardKey: 動作名稱 }
  var removedCards = {}; // date|cardKey -> { node, order }，復原時原卡片（含填到一半的數字）放回原位
  var cardOrder = {}; // date -> { cardKey: 在菜單裡的順序 }
  var undoTimer = null;
  var undoAction = null;
  var ringRun = null;
  var revealAnim = null;
  var revealedDate = null;
  var revealStarted = 0;
  var stepsBumpToken = 0;
  var stepsFillAnim = null;
  // 本地寫入的代數。預抓或背景刷新開始得比它早，就不能用那次回應蓋掉剛存的紀錄。
  var writeRev = 0;
  var netSeq = 0;
  var loadSeq = 0;
  var prefetched = false;
  var prefetching = false;
  var inflightOps = [];
  var tombstones = {};

  function $(id) { return document.getElementById(id); }
  function make(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function readJson(key, fallback) {
    try {
      var v = JSON.parse(localStorage.getItem(key));
      return v == null ? fallback : v;
    } catch (err) { return fallback; }
  }
  function writeJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (err) { return false; }
  }
  function todayIso() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function shortDate(iso) {
    var p = iso.split('-');
    var wd = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])).getDay();
    return Number(p[1]) + '/' + Number(p[2]) + '（' + WEEK.charAt(wd) + '）';
  }
  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  /* ---------- 網路 ---------- */
  function getJson(params) {
    var q = Object.keys(params).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
    return fetch(SCRIPT_URL + '?' + q + '&t=' + Date.now(), { cache: 'no-store', redirect: 'follow' }).then(parseRes);
  }
  function postOps(ops) {
    // text/plain 不會觸發 CORS 預檢（Apps Script 不回應 OPTIONS）
    return fetch(SCRIPT_URL, {
      method: 'POST', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ops: ops })
    }).then(parseRes);
  }
  function parseRes(res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.text().then(function (body) {
      var data;
      try { data = JSON.parse(body); } catch (err) { throw new Error('試算表還沒開通或暫時連不上'); }
      if (!data || data.result !== 'success') throw new Error((data && data.error) || '伺服器回應異常');
      return data;
    });
  }

  /* ---------- 離線佇列 ---------- */
  // 儲存空間不足時仍保留本頁待送資料，不能把寫入失敗當成已確認。
  var memoryQueue = null;
  function queue() { return memoryQueue || readJson(KEY_QUEUE, []); }
  function saveQueue(ops) {
    memoryQueue = writeJson(KEY_QUEUE, ops) ? null : ops;
  }
  function stage(op) {
    op.v = Date.now() + Math.random();
    if (op.op === 'delete') {
      var active = readJson(KEY_REST, null);
      if (active && active.id === op.id) cancelRest();
    }
    applyLocal(op);
    saveQueue(T.queueAdd(queue(), op));
  }
  function enqueue(op) {
    stage(op);
    return flush();
  }
  // 先把這組記進手機裡的當天紀錄，切頁或重畫時才不會不見。
  function applyLocal(op) {
    writeRev += 1;
    if (op && op.id != null) {
      var id = String(op.id);
      if (op.op === 'delete') tombstones[id] = { id: id, date: op.date, rev: writeRev };
      else if (op.op === 'log') delete tombstones[id];
    }
    var data = state.data;
    if (!data || data.date !== op.date) return;
    if (op.op === 'rest') {
      (data.logged || []).forEach(function (r) {
        if (r.id === op.id) r.actualRest = op.seconds;
      });
    } else {
      data.logged = (data.logged || []).filter(function (r) { return r.id !== op.id; });
      if (op.op === 'log') data.logged.push(op);
    }
    data.localRev = writeRev;
    var cache = readJson(KEY_CACHE, {});
    cache[data.date] = data;
    writeJson(KEY_CACHE, cache);
  }
  function flush() {
    var pending = queue();
    if (flushing || !pending.length) { paintSync(); return Promise.resolve(); }
    flushing = true;
    syncFailed = false;
    failedLogs.clear();
    inflightOps = pending.slice();
    paintSync();
    var sent = false;
    return postOps(pending).then(function (response) {
      var acknowledged = T.acknowledgedOps(pending, response.done);
      sent = acknowledged.length === pending.length;
      syncFailed = !sent;
      saveQueue(T.queueDrop(queue(), acknowledged));
      if (acknowledged.length) loadRecords();
    }, function () { syncFailed = true; }).then(function () {
      if (syncFailed) {
        var remaining = queue();
        pending.forEach(function (op) {
          if (op.op === 'log' && remaining.some(function (r) {
            return r.op === 'log' && r.id === op.id && r.v === op.v;
          })) failedLogs.set(op.id, op.v);
        });
      }
      inflightOps = [];
      flushing = false;
      paintSync();
      // 送出途中又排了新的（例如刪一組、後面的組號往前移），接著送，不要等 30 秒後的重送。
      if (sent && queue().length) return flush();
    });
  }
  function paintSync() {
    var node = $('today-sync');
    if (!node) return;
    var pending = queue();
    document.querySelectorAll('.tx-feedback').forEach(function (box) {
      box.paintFeedback(pending);
    });
    var n = pending.length;
    var status = state.error || syncFailed && n ? 'error' : !state.data || n ? 'pending' : 'ok';
    node.dataset.status = status;
    node.disabled = flushing || status === 'ok' || !n && !state.error;
    node.textContent = flushing ? '同步中…' : status === 'error' ? '同步失敗 · 重試'
      : status === 'pending' ? (state.loading ? '讀取中…' : '尚未同步') : '已同步到試算表';
  }

  /* ---------- 資料 ---------- */
  function restoreCacheCounters() {
    var cache = readJson(KEY_CACHE, {});
    Object.keys(cache).forEach(function (date) {
      var entry = cache[date];
      if (!entry) return;
      writeRev = Math.max(writeRev, entry.localRev || 0);
      netSeq = Math.max(netSeq, entry.acceptedSeq || 0);
    });
  }
  function fetchGuard() {
    var byDate = {};
    function add(op) {
      if (!op || !op.date || op.id == null) return;
      var list = byDate[op.date] || [];
      byDate[op.date] = T.queueAdd(list, op);
    }
    inflightOps.forEach(add);
    queue().forEach(add); // 同一組可能在傳送途中又修改了備註，以最新佇列為準。
    netSeq += 1;
    return { rev: writeRev, seq: netSeq, byDate: byDate };
  }
  function tombstoneList(date) {
    return Object.keys(tombstones).map(function (id) { return tombstones[id]; }).filter(function (t) {
      return t && t.date === date;
    });
  }
  function confirmTombstones(date, serverLogged, trust, guardRev) {
    if (!trust) return;
    var ids = {};
    (serverLogged || []).forEach(function (r) { if (r && r.id != null) ids[String(r.id)] = true; });
    Object.keys(tombstones).forEach(function (id) {
      var t = tombstones[id];
      if (!t || t.date !== date) return;
      if (guardRev >= t.rev && !ids[id]) delete tombstones[id];
    });
  }
  // 預抓和背景刷新都走這裡。比這次請求更新的回應、或請求途中剛存的組，都不會被蓋掉。
  function acceptFetched(data, guard) {
    if (!data || data.result !== 'success' || !data.date) return null;
    var cache = readJson(KEY_CACHE, {});
    var local = cache[data.date];
    var pending = queue().filter(function (op) { return op.date === data.date; });
    if (local && local.date === data.date && (local.acceptedSeq || 0) > (guard.seq || 0)) {
      local.logged = T.mergeMenuLogged(local.logged, local.logged, pending, {
        trustServer: false,
        tombstones: tombstoneList(data.date)
      });
      cache[data.date] = local;
      writeJson(KEY_CACHE, cache);
      return local;
    }
    var rev = local && local.localRev || 0;
    var trust = !(rev > (guard.rev || 0));
    confirmTombstones(data.date, data.logged, trust, guard.rev || 0);
    var merged = Object.assign({}, data, {
      logged: T.mergeMenuLogged(data.logged, local && local.logged, pending, {
        trustServer: trust,
        inflight: (guard.byDate && guard.byDate[data.date]) || [],
        tombstones: tombstoneList(data.date)
      }),
      localRev: rev,
      acceptedSeq: trust ? (guard.seq || 0) : (local && local.acceptedSeq || 0)
    });
    cache[data.date] = merged;
    writeJson(KEY_CACHE, cache);
    return merged;
  }
  function load(date) {
    var seq = ++loadSeq;
    var today = todayIso();
    // 首次進入看今天的步數，即使今天沒有課表；不能用最近的訓練日代替。
    var requested = date || today;
    var active = readJson(KEY_REST, null);
    if (active && (active.date !== requested || T.elapsedRest(active, Date.now()) == null)) cancelRest();
    state.loading = true;
    state.error = '';
    state.date = requested;
    var cache = readJson(KEY_CACHE, {});
    var cached = cache[requested];
    state.data = cached && cached.date === requested ? cached : null;
    if (state.data && state.data.dates) state.dates = state.data.dates;
    render();
    var guard = fetchGuard();
    var recordsOnOpen = initialRecords;
    initialRecords = null;
    return getJson({ action: 'menu', today: today, date: requested }).then(function (data) {
      if (!recordsOnOpen || data.date !== requested || (data.logged || []).length) return data;
      // 剛開啟時若菜單沒帶回完成紀錄，用同期讀到的試算表紀錄補上同一天的組數。
      return recordsOnOpen.then(function (records) {
        if (!records) return data;
        var logged = records.filter(function (record) { return record.date === requested; });
        return Object.assign({}, data, { logged: logged });
      });
    }).then(function (data) {
      if (data.date !== requested) {
        if (seq === loadSeq) state.error = '回傳的日期不符';
        return;
      }
      var merged = acceptFetched(data, guard);
      if (seq !== loadSeq || !merged) return;
      state.data = merged;
      state.date = merged.date;
      if (merged.dates) state.dates = merged.dates;
      state.error = '';
    }, function (err) {
      if (seq !== loadSeq) return;
      state.error = err.message;
    }).then(function () {
      if (seq !== loadSeq) return;
      state.loading = false;
      render();
      if (!state.error && !prefetched) {
        prefetched = true;
        schedulePrefetch();
      }
    });
  }
  function schedulePrefetch() {
    var run = function () { prefetchAround(todayIso()); };
    var ric = window.requestIdleCallback;
    if (typeof ric === 'function') {
      try { ric(function () { run(); }, { timeout: 1500 }); return; } catch (err) {}
    }
    setTimeout(run, 500);
  }
  function prefetchAround(today) {
    if (prefetching || !T.prefetchWindow) return;
    var span = T.prefetchWindow(today, 2);
    if (!span || !span.dates || !span.dates.length || span.dates.length > 14) return;
    prefetching = true;
    var guard = fetchGuard();
    getJson({ action: 'menuRange', from: span.from, to: span.to, today: today }).then(function (data) {
      if (T.menuRangeUnsupported(data)) return prefetchDates(span.dates, guard);
      var menus = data.menus || {};
      Object.keys(menus).forEach(function (d) {
        var entry = menus[d];
        if (entry && entry.date && entry.date !== state.date) acceptFetched(entry, guard);
      });
    }, function (err) {
      if (T.menuRangeUnsupported(null, err && err.message)) return prefetchDates(span.dates, guard);
    }).then(function () { prefetching = false; }, function () { prefetching = false; });
  }
  function prefetchDates(dates, guard) {
    return T.mapPool(dates, 2, function (d) {
      return getJson({ action: 'menu', date: d, today: todayIso() }).then(function (data) {
        if (data.date !== state.date) acceptFetched(data, guard);
      }, function () {});
    });
  }

  // 伺服器上的紀錄加上還沒送出的佇列，得到每一組目前的狀態（純邏輯在 train-core.js）。
  function setRecords() {
    return T.setRecords((state.data && state.data.logged) || [], queue(), state.data && state.data.date);
  }

  function allRecords() { return readJson(KEY_RECORDS, []); }

  function lastFor(name) {
    var date = state.data.date;
    var fromRecords = T.lastFromRecords(allRecords(), name, date);
    if (fromRecords) return fromRecords;
    var last = state.data.last || {};
    if (last[name]) return last[name];
    var key = Object.keys(last).filter(function (k) { return T.canonicalName(k) === T.canonicalName(name); })[0];
    if (key) return last[key];
    return T.lastFromLog(window.TRAINING_LOG, name, date);
  }

  /* ---------- 當天的臨時修改（換動作、加動作、單位、每邊），存在手機 ---------- */
  function readEdits() {
    var all = readJson(KEY_EDITS, {});
    var e = all[state.data.date] || {};
    e.rename = e.rename || {}; e.unit = e.unit || {}; e.perSide = e.perSide || {}; e.added = e.added || [];
    e.setCounts = e.setCounts || {}; // 加過／刪過組數後，這張卡片要顯示幾組
    var orders = {};
    Object.keys(e.orders || {}).forEach(function (k) { orders[T.canonicalName(k)] = e.orders[k]; });
    e.orders = orders;
    return e;
  }
  function saveEdits(e) {
    var all = readJson(KEY_EDITS, {});
    all[state.data.date] = e;
    writeJson(KEY_EDITS, all);
  }

  function exerciseNames() {
    var seen = {};
    var out = [];
    function add(n) { n = T.canonicalName(n); if (n && !seen[n]) { seen[n] = 1; out.push(n); } }
    ((state.data && state.data.items) || []).forEach(function (it) { add(it.exercise); });
    (window.TRAINING_LOG || []).slice().reverse().forEach(function (s) {
      (s.exercises || []).forEach(function (ex) { add(ex.machine); });
    });
    allRecords().slice().reverse().forEach(function (r) { add(r.exercise); });
    (window.DAYS || []).forEach(function (d) { (d.exercises || []).forEach(function (ex) { add(ex.name); }); });
    return out;
  }

  /* ---------- 畫面 ---------- */
  function dayLogs() {
    var map = setRecords();
    return Object.keys(map).map(function (k) { return map[k]; });
  }
  // 這天第幾個開始做的動作。舊版後端會忽略 order，沒部署也不影響記組。
  function orderFor(name) {
    var edits = readEdits();
    var n = T.assignOrder(dayLogs(), edits.orders, name);
    if (edits.orders[name] !== n) {
      edits.orders[name] = n;
      saveEdits(edits);
    }
    return n;
  }

  function hiddenFor(date) {
    if (!hiddenCards[date]) hiddenCards[date] = {};
    return hiddenCards[date];
  }

  // 列表最後的「已跳過」列：復原列消失後，還是可以從這裡把動作拿回來。
  function paintSkipped() {
    var list = $('today-list');
    var old = $('today-skipped');
    if (old) old.parentNode.removeChild(old);
    if (!state.data) return;
    var hidden = hiddenFor(state.data.date);
    var keys = Object.keys(hidden);
    if (!keys.length) return;
    var bar = make('li', 'today-skipped');
    bar.id = 'today-skipped';
    keys.forEach(function (key) {
      var row = make('div', 'skipped-row');
      row.appendChild(make('span', null, '已跳過：' + hidden[key]));
      var restore = make('button', null, '復原');
      restore.type = 'button';
      restore.setAttribute('aria-label', '復原' + hidden[key]);
      restore.addEventListener('click', function () { hideUndo(); restoreCard(state.data.date, key); });
      row.appendChild(restore);
      bar.appendChild(row);
    });
    var back = make('button', null, '全部復原');
    back.type = 'button';
    back.addEventListener('click', restoreAll);
    bar.appendChild(back);
    list.appendChild(bar);
  }

  function showUndo(text, action, duration, onTimeout) {
    $('undo-text').textContent = text;
    $('undo-bar').hidden = false;
    undoAction = action;
    clearTimeout(undoTimer);
    undoTimer = setTimeout(function () {
      hideUndo();
      if (onTimeout) onTimeout();
    }, duration || 7000);
  }
  function hideUndo() {
    var bar = $('undo-bar');
    if (bar) bar.hidden = true;
    undoAction = null;
    clearTimeout(undoTimer);
  }

  // 跳過一個動作：只把卡片從今天的畫面拿掉，菜單和已記的組數都不動。
  function skipCard(card, node) {
    var date = state.data.date;
    var list = $('today-list');
    var cards = list.querySelectorAll('.tx-card');
    var index = 0;
    for (var i = 0; i < cards.length; i++) if (cards[i] === node) index = i;
    var order = (cardOrder[date] || {})[card.key];
    if (order == null) order = 1000 + index; // 自己加的動作排在菜單後面
    var active = readJson(KEY_REST, null);
    if (active && active.exercise === card.name) cancelRest();
    hiddenFor(date)[card.key] = card.name;
    removedCards[date + '|' + card.key] = { node: node, order: order };
    node.classList.add('is-removing');
    setTimeout(function () {
      if (!hiddenFor(date)[card.key]) return; // 動畫還沒跑完就按了復原
      var hadFocus = node.contains(document.activeElement);
      if (node.parentNode) node.parentNode.removeChild(node);
      node.classList.remove('is-removing');
      node.style.transform = '';
      if (!list.querySelector('.tx-card') && !$('today-all-skipped')) {
        var empty = make('li', 'today-empty', '今天的動作都跳過了。');
        empty.id = 'today-all-skipped';
        list.insertBefore(empty, list.firstChild);
      }
      paintSkipped();
      paintCards();
      if (hadFocus) {
        var next = Array.from(list.querySelectorAll('.tx-card')).find(function (card) { return card.dataset.key === openCard; });
        if (next) focusCardControl(next);
        else $('undo-btn').focus({ preventScroll: true });
      }
      if (dayComplete()) showDone();
    }, 240);
    showUndo('已跳過「' + card.name + '」', function () { restoreCard(date, card.key); });
  }

  function restoreCard(date, key) {
    delete hiddenFor(date)[key];
    var saved = removedCards[date + '|' + key];
    delete removedCards[date + '|' + key];
    if (!state.data || state.data.date !== date) return;
    var list = $('today-list');
    var empty = $('today-all-skipped');
    if (empty) empty.parentNode.removeChild(empty);
    if (saved && saved.node) {
      saved.node.classList.remove('is-removing');
      saved.node.style.transform = '';
      var orders = cardOrder[date] || {};
      var cards = list.querySelectorAll('.tx-card');
      var at = 0;
      for (var i = 0; i < cards.length; i++) {
        var o = orders[cards[i].getAttribute('data-key')];
        if ((o == null ? 1000 + i : o) < saved.order) at++;
      }
      var before = cards[at] || $('today-skipped');
      if (before) list.insertBefore(saved.node, before);
      else list.appendChild(saved.node);
      paintSkipped();
      paintCards();
    } else {
      render();
    }
  }

  function restoreAll() {
    var date = state.data.date;
    var keys = Object.keys(hiddenFor(date));
    hideUndo();
    var allSaved = keys.every(function (k) { return removedCards[date + '|' + k]; });
    if (!allSaved) {
      hiddenCards[date] = {};
      keys.forEach(function (k) { delete removedCards[date + '|' + k]; });
      render();
      return;
    }
    keys.sort(function (a, b) {
      return removedCards[date + '|' + a].order - removedCards[date + '|' + b].order;
    }).forEach(function (k) { restoreCard(date, k); });
  }

  function focusCardControl(card) {
    if (!card) return;
    var button = card.queueButton;
    if (!button || !button.getClientRects().length) button = card.querySelector('.tx-expand');
    button.focus({ preventScroll: true });
  }

  function paintCards() {
    var list = $('today-list');
    var queueBar = $('exercise-queue');
    var cards = Array.from(list.querySelectorAll('.tx-card:not(.is-removing)'));
    var next = cards.find(function (node) { return !node.classList.contains('is-complete'); });
    if (openCard !== '' && !cards.some(function (node) { return node.dataset.key === openCard; })) {
      openCard = next ? next.dataset.key : null;
    }
    var done = cards.filter(function (node) { return node.classList.contains('is-complete'); }).length;
    $('today-progress').textContent = state.data ? done + ' / ' + cards.length : '—';
    var meter = $('session-progress');
    meter.max = cards.length || 1;
    meter.value = done;

    list.style.setProperty('--exercise-count', Math.max(1, cards.length));
    queueBar.hidden = !cards.length;
    var buttons = cards.map(function (card) { return card.queueButton; });
    Array.from(queueBar.children).forEach(function (button) {
      if (buttons.indexOf(button) < 0) button.remove();
    });
    var selected;
    cards.forEach(function (node, index) {
      var expanded = node.dataset.key === openCard;
      var complete = node.classList.contains('is-complete');
      var number = String(index + 1).padStart(2, '0');
      node.querySelector('.tx-order').textContent = number;
      var toggle = node.querySelector('.tx-expand');
      toggle.setAttribute('aria-expanded', String(expanded));
      node.querySelector('.tx-entry').hidden = !expanded;
      var button = node.queueButton;
      var caption = (complete ? '✓ ' : number + '　') + toggle.textContent;
      if (button.textContent !== caption) button.textContent = caption;
      button.setAttribute('aria-label', toggle.textContent + (complete ? '，已完成' : ''));
      button.setAttribute('aria-pressed', String(expanded));
      if (queueBar.children[index] !== button) queueBar.insertBefore(button, queueBar.children[index] || null);
      if (expanded) selected = button;
    });
    if (selected && queueBar.clientWidth) {
      var left = selected.offsetLeft;
      var right = left + selected.offsetWidth;
      if (left < queueBar.scrollLeft || right > queueBar.scrollLeft + queueBar.clientWidth) queueBar.scrollLeft = left - 2;
    }
    var hint = $('choose-exercise');
    hint.hidden = !cards.length || !!selected;
    hint.textContent = done === cards.length ? '所有動作已完成。選擇動作可查看或調整組數。' : '選擇動作以查看組數與上次紀錄。';
    list.classList.toggle('has-editor', !!selected);
  }

  function render() {
    closeDone();
    hideUndo();
    var list = $('today-list');
    var data = state.data;
    $('today-error').hidden = !state.error;
    $('today-error-text').textContent = state.error ? '讀不到最新菜單：' + state.error + (data ? '。先顯示上次存在手機的菜單。' : '。') : '';
    paintDates();
    paintSync();
    paintLoading();
    paintSteps();
    if (list.dataset.date !== state.date) openCard = null;
    list.dataset.date = state.date || '';
    list.textContent = '';
    $('today-add-ex').hidden = !data;
    if (!data) {
      paintCards();
      if (!state.loading) list.appendChild(make('li', 'today-empty', '還沒有菜單。'));
      return;
    }
    var records = setRecords();
    var cards = T.buildCards(data.items, readEdits(), Object.keys(records).map(function (k) { return records[k]; }));
    cardOrder[data.date] = {};
    cards.forEach(function (card, i) { cardOrder[data.date][card.key] = i; });
    var hidden = hiddenFor(data.date);
    var visible = cards.filter(function (card) { return !hidden[card.key]; });
    if (!cards.length) list.appendChild(make('li', 'today-empty', '這天沒有菜單。可以請 Luna 在試算表「菜單」分頁寫，或按下面「＋ 加一個動作」自己記。'));
    else if (!visible.length) {
      var empty = make('li', 'today-empty', '今天的動作都跳過了。');
      empty.id = 'today-all-skipped';
      list.appendChild(empty);
    }
    var active = readJson(KEY_REST, null);
    if (active) {
      var owner = visible.find(function (c) { return c.name === active.exercise; });
      if (owner && Object.values(records).some(function (r) { return r.id === active.id; })) {
        if (openCard == null) openCard = owner.key;
      } else if (!state.loading) cancelRest();
    }
    visible.forEach(function (card) { list.appendChild(exerciseCard(card, records)); });
    paintSkipped();
    paintCards();
    maybeReveal(list);
  }

  function rerenderCard(key) {
    if (state.data && hiddenFor(state.data.date)[key]) return;
    var old = document.querySelector('.tx-card[data-key="' + key.replace(/"/g, '\\"') + '"]');
    var records = setRecords();
    var cards = T.buildCards(state.data.items, readEdits(), Object.keys(records).map(function (k) { return records[k]; }));
    var card = cards.filter(function (c) { return c.key === key; })[0];
    if (!card) { render(); return; }
    var node = exerciseCard(card, records);
    if (old) old.parentNode.replaceChild(node, old);
    else {
      var empty = $('today-all-skipped');
      if (empty) empty.parentNode.removeChild(empty);
      var bar = $('today-skipped');
      if (bar) $('today-list').insertBefore(node, bar);
      else $('today-list').appendChild(node);
    }
    paintCards();
    return node;
  }

  function knownDates() {
    return T.calendarDates(state.dates, todayIso(), state.date);
  }
  function paintLoading() {
    var panel = $('panel-today');
    if (panel) panel.setAttribute('aria-busy', state.loading ? 'true' : 'false');
    var block = $('today-loading');
    var chip = $('today-refresh');
    var showBlock = !!(state.loading && !state.data);
    var showChip = !!(state.loading && state.data);
    if (block) {
      if (!showBlock) clearLoadingMotion(block);
      block.hidden = !showBlock;
      if (showBlock) fadeLoading(block);
    }
    if (chip) {
      if (!showChip) clearLoadingMotion(chip);
      chip.hidden = !showChip;
      if (showChip) fadeLoading(chip);
    }
  }
  function clearLoadingMotion(node) {
    node.removeAttribute('data-faded');
    node.classList.remove('is-fade');
    node.style.opacity = '';
  }
  function fadeLoading(node) {
    if (!node || node.getAttribute('data-faded') === '1') return;
    node.setAttribute('data-faded', '1');
    if (!(motionOn() && animeApi())) {
      node.classList.add('is-fade');
      return;
    }
    node.style.opacity = '0';
    if (!playAnim(node, { opacity: [0, 1], duration: 280, ease: 'linear' })) {
      node.style.opacity = '';
      node.classList.add('is-fade');
    }
  }
  // 步數跟菜單同一份回應（含預抓快取）。沒有 steps、或後端還沒這個欄位，都顯示尚未同步。
  function paintSteps() {
    var node = $('today-steps');
    if (!node || !T.stepsDisplay) return;
    var date = state.date;
    if (!date) return;
    var data = state.data && state.data.date === date ? state.data : null;
    var pending = state.loading && !data;
    var view = T.stepsDisplay(data && data.steps, date);
    var empty = pending ? '讀取中…' : '尚未同步';
    var sig = date + '|' + (view.synced ? view.countText : empty) + '|' + view.meta;
    if (!node.hidden && node.getAttribute('data-sig') === sig) return;
    var prev = node.getAttribute('data-sig');
    node.hidden = false;
    $('steps-sync').hidden = pending || view.synced;
    node.setAttribute('data-sig', sig);
    node.classList.toggle('is-unsynced', !view.synced);
    node.classList.toggle('is-met', !!(view.synced && view.met));
    var countEl = $('today-steps-count');
    var metaEl = $('today-steps-meta');
    var live = $('today-steps-live');
    var goal = $('today-steps-goal');
    var pctNum = $('today-steps-pct-num');
    var pctHint = $('today-steps-pct-hint');
    var fill = $('today-steps-fill');
    if (countEl) countEl.textContent = view.synced ? view.countText : empty;
    if (metaEl) metaEl.textContent = view.synced ? view.meta : '';
    if (pctNum) pctNum.textContent = view.synced ? view.percentText : '';
    if (pctHint) pctHint.textContent = view.synced ? view.goalHint : '';
    if (live) {
      live.textContent = shortDate(date) + '，' + (view.synced ? view.status : '走路步數' + empty);
    }
    if (view.synced) showStepsGoal(goal, fill, view.ratio);
    else hideStepsGoal(goal, fill);
    if (prev && view.synced && countEl) bumpSteps(countEl);
  }
  // 進度條只動 scaleX（寬度上限 100%）。從尚未同步出現時由 0 長出來；換日則從目前位置過渡。
  function showStepsGoal(goal, fill, ratio) {
    if (!goal) return;
    var wasHidden = !!goal.hidden;
    goal.hidden = false;
    if (wasHidden && fill && motionOn()) {
      fill.style.transform = 'scaleX(0)';
      void fill.offsetWidth;
    }
    setStepsFill(fill, ratio);
  }
  function hideStepsGoal(goal, fill) {
    if (goal) goal.hidden = true;
    if (stepsFillAnim) {
      try { if (typeof stepsFillAnim.pause === 'function') stepsFillAnim.pause(); } catch (err) {}
      stepsFillAnim = null;
    }
    if (fill) fill.style.transform = 'scaleX(0)';
  }
  function setStepsFill(fill, ratio) {
    if (!fill) return;
    var next = ratio > 0 ? Math.min(1, ratio) : 0;
    fill.style.transformOrigin = 'left center';
    if (stepsFillAnim) {
      try { if (typeof stepsFillAnim.pause === 'function') stepsFillAnim.pause(); } catch (err) {}
      stepsFillAnim = null;
    }
    if (!motionOn()) {
      fill.style.transform = 'scaleX(' + next + ')';
      return;
    }
    var anim = playAnim(fill, { scaleX: next, duration: 320, ease: 'outCubic' });
    if (!anim) {
      fill.classList.add('is-steps-fill');
      fill.style.transform = 'scaleX(' + next + ')';
      return;
    }
    stepsFillAnim = anim;
    // 動畫結束後把終點寫回，避免函式庫收尾時把 transform 清掉，條又縮回 0。
    setTimeout(function () {
      if (stepsFillAnim !== anim) return;
      fill.style.transform = 'scaleX(' + next + ')';
      stepsFillAnim = null;
    }, 360);
  }
  function paintDates() {
    var data = state.data;
    var dates = knownDates();
    var current = (data && data.date) || state.date;
    var idx = current ? dates.map(function (d) { return d.date; }).indexOf(current) : -1;
    var cur = idx >= 0 ? dates[idx] : null;
    $('today-date').textContent = current ? shortDate(current) + (current === todayIso() ? ' 今天' : '') : '—';
    $('today-day').textContent = cur ? cur.day : '';
    $('today-prev').disabled = idx <= 0;
    $('today-next').disabled = idx < 0 || idx >= dates.length - 1;
    var pick = $('today-pick');
    pick.textContent = '';
    dates.forEach(function (d) {
      var opt = make('option', null, shortDate(d.date) + ' ' + d.day);
      opt.value = d.date;
      if (current && d.date === current) opt.selected = true;
      pick.appendChild(opt);
    });
  }

  function loadText(unit, perSide) { return unit + (perSide ? ' 每邊' : ''); }

  function exerciseFeedback(entry, rows, name) {
    var draftKey = 'workout-map.feedback.' + state.data.date + '.' + name;
    var box = make('div', 'tx-feedback');
    var label = make('label', null, '給教練的備註');
    var input = make('textarea');
    var hint = make('small');
    input.id = entry.id + '-feedback';
    label.htmlFor = input.id;
    hint.id = input.id + '-hint';
    input.setAttribute('aria-describedby', hint.id);
    input.rows = 2;
    input.placeholder = '例如最後兩下有點吃力，下次想維持重量';
    var status = make('div', 'tx-feedback-status');
    var retry = make('button', 'tx-feedback-retry', '重試');
    retry.type = 'button';
    retry.setAttribute('aria-label', '重試上傳' + name + '備註');
    retry.addEventListener('click', function () { input.focus(); flush(); });
    hint.setAttribute('role', 'status');
    status.append(hint, retry);
    box.append(label, input, status);
    entry.appendChild(box);

    function completed() {
      return Array.from(rows.children).map(function (row) { return row._api; })
        .filter(function (api) { return api.getCurrent(); });
    }
    var initial = completed();
    var saved = initial.map(function (api) { return T.splitFeedback(api.getCurrent().note).feedback; }).find(Boolean);
    input.value = saved || readJson(draftKey, '');
    var count = initial.length;
    var timer;
    var draftSaved = true;
    var edited = new Set();
    // 同一組的實休與其他動作可獨立失敗。只看承載備註的 log，含清空操作。
    box.paintFeedback = function (pending) {
      var dirty = pending.filter(function (op) {
        if (op.op !== 'log') return false;
        return edited.has(op.id) || (op.note != null &&
          completed().some(function (api) { return api.getCurrent().id === op.id; }));
      });
      var mode = 'idle';
      var text = '輸入後自動同步';
      if (!count) {
        mode = draftSaved ? 'draft' : 'error';
        text = !draftSaved ? '草稿未儲存，請勿關閉網頁' : input.value ?
          '草稿已存於此裝置，完成一組後上傳' : '完成一組後自動同步';
      } else if (dirty.length) {
        var failed = dirty.some(function (op) { return failedLogs.get(op.id) === op.v; });
        var sending = dirty.some(function (op) {
          return inflightOps.some(function (r) { return r.op === 'log' && r.id === op.id && r.v === op.v; });
        });
        mode = sending ? 'sending' : failed ? 'error' : 'pending';
        text = sending ? '同步中…' : failed ? '上傳失敗' : '待上傳';
      } else if (input.value.trim() || edited.size) {
        mode = 'ok';
        text = input.value.trim() ? '已上傳' : '已同步清除';
      }
      retry.hidden = !(count && mode === 'error');
      status.dataset.state = mode;
      if (hint.textContent !== text) hint.textContent = text;
    };
    function update(typing) {
      var done = completed();
      if (!typing && count === done.length) return;
      count = done.length;
      if (!count) {
        edited.clear();
        draftSaved = writeJson(draftKey, input.value);
        box.paintFeedback(queue());
        return;
      }
      var notes = T.feedbackNotes(done.map(function (api) { return api.getCurrent(); }), input.value);
      done.forEach(function (api, i) {
        var rec = api.getCurrent();
        if ((rec.note || '') === notes[i]) return;
        // 卡片顯示標準名稱，修改備註時保留試算表原本的機器名稱。
        var source = state.data.logged.find(function (r) { return r.id === rec.id; }) || rec;
        var op = Object.assign({}, source, { op: 'log', note: notes[i] });
        edited.add(op.id);
        api.setCurrent(op);
        stage(op);
      });
      try { localStorage.removeItem(draftKey); } catch (err) {}
      clearTimeout(timer);
      if (typing) {
        paintSync();
        timer = setTimeout(flush, 800);
      } else flush();
    }
    box.paintFeedback(queue());
    input.addEventListener('focus', function () {
      input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    input.addEventListener('input', function () { update(true); });
    input.addEventListener('blur', function () { clearTimeout(timer); flush(); });
    return function () { update(false); };
  }

  function exerciseCard(card, records) {
    var node = make('li', 'tx-card' + (card.added ? ' is-extra' : ''));
    node.setAttribute('data-key', card.key);
    node.setAttribute('role', 'listitem');
    var last = lastFor(card.name);
    var setup = T.loadSetup(card, last);
    var head = make('div', 'tx-head');
    var order = make('span', 'tx-order');
    order.setAttribute('aria-hidden', 'true');
    head.appendChild(order);
    var title = make('h3', 'tx-name');
    var toggle = make('button', 'tx-expand', card.name);
    toggle.type = 'button';
    var entry = make('div', 'tx-entry');
    entry.id = 'entry-' + encodeURIComponent(card.key);
    entry.hidden = true;
    toggle.setAttribute('aria-controls', entry.id);
    toggle.addEventListener('click', function () {
      openCard = openCard === card.key ? '' : card.key;
      paintCards();
      if (openCard === '' && !toggle.getClientRects().length) focusCardControl(node);
    });
    var queueButton = make('button', 'queue-action');
    queueButton.type = 'button';
    queueButton.setAttribute('aria-controls', entry.id);
    queueButton.addEventListener('click', function () { if (entry.hidden) toggle.click(); });
    node.queueButton = queueButton;
    title.appendChild(toggle);
    title.appendChild(make('span', 'tx-check', '✓ 完成'));
    var heading = make('div', 'tx-heading');
    heading.appendChild(title);
    var badges = make('div', 'tx-badges');
    var goal = card.sets + ' 組' + (card.reps ? ' × ' + card.reps : '');
    badges.appendChild(make('span', 'tx-meta', card.added && !card.replaced ? '自己加的' : goal));
    badges.appendChild(make('span', 'tx-meta tx-rest-meta', '休息 ' + card.rest + ' 秒'));
    heading.appendChild(badges);
    head.appendChild(heading);
    var skip = make('button', 'tx-skip', '跳過');
    skip.type = 'button';
    skip.setAttribute('aria-label', '跳過「' + card.name + '」，只從今天的畫面拿掉');
    skip.addEventListener('click', function () { skipCard(card, node); });
    head.appendChild(skip);
    node.appendChild(head);
    var entryHead = make('div', 'entry-heading');
    entryHead.appendChild(make('h3', 'entry-title', card.name));
    entryHead.appendChild(badges.cloneNode(true));
    entry.appendChild(entryHead);
    var coach = T.coachLabel(card);
    if (coach || card.note) {
      var note = make('details', 'tx-note');
      note.open = true;
      note.appendChild(make('summary', null, coach || '教練建議'));
      if (card.note) note.appendChild(make('p', null, card.note));
      entry.appendChild(note);
    }
    if (card.planned && card.planned !== card.name) entry.appendChild(make('p', 'tx-info', '菜單原本是：' + card.planned));
    var info = (card.extra || []).map(function (x) { return x.name + ' ' + x.value; });
    if (info.length) entry.appendChild(make('p', 'tx-info', info.join(' · ')));
    if (last) entry.appendChild(make('p', 'tx-last', '上次 ' + shortDate(last.date) + '：' + T.formatLast(last)));

    else if (card.replaced && !coach) entry.appendChild(make('p', 'tx-last', '此動作尚無建議值或上次紀錄'));

    // 單位（kg / lb 滑塊）、每邊、換動作
    var tools = make('div', 'tx-tools');
    var seg = make('div', 'tx-seg' + (setup.unit === 'kg' ? ' is-kg' : ''));
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', '重量單位');
    seg.appendChild(make('span', 'tx-seg-thumb'));
    ['lb', 'kg'].forEach(function (u) {
      var b = make('button', 'tx-seg-btn', u);
      b.type = 'button';
      b.setAttribute('aria-pressed', setup.unit === u ? 'true' : 'false');
      b.addEventListener('click', function () {
        if (setup.unit === u) return;
        setup.unit = u;
        var e = readEdits(); e.unit[card.key] = u; saveEdits(e);
        seg.classList.toggle('is-kg', u === 'kg');
        seg.querySelectorAll('.tx-seg-btn').forEach(function (x) { x.setAttribute('aria-pressed', x.textContent === u ? 'true' : 'false'); });
        paintUnits();
      });
      seg.appendChild(b);
    });
    tools.appendChild(seg);
    var side = make('button', 'tx-chip', '每邊');
    side.type = 'button';
    side.setAttribute('aria-pressed', setup.perSide ? 'true' : 'false');
    side.addEventListener('click', function () {
      setup.perSide = !setup.perSide;
      var e = readEdits(); e.perSide[card.key] = setup.perSide; saveEdits(e);
      side.setAttribute('aria-pressed', setup.perSide ? 'true' : 'false');
      paintUnits();
    });
    tools.appendChild(side);
    var swap = make('button', 'tx-chip tx-swap', '換動作');
    swap.type = 'button';
    swap.addEventListener('click', function () {
      openPicker('換成哪個動作？', '', function (name) {
        if (T.canonicalName(name) === card.name) { swap.focus(); return; }
        var e = readEdits();
        var active = readJson(KEY_REST, null);
        if (active && active.exercise === card.name) cancelRest();
        e.rename[card.key] = name;
        delete e.unit[card.key];
        delete e.perSide[card.key];
        saveEdits(e);
        var updated = rerenderCard(card.key);
        if (updated) updated.querySelector('.tx-swap').focus({ preventScroll: true });
        toast('已換成「' + name + '」');
      }, { name: card.name, planned: card.planned });
    });
    tools.appendChild(swap);
    entry.appendChild(tools);

    var used = Object.keys(records).filter(function (k) {
      return k.slice(0, k.lastIndexOf('|')) === card.name;
    }).map(function (k) { return Number(k.split('|').pop()); });
    var savedCount = readEdits().setCounts[card.key];
    var count = savedCount != null
      ? Math.max(savedCount, Math.max.apply(null, [0].concat(used)))
      : Math.max(card.sets, Math.max.apply(null, [0].concat(used)));
    var rows = make('ol', 'tx-sets');
    for (var n = 1; n <= count; n++) rows.appendChild(setRow(card, setup, n, records[card.name + '|' + n], last, syncCard, deleteSet));
    var labels = make('div', 'set-labels');
    labels.setAttribute('aria-hidden', 'true');
    ['組', '重量', '次數', '', ''].forEach(function (label) {
      labels.appendChild(make('span', null, label));
    });
    entry.appendChild(labels);
    entry.appendChild(rows);
    var add = make('button', 'tx-add', '＋ 加一組');
    add.type = 'button';
    add.addEventListener('click', function () {
      var added = setRow(card, setup, rows.children.length + 1, null, last, syncCard, deleteSet);
      rows.appendChild(added);
      bumpNumber(added.querySelector('.tx-no'));
      saveSetCount();
      syncCard(false);
      closeDone();
    });
    entry.appendChild(add);
    var syncFeedback = exerciseFeedback(entry, rows, card.name);
    node.appendChild(entry);
    function saveSetCount() {
      var e = readEdits();
      e.setCounts[card.key] = rows.children.length;
      saveEdits(e);
    }
    // 刪掉一組：已經存進試算表的，一起從試算表刪（排進離線佇列，沒網路也會補送）；
    // 後面的組往前補號，存過的也把新組號寫回去，畫面和試算表才對得起來。
    function deleteSet(api) {
      if (rows.children.length <= 1) {
        toast('至少留一組；不想做這個動作可以按「跳過」');
        return;
      }
      var idx = Array.prototype.indexOf.call(rows.children, api.row);
      if (idx < 0) return;
      var rec = api.getCurrent();
      var removedNo = api.getNo();
      var date = state.data.date;
      if (rec) enqueue({ op: 'delete', id: rec.id, date: state.data.date, exercise: rec.exercise, set: removedNo });
      rows.removeChild(api.row);
      renumber(idx);
      saveSetCount();
      syncCard(false);
      showUndo('已刪除第 ' + removedNo + ' 組', function () {
        if (!node.isConnected || !state.data || state.data.date !== date) return;
        rows.insertBefore(api.row, rows.children[idx] || null);
        renumber(idx);
        if (rec && api.getNo() === removedNo) {
          stage(Object.assign({}, rec, { op: 'log', set: removedNo }));
          if (Number.isSafeInteger(rec.actualRest)) stage(restOp(rec, rec.actualRest));
          flush();
        }
        saveSetCount();
        syncCard(false);
        closeDone();
      }, 5000, function () {
        if (state.data && state.data.date === date && dayComplete()) showDone();
      });
      closeDone();
    }
    function renumber(start) {
      for (var i = start; i < rows.children.length; i++) {
        var child = rows.children[i]._api;
        if (child.getNo() === i + 1) continue;
        var record = child.getCurrent();
        child.setNo(i + 1);
        if (record) {
          var op = Object.assign({}, record, { op: 'log', set: i + 1 });
          child.setCurrent(op);
          var active = readJson(KEY_REST, null);
          if (active && active.id === op.id) {
            active.label = op.exercise + ' · 第 ' + op.set + ' 組後';
            writeJson(KEY_REST, active);
          }
          enqueue(op);
        }
      }
    }
    function paintUnits() {
      Array.from(rows.children).forEach(function (row) { row._api.paintWeight(); });
    }
    function syncCard(justNow) {
      syncFeedback();
      var was = node.classList.contains('is-complete');
      var list = node.querySelectorAll('.tx-set');
      var complete = list.length > 0;
      for (var i = 0; i < list.length; i++) {
        if (!list[i].classList.contains('is-done')) complete = false;
      }
      node.classList.toggle('is-complete', complete);
      if (complete && node.isConnected) {
        var active = readJson(KEY_REST, null);
        if (active && active.exercise === card.name) cancelRest();
      }
      if (justNow && complete && !was) {
        popCard(node);
        var incomplete = Array.from($('today-list').querySelectorAll('.tx-card:not(.is-complete):not(.is-removing)'));
        var next = incomplete.find(function (other) {
          return node.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING;
        }) || incomplete[0];
        var needsFocus = entry.contains(document.activeElement);
        openCard = next ? next.dataset.key : '';
        paintCards();
        if (needsFocus) focusCardControl(next || node);
      } else if (node.isConnected) paintCards();
      return complete;
    }
    syncCard(false);
    return node;
  }

  // 點一下先全選，下一鍵蓋掉舊數字，而不是接在後面。type=text 才選得到（iOS 的 type=number 會忽略 select）。
  function selectOnTap(input) {
    var fresh = false;
    function pick() {
      var len = input.value.length;
      if (!len) return;
      try { input.setSelectionRange(0, len); } catch (err) {}
      try { input.select(); } catch (err) {}
    }
    input.addEventListener('focus', function () {
      fresh = true;
      pick();
      setTimeout(pick, 0);
      setTimeout(pick, 40);
    });
    input.addEventListener('mouseup', function (e) {
      if (!fresh) return;
      e.preventDefault();
      pick();
      fresh = false;
    });
    input.addEventListener('input', function () { fresh = false; });
    input.addEventListener('blur', function () { fresh = false; });
  }

  function numberInput(label, value, kind, unit) {
    var weight = kind === 'weight';
    var wrap = make('label', 'tx-field');
    var input = make('input', 'tx-input');
    input.type = 'text';
    input.setAttribute('inputmode', weight ? 'decimal' : 'numeric');
    input.setAttribute('pattern', weight ? '[0-9]*[.]?[0-9]*' : '[0-9]*');
    input.maxLength = weight ? 7 : 3;
    input.autocomplete = 'off';
    input.autocorrect = 'off';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'off');
    input.value = value === '' || value == null ? '' : String(value);
    input.setAttribute('aria-label', label);
    input.addEventListener('input', function () {
      var next = weight ? T.sanitizeWeight(input.value) : T.sanitizeReps(input.value);
      if (next !== input.value) input.value = next;
    });
    selectOnTap(input);
    wrap.appendChild(input);
    wrap.appendChild(make('span', 'tx-unit', unit));
    return { wrap: wrap, input: input };
  }

  function dayComplete() {
    var cards = document.querySelectorAll('#today-list .tx-card');
    if (!cards.length) return false;
    for (var i = 0; i < cards.length; i++) {
      if (!cards[i].classList.contains('is-complete')) return false;
    }
    return true;
  }

  function convertWeight(weight, from, to) {
    if (weight === '' || !from || from === to) return weight;
    return from === 'lb' ? weight * 0.45359237 : weight / 0.45359237;
  }

  function setRow(card, setup, n, record, last, onChange, onDelete) {
    var row = make('li', 'tx-set');
    var no = n; // 刪掉前面一組時，這一組的組號會往前移，所以不能寫死
    var pre = T.prefill(card, last, n);
    var ref = last && last.sets[Math.min(n, last.sets.length) - 1];
    var sourceUnit = record ? record.unit : card.weight != null ? card.unit : ref && ref.unit;
    var storageUnit = sourceUnit || T.loadSetup({ unit: card.unit }, last).unit;
    var storedWeight = record ? record.weight : pre.weight;
    var w = numberInput('第 ' + n + ' 組重量', '', 'weight', '');
    var weightEdited = false;
    function paintWeight() {
      var raw = current ? current.weight : storedWeight;
      var unit = current ? current.unit : storageUnit;
      var shown = convertWeight(raw, unit, setup.unit);
      if (shown !== '' && unit !== setup.unit) shown = Math.round(shown * 2) / 2;
      w.input.value = shown;
      w.seen = w.input.value;
      w.wrap.querySelector('.tx-unit').textContent = loadText(setup.unit, current ? current.perSide : setup.perSide);
      w.input.classList.toggle('is-prefill', !current && !weightEdited);
    }
    w.wrap.classList.add('tx-weight');
    var r = numberInput('第 ' + n + ' 組次數', record ? record.reps : pre.reps, 'reps', '下');
    var btn = make('button', 'tx-done');
    btn.type = 'button';
    var del = make('button', 'tx-del', '✕');
    del.type = 'button';
    var noLabel = make('span', 'tx-no', String(n));
    row.appendChild(noLabel);
    row.appendChild(w.wrap);
    row.appendChild(r.wrap);
    row.appendChild(btn);
    row.appendChild(del);

    var current = record || null;
    function paint(mode) {
      row.classList.toggle('is-done', !!current);
      w.input.readOnly = r.input.readOnly = !!current;
      btn.classList.toggle('is-busy', mode === 'busy');
      btn.textContent = mode === 'busy' ? '' : current ? '✓' : '完成';
      btn.setAttribute('aria-label', current ? '第 ' + no + ' 組已完成，點一下撤銷' : '第 ' + no + ' 組完成');
      del.setAttribute('aria-label', '刪除第 ' + no + ' 組');
    }
    paint();
    paintWeight();
    r.input.classList.toggle('is-prefill', !current);
    function changed() {
      if (current) paint();
      if (onChange) onChange(false);
    }
    w.seen = w.input.value;
    r.seen = r.input.value;
    function flushBump(part) {
      if (!part.pendingBump) return;
      part.pendingBump = false;
      bumpNumber(part.wrap);
    }
    w.input.addEventListener('input', function () {
      weightEdited = true;
      storedWeight = convertWeight(w.input.value, setup.unit, storageUnit);
      w.input.classList.remove('is-prefill');
      changed();
      noteBump(w);
    });
    r.input.addEventListener('input', function () { r.input.classList.remove('is-prefill'); changed(); noteBump(r); });
    w.input.addEventListener('blur', function () { flushBump(w); });
    r.input.addEventListener('blur', function () { flushBump(r); });

    del.addEventListener('click', function () { if (onDelete) onDelete(api); });

    btn.addEventListener('click', function () {
      unlockAudio();
      keepAwake();
      if (current) {
        enqueue({ op: 'delete', id: current.id, date: state.data.date, exercise: current.exercise, set: no });
        current = null;
        paint();
        if (onChange) onChange(false);
        closeDone();
        paintWeight();
        bumpNumber(row.querySelector('.tx-no'));
        toast('已撤銷第 ' + no + ' 組');
        return;
      }
      var parsed = T.parseSetInput(w.input.value, r.input.value);
      if (parsed.error) {
        (parsed.error === '請先填次數' ? r : w).input.focus();
        toast(parsed.error);
        return;
      }
      var reps = parsed.reps;
      var weight = w.input.value === '' ? parsed.weight : Number(storedWeight);
      var op = {
        op: 'log', id: newId(), at: new Date().toISOString(),
        date: state.data.date, day: card.day || ($('today-day').textContent || ''), exercise: card.name, set: no,
        weight: weight,
        unit: storageUnit,
        perSide: setup.perSide, reps: reps,
        order: orderFor(card.name)
      };
      if (motionOn() && animeApi()) row.classList.add('is-anime');
      current = op;
      paint();
      stage(op);
      cancelRest(); // 沒有明確按下開始或跳過，前一組留空。
      var complete = onChange(true); // syncCard 附上草稿後再一起送出
      popSet(row, btn);
      if (!complete) {
        startRest(card.rest, op);
        // 只在倒數條擋住下一列時捲動，避免遮住下一組的重量和次數。
        var pending = row.parentNode.querySelector('.tx-set:not(.is-done)');
        if (pending && pending.getBoundingClientRect().bottom > window.innerHeight - $('rest').offsetHeight - 16) {
          pending.scrollIntoView({ block: 'nearest' });
        }
      }
      if (dayComplete()) showDone();
    });

    var api = {
      row: row,
      paintWeight: paintWeight,
      getNo: function () { return no; },
      getCurrent: function () { return current; },
      setCurrent: function (op) { current = op; paint(); },
      setNo: function (next) {
        no = next;
        noLabel.textContent = String(next);
        w.input.setAttribute('aria-label', '第 ' + next + ' 組重量');
        r.input.setAttribute('aria-label', '第 ' + next + ' 組次數');
        paint();
      }
    };
    row._api = api;
    return row;
  }

  /* ---------- 選動作（網站上的機器名稱，或自己打） ---------- */
  var pickerDone = null;
  var pickerSwapFrom = null; // 換動作時記原本動作，選單把同主要肌群的排前面；加動作時是 null，照舊不分組
  function openPicker(title, value, done, swapFrom) {
    pickerDone = done;
    pickerSwapFrom = swapFrom || null;
    $('picker-title').textContent = title;
    var input = $('picker-input');
    input.value = value || '';
    paintPicker();
    $('picker').hidden = false;
    setTimeout(function () { input.focus(); input.select(); }, 50);
  }
  function closePicker() {
    $('picker').hidden = true;
    pickerDone = null;
    pickerSwapFrom = null;
  }
  function primaryRegions(name) {
    return T.primaryRegions(name, window.DAYS, window.MUSCLES);
  }
  function paintPicker() {
    var q = $('picker-input').value.trim().toLowerCase();
    var box = $('picker-list');
    box.textContent = '';
    // 搜尋照舊篩全部動作；換動作時再把篩完的結果分成同肌群、其他動作兩段。
    var names = exerciseNames().filter(function (n) { return !q || n.toLowerCase().indexOf(q) >= 0; });
    function item(n) {
      var b = make('button', 'picker-item', n);
      b.type = 'button';
      b.addEventListener('click', function () { choose(n); });
      box.appendChild(b);
    }
    var base = pickerSwapFrom ? (primaryRegions(pickerSwapFrom.name) || primaryRegions(pickerSwapFrom.planned)) : null;
    if (!base || !base.length) { names.slice(0, 40).forEach(item); return; }
    var same = [], other = [];
    names.forEach(function (n) {
      var regions = primaryRegions(n);
      var hit = regions && regions.some(function (r) { return base.indexOf(r) >= 0; });
      (hit ? same : other).push(n);
    });
    if (!same.length) { names.slice(0, 40).forEach(item); return; }
    var shown = 0;
    [['同肌群', same], ['其他動作', other]].forEach(function (group) {
      if (!group[1].length || shown >= 40) return;
      box.appendChild(make('p', 'picker-group', group[0]));
      group[1].slice(0, 40 - shown).forEach(function (n) { item(n); shown += 1; });
    });
  }
  function choose(name) {
    name = String(name || '').trim();
    if (!name) { $('picker-input').focus(); return; }
    var done = pickerDone;
    closePicker();
    if (done) done(name);
  }
  function addExercise() {
    openPicker('加一個菜單上沒有的動作', '', function (name) {
      var e = readEdits();
      var key = 'x' + Date.now().toString(36);
      e.added.push({ key: key, name: name, day: $('today-day').textContent || '' });
      saveEdits(e);
      openCard = key;
      rerenderCard(key);
      $('entry-' + encodeURIComponent(key)).querySelector('input').focus({ preventScroll: true });
      toast('已加入「' + name + '」');
    });
  }

  /* ---------- 小動畫。anime.js 沒載入、或系統要求減少動態時，沿用原本的 CSS。 ---------- */
  function motionOn() {
    try {
      return !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (err) { return true; }
  }
  function animeApi() {
    var lib = window.anime;
    if (!lib || typeof lib.animate !== 'function') return null;
    return lib;
  }
  // 彈簧收尾比眼睛覺得「停了」還久，文字會停在次像素縮放上變糊。感覺完成就收到終點。
  function springTo(targets, props, bounce, ms, tail) {
    var api = animeApi();
    if (!api || !motionOn() || targets == null) return null;
    var perceived = Math.max(180, Math.min(ms || 420, 600));
    var ease = 'outBack';
    try {
      if (typeof api.spring === 'function') ease = api.spring({ bounce: bounce == null ? 0.32 : bounce, duration: perceived });
    } catch (err) { ease = 'outBack'; }
    var params = { ease: ease };
    Object.keys(props).forEach(function (key) {
      if (props[key] != null) params[key] = props[key];
    });
    var anim = null;
    try { anim = api.animate(targets, params); } catch (err) { return null; }
    setTimeout(function () {
      try { if (anim && !anim.completed && !anim.cancelled) anim.complete(); } catch (err) {}
    }, perceived + (tail || 0) + 40);
    return anim;
  }
  function playAnim(targets, params) {
    var api = animeApi();
    if (!api || !motionOn() || targets == null) return null;
    try { return api.animate(targets, params); } catch (err) { return null; }
  }
  function bumpSteps(el) {
    if (!el || !motionOn()) return;
    el.classList.remove('is-steps-pop');
    if (!animeApi()) {
      void el.offsetWidth;
      el.classList.add('is-steps-pop');
      return;
    }
    var token = ++stepsBumpToken;
    var anim = playAnim(el, {
      scale: [
        { to: 1.12, duration: 160, ease: 'outQuad' },
        { to: 1, duration: 200, ease: 'outQuad' }
      ]
    });
    if (!anim) {
      void el.offsetWidth;
      el.classList.add('is-steps-pop');
      return;
    }
    setTimeout(function () {
      if (token !== stepsBumpToken) return;
      el.style.transform = '';
    }, 420);
  }
  function bumpNumber(el) {
    if (!el || !motionOn()) return;
    if (!animeApi()) {
      el.classList.remove('is-num-bump');
      void el.offsetWidth;
      el.classList.add('is-num-bump');
      return;
    }
    // 先放大再收回，峰值留在中段，才不會在一幀裡結束。
    playAnim(el, {
      scale: [
        { to: 1.28, duration: 240, ease: 'outBack' },
        { to: 1, duration: 280, ease: 'outQuad' }
      ]
    });
  }
  function noteBump(part) {
    if (!part || part.input.value === part.seen) return;
    part.seen = part.input.value;
    // 正在打字時不縮放輸入框，iPhone 會把全選和游標弄亂。離開欄位再補一次。
    if (document.activeElement === part.input) {
      part.pendingBump = true;
      return;
    }
    part.pendingBump = false;
    bumpNumber(part.wrap);
  }
  function popSet(row, btn) {
    if (!row || !motionOn()) return;
    bumpNumber(row.querySelector('.tx-no'));
    if (!animeApi()) {
      row.classList.remove('is-anime');
      row.classList.remove('is-pop');
      void row.offsetWidth;
      row.classList.add('is-pop');
      return;
    }
    row.classList.add('is-anime');
    row.style.transform = 'scale(0.92)';
    if (btn) btn.style.transform = 'scale(0.45)';
    var rowAnim = springTo(row, { scale: 1 }, 0.42, 480);
    var btnAnim = btn ? springTo(btn, { scale: 1 }, 0.55, 520) : null;
    if (!rowAnim && !btnAnim) {
      row.classList.remove('is-anime');
      row.classList.add('is-pop');
    }
  }
  function popCard(node) {
    if (!node || !motionOn()) return;
    if (revealAnim) {
      try { if (!revealAnim.completed) revealAnim.complete(); } catch (err) {}
      revealAnim = null;
    }
    node.classList.remove('is-just-done');
    var head = node.querySelector('.tx-head');
    var badge = node.querySelector('.tx-check');
    if (!animeApi()) {
      void node.offsetWidth;
      node.classList.add('is-just-done');
      return;
    }
    if (head) head.style.transform = 'scale(0.94)';
    if (badge) { badge.style.opacity = '0'; badge.style.transform = 'scale(0.4)'; }
    var bounced = springTo(head || node, { scale: 1 }, 0.4, 480);
    if (badge) {
      if (!springTo(badge, { scale: 1, opacity: 1 }, 0.5, 520)) {
        badge.style.opacity = '';
        badge.style.transform = '';
      }
    }
    if (!bounced) {
      void node.offsetWidth;
      node.classList.add('is-just-done');
    }
  }
  function revealCards(list) {
    var cards = [];
    var nodes = list ? list.children : [];
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].classList && nodes[i].classList.contains('tx-card')) cards.push(nodes[i]);
    }
    if (!cards.length || !motionOn()) return;
    var api = animeApi();
    if (!api) {
      cards.forEach(function (card, index) {
        card.classList.add('is-enter');
        card.style.animationDelay = Math.min(index, 8) * 36 + 'ms';
      });
      return;
    }
    var gap = 80;
    cards.forEach(function (card) {
      card.style.opacity = '0';
      card.style.transform = 'translateY(16px)';
    });
    revealAnim = springTo(cards, {
      opacity: 1,
      y: 0,
      delay: api.stagger(gap)
    }, 0.28, 520, Math.min(cards.length - 1, 6) * gap);
    if (!revealAnim) cards.forEach(function (card) { card.style.opacity = ''; card.style.transform = ''; });
  }
  function maybeReveal(list) {
    if (!state.data) return;
    var fresh = revealedDate !== state.data.date;
    var still = revealStarted && (Date.now() - revealStarted < 560);
    if (!fresh && !still) return;
    revealedDate = state.data.date;
    revealStarted = Date.now();
    revealCards(list);
  }

  function burst(box) {
    if (!box) return;
    box.textContent = '';
    if (!motionOn()) return;
    var colors = ['#baf598', '#80cb75', '#73cdb6', '#eff6f3'];
    for (var i = 0; i < 18; i++) {
      var bit = make('i', 'done-bit');
      bit.style.left = (6 + Math.random() * 88) + '%';
      bit.style.background = colors[i % colors.length];
      bit.style.animationDelay = (Math.random() * 0.18) + 's';
      bit.style.animationDuration = (0.9 + Math.random() * 0.45) + 's';
      box.appendChild(bit);
    }
  }
  function burstAnime(api, box) {
    if (!box || !api) return false;
    box.textContent = '';
    var colors = ['#baf598', '#80cb75', '#73cdb6', '#eff6f3'];
    var bits = [];
    var plan = [];
    var count = 34;
    var i;
    for (i = 0; i < count; i++) {
      var bit = make('i', 'done-bit is-live');
      var angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      var dist = 88 + Math.random() * 70;
      bit.style.left = '50%';
      bit.style.top = '58px';
      bit.style.marginLeft = '-5px';
      bit.style.marginTop = '-6px';
      bit.style.width = (6 + (i % 4) * 2) + 'px';
      bit.style.height = (8 + (i % 5) * 2) + 'px';
      bit.style.borderRadius = (i % 3 === 0) ? '50%' : '2px';
      bit.style.background = colors[i % colors.length];
      bit.style.opacity = '1';
      bit.style.animation = 'none';
      box.appendChild(bit);
      bits.push(bit);
      plan.push({
        x: Math.cos(angle) * dist,
        y: Math.sin(angle) * dist,
        rot: Math.random() * 520 - 260
      });
    }
    // 同一段動畫裡飛出去再淡掉。分成兩段的話，後一段會把前一段停住。
    var fly = playAnim(bits, {
      x: function (el, index) { return plan[index].x; },
      y: function (el, index) { return plan[index].y; },
      rotate: function (el, index) { return plan[index].rot; },
      scale: [0.45, 1],
      opacity: [1, 1, 0],
      delay: api.stagger(16, { from: 'center' }),
      duration: 1200,
      ease: 'linear'
    });
    if (!fly) { box.textContent = ''; return false; }
    return true;
  }
  function showDone() {
    cancelRest();
    var box = $('done-modal');
    if (!box) return;
    var summary = T.sessionSummary(dayLogs());
    var line = $('done-summary');
    if (line) line.textContent = T.summaryLine(summary);
    var card = box.querySelector('.done-card');
    var bits = $('done-bits');
    var api = motionOn() ? animeApi() : null;
    box.hidden = false;
    if (api && card) {
      box.classList.add('is-motion');
      card.style.animation = 'none';
      card.style.opacity = '0';
      card.style.transform = 'scale(0.72)';
      var entered = springTo(card, { scale: 1, opacity: 1 }, 0.45, 560);
      if (!entered || !burstAnime(api, bits)) {
        if (!entered) {
          box.classList.remove('is-motion');
          card.style.animation = '';
          card.style.opacity = '';
          card.style.transform = '';
        }
        if (!entered || !bits || !bits.childNodes.length) burst(bits);
      }
    } else {
      box.classList.remove('is-motion');
      if (card) { card.style.animation = ''; card.style.opacity = ''; card.style.transform = ''; }
      burst(bits);
    }
    var ok = $('done-ok');
    if (ok) ok.focus();
  }
  function closeDone() {
    var box = $('done-modal');
    if (!box) return;
    box.hidden = true;
    box.classList.remove('is-motion');
    var card = box.querySelector('.done-card');
    if (card) { card.style.animation = ''; card.style.opacity = ''; card.style.transform = ''; }
    var bits = $('done-bits');
    if (bits) bits.textContent = '';
  }

  var toastTimer = null;
  function toast(text) {
    var node = $('today-toast');
    node.textContent = text;
    node.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.classList.remove('is-show'); }, 2200);
  }

  /* ---------- 休息倒數 ---------- */
  function startRest(sec, record) {
    unlockAudio();
    var startedAt = Date.parse(record.at);
    var rest = {
      id: record.id, date: record.date, exercise: record.exercise, startedAt: startedAt,
      endAt: startedAt + sec * 1000, total: sec * 1000, fired: false,
      label: record.exercise + ' · 第 ' + record.set + ' 組後'
    };
    writeJson(KEY_REST, rest);
    scheduleBeep(rest.endAt);
    showRest();
  }
  function showRest() {
    var rest = readJson(KEY_REST, null);
    var sheet = $('rest');
    if (!rest) { sheet.hidden = true; stopTicking(); stopRing(); return; }
    if (rest.date !== state.date || T.elapsedRest(rest, Date.now()) == null) { cancelRest(); return; }
    sheet.hidden = false;
    tick();
    if (!restTimer) restTimer = setInterval(tick, 250);
  }
  function stopTicking() {
    clearInterval(restTimer);
    restTimer = null;
  }
  function stopRing() {
    if (ringRun && ringRun.anim) {
      try { ringRun.anim.cancel(); } catch (err) {}
    }
    ringRun = null;
  }
  // 每次 tick 把環追到「現在剩下多少」的位置。duration 只補這 250ms 的空隙，終點一律用時間戳重算。
  function paintRing(rest, now) {
    var ring = $('rest-ring');
    var sheet = $('rest');
    if (!ring || !rest) return;
    var left = T.remainingMs(rest.endAt, now);
    var dash = T.ringDash(left, rest.total, 54);
    ring.style.strokeDasharray = String(dash.length);
    var api = motionOn() ? animeApi() : null;
    if (!api) {
      stopRing();
      if (sheet) sheet.classList.remove('is-smooth');
      ring.style.transition = '';
      ring.style.strokeDashoffset = String(dash.offset);
      return;
    }
    if (sheet) sheet.classList.add('is-smooth');
    ring.style.transition = 'none';
    var from = ringRun ? ringRun.offset : parseFloat(ring.style.strokeDashoffset);
    if (!isFinite(from)) from = dash.offset;
    stopRing();
    if (left <= 0 || Math.abs(from - dash.offset) < 0.35) {
      ring.style.strokeDashoffset = String(dash.offset);
      ringRun = { anim: null, offset: dash.offset };
      return;
    }
    var state = { offset: from };
    var anim = api.animate(state, {
      offset: dash.offset,
      duration: 280,
      ease: 'linear',
      onUpdate: function () { ring.style.strokeDashoffset = String(state.offset); }
    });
    ringRun = { anim: anim, get offset() { return state.offset; } };
  }
  function pulseRest() {
    var dial = document.querySelector('#rest .rest-dial');
    if (!dial) return;
    var beat = {
      scale: [
        { to: 1.24, duration: 220, ease: 'outBack' },
        { to: 1, duration: 280, ease: 'outQuad' }
      ]
    };
    if (!playAnim(dial, beat)) return;
    setTimeout(function () {
      var sheet = $('rest');
      if (!sheet || sheet.hidden) return;
      playAnim(dial, beat);
    }, 520);
  }
  function tick() {
    var rest = readJson(KEY_REST, null);
    if (!rest) { showRest(); return; }
    var now = Date.now();
    var left = T.remainingMs(rest.endAt, now);
    $('rest-time').textContent = T.restText(rest.endAt, now);
    $('rest-minus').disabled = !left;
    var label = (left ? '' : '超時 · ') + rest.label;
    if ($('rest-label').textContent !== label) $('rest-label').textContent = label;
    // 環的位置跟這次算出的剩餘時間走；anime 只把兩次 tick 之間畫順，不自己計時。
    try { paintRing(rest, now); } catch (err) {}
    $('rest').classList.toggle('is-over', left <= 0);
    // 鎖屏或切到背景時先不要標成已響，回到前景再用時間戳補響。
    if (!T.alarmPending(rest, now) || document.visibilityState === 'hidden') return;
    rest.fired = true;
    writeJson(KEY_REST, rest);
    try { alarm(rest); } catch (err) {}
  }
  function adjustRest(delta) {
    var rest = readJson(KEY_REST, null);
    if (!rest) return;
    var now = Date.now();
    rest.endAt = T.shiftEnd(rest.endAt, delta, now);
    rest.total = Math.max(rest.total, rest.endAt - now);
    rest.fired = rest.endAt <= now;
    writeJson(KEY_REST, rest);
    if (rest.fired) clearScheduled();
    else scheduleBeep(rest.endAt);
    showRest();
  }
  function restOp(record, seconds) {
    return { op: 'rest', id: record.id, date: record.date, exercise: record.exercise, seconds: seconds };
  }
  function finishRest() {
    var rest = readJson(KEY_REST, null);
    var seconds = T.elapsedRest(rest, Date.now());
    if (!rest) return;
    cancelRest();
    if (seconds == null || rest.date !== state.date) return;
    var row = Array.from(document.querySelectorAll('#today-list .tx-set')).find(function (node) {
      var record = node._api.getCurrent();
      return record && record.id === rest.id && record.exercise === rest.exercise;
    });
    if (!row) return;
    row._api.getCurrent().actualRest = seconds;
    enqueue(restOp(rest, seconds));
  }
  function cancelRest() {
    if (!readJson(KEY_REST, null)) return;
    clearScheduled();
    localStorage.removeItem(KEY_REST);
    showRest();
  }
  // 必須在使用者點擊當下建立並 resume，iOS Safari 才准之後用 Web Audio 出聲。
  function unlockAudio() {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      if (!audio) audio = new Ctx();
      if (audio.state === 'suspended') audio.resume();
      if (!master) {
        // 提示音盡量大聲：先把音量推滿，再用壓縮器擋住爆音，健身房裡才聽得到。
        master = audio.createGain();
        master.gain.value = 1;
        var comp = audio.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 14;
        comp.attack.value = 0.002;
        comp.release.value = 0.18;
        master.connect(comp);
        comp.connect(audio.destination);
      }
      if (!keepAlive) {
        var osc = audio.createOscillator();
        var gain = audio.createGain();
        gain.gain.value = 0.00001;
        osc.frequency.value = 1;
        osc.connect(gain).connect(audio.destination);
        osc.start();
        keepAlive = osc;
      }
    } catch (err) {}
  }
  function clearScheduled() {
    scheduledNodes.forEach(function (node) { try { node.stop(); } catch (err) {} });
    scheduledNodes = [];
    scheduledEnd = 0;
  }
  // 休息結束：嗶 5 聲，最後一聲拉長又更高。音量推到接近上限並整段維持（不慢慢變小），
  // 再疊一層高八度泛音，手機小喇叭在吵雜環境裡比較穿得過去。
  function tone(when, track) {
    if (!audio) return;
    var beeps = [
      { at: 0, freq: 1046, dur: 0.22 },
      { at: 0.3, freq: 1046, dur: 0.22 },
      { at: 0.6, freq: 1046, dur: 0.22 },
      { at: 0.9, freq: 1046, dur: 0.22 },
      { at: 1.2, freq: 1568, dur: 0.6 }
    ];
    beeps.forEach(function (beep) {
      var at = when + beep.at;
      [
        { type: 'triangle', freq: beep.freq, peak: 0.95 },
        { type: 'sine', freq: beep.freq * 2, peak: 0.35 }
      ].forEach(function (voice) {
        var osc = audio.createOscillator();
        var gain = audio.createGain();
        osc.type = voice.type;
        osc.frequency.setValueAtTime(voice.freq, at);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(voice.peak, at + 0.012);
        gain.gain.setValueAtTime(voice.peak, at + beep.dur - 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + beep.dur);
        osc.connect(gain).connect(master || audio.destination);
        osc.start(at);
        osc.stop(at + beep.dur + 0.02);
        if (track) scheduledNodes.push(osc);
      });
    });
  }
  function scheduleBeep(endAt) {
    clearScheduled();
    if (!audio) return;
    var delay = (endAt - Date.now()) / 1000;
    if (!(delay > 0.05)) return;
    try {
      tone(audio.currentTime + delay, true);
      scheduledEnd = endAt;
    } catch (err) { scheduledEnd = 0; }
  }
  function playBeepNow() {
    if (!audio) return;
    var start = function () { try { tone(audio.currentTime + 0.02, false); } catch (err) {} };
    if (audio.state === 'suspended') {
      var pending = audio.resume();
      if (pending && pending.then) pending.then(start, start);
      else start();
    } else start();
  }
  function vibrate() {
    try {
      if (typeof navigator.vibrate === 'function') navigator.vibrate([300, 80, 300, 80, 300, 80, 300, 80, 600]);
    } catch (err) {}
  }
  function flash() {
    var node = $('rest-flash');
    var sheet = $('rest');
    if (sheet) {
      sheet.classList.remove('is-alert');
      void sheet.offsetWidth;
      sheet.classList.add('is-alert');
      pulseRest();
    }
    if (!node) return;
    node.hidden = false;
    node.classList.remove('is-on');
    void node.offsetWidth;
    node.classList.add('is-on');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(function () {
      node.hidden = true;
      node.classList.remove('is-on');
    }, 1500);
  }
  function alarm(rest) {
    vibrate();
    flash();
    var due = scheduledEnd && Math.abs(scheduledEnd - rest.endAt) < 80;
    var suspended = !!(audio && audio.state === 'suspended');
    if (!due || alertOnVisible || suspended) {
      clearScheduled();
      playBeepNow();
    }
    alertOnVisible = false;
  }
  function onReturn() {
    var rest = readJson(KEY_REST, null);
    if (rest && T.alarmPending(rest, Date.now())) alertOnVisible = true;
    if (audio && audio.state === 'suspended') {
      var pending = audio.resume();
      if (pending && pending.catch) pending.catch(function () {});
    }
    showRest();
    flush();
    if (rest) keepAwake();
  }

  /* ---------- 螢幕常亮 ---------- */
  function keepAwake() {
    if (wakeLock || !navigator.wakeLock || document.visibilityState !== 'visible') return;
    navigator.wakeLock.request('screen').then(function (lock) {
      wakeLock = lock;
      lock.addEventListener('release', function () { wakeLock = null; });
    }, function () {});
  }

  // 今日已完成組數與上次訓練預填仍需讀取試算表紀錄。
  function loadRecords() {
    return getJson({ action: 'records' }).then(function (data) {
      if (!Array.isArray(data.records)) return null;
      writeJson(KEY_RECORDS, data.records);
      return data.records;
    }, function () { return null; });
  }

  // 舊書籤也留在今日訓練；改網址時不重載，保留填到一半的組數。
  function normalizeRoute() {
    if (location.hash !== '#today' || (history.state && history.state.workoutSheet)) {
      history.replaceState(null, '', '#today');
    }
  }

  function init() {
    if (!$('panel-today') || !T) return;
    restoreCacheCounters();
    initialRecords = loadRecords();
    $('today-prev').addEventListener('click', function () { step(-1); });
    $('today-next').addEventListener('click', function () { step(1); });
    $('today-pick').addEventListener('change', function (e) { load(e.target.value); });
    $('today-retry').addEventListener('click', function () { load(state.date); });
    $('today-sync').addEventListener('click', function () { if (state.error) load(state.date); flush(); });
    $('steps-sync').addEventListener('click', function () { load(state.date); });
    $('rest-minus').addEventListener('click', function () { adjustRest(-15); });
    $('rest-plus').addEventListener('click', function () { adjustRest(15); });
    $('rest-skip').addEventListener('click', finishRest);
    $('rest-next').addEventListener('click', finishRest);
    $('today-add-ex').addEventListener('click', addExercise);
    $('undo-btn').addEventListener('click', function () {
      var action = undoAction;
      hideUndo();
      if (action) action();
    });
    $('picker-input').addEventListener('input', paintPicker);
    $('picker-form').addEventListener('submit', function (e) { e.preventDefault(); choose($('picker-input').value); });
    $('picker-cancel').addEventListener('click', closePicker);
    $('done-ok').addEventListener('click', closeDone);
    $('done-modal').addEventListener('click', function (e) {
      if (e.target === $('done-modal')) closeDone();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && $('done-modal') && !$('done-modal').hidden) closeDone();
    });
    document.addEventListener('pointerdown', function () { unlockAudio(); }, { passive: true });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') onReturn();
    });
    window.addEventListener('pageshow', function (e) {
      if (e.persisted) onReturn();
    });
    window.addEventListener('online', flush);
    setInterval(function () { if (queue().length) flush(); }, 30000);
    normalizeRoute();
    window.addEventListener('hashchange', normalizeRoute);
    load(null);
    showRest();
    flush();
    if (readJson(KEY_REST, null)) keepAwake();
  }
  function step(dir) {
    var dates = knownDates();
    var current = (state.data && state.data.date) || state.date;
    var idx = dates.map(function (d) { return d.date; }).indexOf(current) + dir;
    if (dates[idx]) load(dates[idx].date);
  }

  init();
})();
