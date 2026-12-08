// 今日訓練：讀試算表「菜單」，每組填重量和次數，按完成寫回「紀錄」，並開始組間休息倒數。
(function () {
  'use strict';
  // Apps Script 網頁應用程式（試算表「健身紀錄 workout-log」）的 /exec 網址。
  var SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzSymt5VIeszrfpBFbBAP7dCKQ8QizmnXb-XqA6J5PVrlTNA8egX3K6lQz-t9gbmPs6kA/exec';
  var KEY_QUEUE = 'workout-map.queue';
  var KEY_CACHE = 'workout-map.menu-cache';
  var KEY_REST = 'workout-map.rest';
  var KEY_RECORDS = 'workout-map.sheet-records';
  var T = window.WMTrain;
  var UNIT = { lb: '磅', kg: '公斤' };
  var WEEK = '日一二三四五六';

  var state = { data: null, date: null, loading: false, error: '', active: false };
  var restTimer = null;
  var wakeLock = null;
  var audio = null;
  var flushing = false;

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
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (err) {}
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
  function unitWord(u) { return UNIT[u] || u; }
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
  function queue() { return readJson(KEY_QUEUE, []); }
  function enqueue(op) {
    op.v = Date.now() + Math.random();
    applyLocal(op);
    writeJson(KEY_QUEUE, T.queueAdd(queue(), op));
    return flush();
  }
  // 先把這組記進手機裡的當天紀錄，切頁或重畫時才不會不見。
  function applyLocal(op) {
    var data = state.data;
    if (!data || data.date !== op.date) return;
    data.logged = (data.logged || []).filter(function (r) { return r.id !== op.id; });
    if (op.op === 'log') data.logged.push(op);
    var cache = readJson(KEY_CACHE, {});
    cache[data.date] = data;
    writeJson(KEY_CACHE, cache);
  }
  function flush() {
    var pending = queue();
    if (flushing || !pending.length) { paintSync(); return Promise.resolve(); }
    flushing = true;
    paintSync();
    return postOps(pending).then(function () {
      writeJson(KEY_QUEUE, T.queueDrop(queue(), pending));
      loadRecords();
    }, function () {}).then(function () {
      flushing = false;
      paintSync();
    });
  }
  function paintSync() {
    var node = $('today-sync');
    if (!node) return;
    var n = queue().length;
    node.className = 'today-sync' + (n ? ' is-pending' : '');
    node.textContent = flushing ? '同步中…' : n ? n + ' 組還沒送出，有網路會自動補送（點這裡重送）' : (state.error ? '' : '已同步到試算表');
  }

  /* ---------- 資料 ---------- */
  function load(date) {
    state.loading = true;
    state.error = '';
    if (date) state.date = date;
    var cache = readJson(KEY_CACHE, {});
    var cached = cache[state.date || 'default'];
    if (cached) { state.data = cached; }
    render();
    var params = { action: 'menu', today: todayIso() };
    if (state.date) params.date = state.date;
    return getJson(params).then(function (data) {
      state.data = data;
      state.date = data.date;
      cache[data.date] = data;
      if (!date) cache['default'] = data;
      writeJson(KEY_CACHE, cache);
    }, function (err) {
      state.error = err.message;
    }).then(function () {
      state.loading = false;
      render();
    });
  }

  // 伺服器上的紀錄加上還沒送出的佇列，得到每一組目前的狀態。
  function setRecords() {
    var map = {};
    var date = state.data && state.data.date;
    ((state.data && state.data.logged) || []).forEach(function (r) { map[r.exercise + '|' + r.set] = r; });
    queue().forEach(function (op) {
      if (op.date !== date) return;
      var key = op.exercise + '|' + op.set;
      if (op.op === 'log') map[key] = op;
      else if (map[key] && map[key].id === op.id) delete map[key];
    });
    return map;
  }

  function lastFor(item) {
    var data = state.data;
    return (data.last && data.last[item.exercise]) || T.lastFromLog(window.TRAINING_LOG, item.exercise, data.date);
  }

  /* ---------- 畫面 ---------- */
  function render() {
    if (!state.active) return;
    var list = $('today-list');
    var data = state.data;
    $('today-error').hidden = !state.error;
    $('today-error-text').textContent = state.error ? '讀不到最新菜單：' + state.error + (data ? '。先顯示上次存在手機的菜單。' : '。') : '';
    paintDates();
    paintSync();
    list.textContent = '';
    if (!data) {
      list.appendChild(make('li', 'today-empty', state.loading ? '讀取菜單中…' : '還沒有菜單。'));
      return;
    }
    if (!data.items.length) {
      list.appendChild(make('li', 'today-empty', '這天沒有菜單。請 Luna 在試算表「菜單」分頁寫進去。'));
      return;
    }
    var records = setRecords();
    data.items.forEach(function (item) { list.appendChild(exerciseCard(item, records)); });
  }

  function paintDates() {
    var data = state.data;
    var dates = (data && data.dates) || [];
    var idx = data ? dates.map(function (d) { return d.date; }).indexOf(data.date) : -1;
    var cur = idx >= 0 ? dates[idx] : null;
    $('today-date').textContent = data ? shortDate(data.date) + (data.date === todayIso() ? ' 今天' : '') : '—';
    $('today-day').textContent = cur ? cur.day : '';
    $('today-prev').disabled = idx <= 0;
    $('today-next').disabled = idx < 0 || idx >= dates.length - 1;
    var pick = $('today-pick');
    pick.textContent = '';
    dates.forEach(function (d) {
      var opt = make('option', null, shortDate(d.date) + ' ' + d.day);
      opt.value = d.date;
      if (data && d.date === data.date) opt.selected = true;
      pick.appendChild(opt);
    });
  }

  function exerciseCard(item, records) {
    var card = make('li', 'tx-card');
    var head = make('div', 'tx-head');
    head.appendChild(make('h3', 'tx-name', item.exercise));
    head.appendChild(make('span', 'tx-meta', item.sets + ' 組 × ' + (item.reps || '?') + ' 下'));
    card.appendChild(head);
    var info = make('p', 'tx-info', '休息 ' + item.rest + ' 秒' + (item.perSide ? ' · 重量是單邊' : ''));
    card.appendChild(info);
    var last = lastFor(item);
    if (last) card.appendChild(make('p', 'tx-last', '上次 ' + shortDate(last.date) + '：' + T.formatLast(last, unitWord)));
    if (item.note) card.appendChild(make('p', 'tx-note', item.note));

    var extra = Object.keys(records).filter(function (k) {
      return k.indexOf(item.exercise + '|') === 0;
    }).map(function (k) { return Number(k.split('|').pop()); });
    var count = Math.max(item.sets, Math.max.apply(null, [0].concat(extra)));
    var rows = make('ol', 'tx-sets');
    for (var n = 1; n <= count; n++) rows.appendChild(setRow(item, n, records[item.exercise + '|' + n], last));
    card.appendChild(rows);
    var add = make('button', 'tx-add', '＋ 加一組');
    add.type = 'button';
    add.addEventListener('click', function () {
      rows.appendChild(setRow(item, rows.children.length + 1, null, last));
    });
    card.appendChild(add);
    return card;
  }

  function numberInput(label, value, step, unit) {
    var wrap = make('label', 'tx-field');
    var input = make('input', 'tx-input');
    input.type = 'number';
    input.inputMode = 'decimal';
    input.step = step;
    input.min = '0';
    input.value = value === '' || value == null ? '' : value;
    input.setAttribute('aria-label', label);
    wrap.appendChild(input);
    wrap.appendChild(make('span', 'tx-unit', unit));
    return { wrap: wrap, input: input };
  }

  function setRow(item, n, record, last) {
    var row = make('li', 'tx-set');
    var pre = T.prefill(item, last, n);
    var w = numberInput('第 ' + n + ' 組重量', record ? record.weight : pre.weight, 'any', unitWord(item.unit));
    var r = numberInput('第 ' + n + ' 組次數', record ? record.reps : pre.reps, '1', '下');
    r.input.inputMode = 'numeric';
    var btn = make('button', 'tx-done');
    btn.type = 'button';
    row.appendChild(make('span', 'tx-no', String(n)));
    row.appendChild(w.wrap);
    row.appendChild(r.wrap);
    row.appendChild(btn);

    var current = record || null;
    function paint(mode) {
      row.classList.toggle('is-done', !!current && mode !== 'edit');
      btn.classList.remove('is-busy');
      btn.textContent = mode === 'busy' ? '' : current ? (mode === 'edit' ? '更新' : '✓') : '完成';
      if (mode === 'busy') btn.classList.add('is-busy');
      btn.setAttribute('aria-label', current && mode !== 'edit' ? '第 ' + n + ' 組已完成，點一下撤銷' : '第 ' + n + ' 組完成');
    }
    paint();
    function changed() {
      if (current) paint(Number(w.input.value) !== Number(current.weight) || Number(r.input.value) !== Number(current.reps) ? 'edit' : '');
    }
    w.input.addEventListener('input', changed);
    r.input.addEventListener('input', changed);

    btn.addEventListener('click', function () {
      unlockAudio();
      keepAwake();
      var editing = btn.textContent === '更新';
      if (current && !editing) {
        enqueue({ op: 'delete', id: current.id, date: state.data.date, exercise: item.exercise, set: n });
        current = null;
        paint();
        toast('已撤銷第 ' + n + ' 組');
        return;
      }
      var reps = Number(r.input.value);
      if (!(reps > 0)) { r.input.focus(); toast('請先填次數'); return; }
      var op = {
        op: 'log', id: current ? current.id : newId(), at: new Date().toISOString(),
        date: state.data.date, day: item.day, exercise: item.exercise, set: n,
        weight: w.input.value === '' ? '' : Number(w.input.value), unit: item.unit, reps: reps
      };
      current = op;
      paint('busy');
      enqueue(op).then(function () { paint(); });
      if (!editing) startRest(item.rest, item.exercise + ' 第 ' + n + ' 組完成');
    });
    return row;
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
  function startRest(sec, label) {
    var rest = { endAt: Date.now() + sec * 1000, total: sec * 1000, label: label, fired: false };
    writeJson(KEY_REST, rest);
    showRest();
  }
  function showRest() {
    var rest = readJson(KEY_REST, null);
    var sheet = $('rest');
    if (!rest || (rest.fired && Date.now() - rest.endAt > 3000)) { sheet.hidden = true; stopTicking(); return; }
    sheet.hidden = false;
    $('rest-label').textContent = rest.label;
    tick();
    if (!restTimer) restTimer = setInterval(tick, 250);
  }
  function stopTicking() {
    clearInterval(restTimer);
    restTimer = null;
  }
  function tick() {
    var rest = readJson(KEY_REST, null);
    if (!rest) return;
    var left = T.remainingMs(rest.endAt, Date.now());
    $('rest-time').textContent = left > 0 ? T.clockText(left) : '時間到';
    var ring = $('rest-ring');
    var len = 2 * Math.PI * 54;
    ring.style.strokeDasharray = len;
    ring.style.strokeDashoffset = len * (1 - left / Math.max(rest.total, 1));
    $('rest').classList.toggle('is-over', left <= 0);
    if (left <= 0 && !rest.fired) {
      rest.fired = true;
      writeJson(KEY_REST, rest);
      alarm();
      setTimeout(showRest, 3100);
    }
  }
  function adjustRest(delta) {
    var rest = readJson(KEY_REST, null);
    if (!rest) return;
    var now = Date.now();
    rest.endAt = T.shiftEnd(rest.endAt, delta, now);
    rest.total = Math.max(rest.total, rest.endAt - now);
    rest.fired = rest.endAt <= now;
    writeJson(KEY_REST, rest);
    showRest();
  }
  function skipRest() {
    localStorage.removeItem(KEY_REST);
    showRest();
  }
  function unlockAudio() {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audio) audio = new Ctx();
    if (audio.state === 'suspended') audio.resume();
  }
  function alarm() {
    if (navigator.vibrate) navigator.vibrate([300, 120, 300, 120, 300]);
    if (!audio) return;
    [0, 0.25, 0.5].forEach(function (offset) {
      var osc = audio.createOscillator();
      var gain = audio.createGain();
      var at = audio.currentTime + offset;
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.4, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
      osc.connect(gain).connect(audio.destination);
      osc.start(at);
      osc.stop(at + 0.2);
    });
  }

  /* ---------- 螢幕常亮 ---------- */
  function keepAwake() {
    if (!state.active || wakeLock || !navigator.wakeLock || document.visibilityState !== 'visible') return;
    navigator.wakeLock.request('screen').then(function (lock) {
      wakeLock = lock;
      lock.addEventListener('release', function () { wakeLock = null; });
    }, function () {});
  }

  /* ---------- 試算表紀錄給「訓練紀錄」分頁 ---------- */
  function publishRecords(records) {
    window.WM_SHEET_LOG = T.recordsToSessions(records);
    window.dispatchEvent(new Event('wm:sheet-log'));
  }
  function loadRecords() {
    getJson({ action: 'records' }).then(function (data) {
      writeJson(KEY_RECORDS, data.records);
      publishRecords(data.records);
    }, function () {});
  }

  /* ---------- 進出分頁 ---------- */
  function show() {
    var first = !state.data && !state.loading;
    state.active = true;
    if (first) load(null);
    else render();
    showRest();
    flush();
    if (readJson(KEY_REST, null)) keepAwake();
  }
  function hide() {
    state.active = false;
    if (wakeLock) wakeLock.release().catch(function () {});
  }

  function init() {
    if (!$('panel-today') || !T) return;
    publishRecords(readJson(KEY_RECORDS, []));
    loadRecords();
    $('today-prev').addEventListener('click', function () { step(-1); });
    $('today-next').addEventListener('click', function () { step(1); });
    $('today-pick').addEventListener('change', function (e) { load(e.target.value); });
    $('today-retry').addEventListener('click', function () { load(state.date); });
    $('today-sync').addEventListener('click', function () { flush(); });
    $('rest-minus').addEventListener('click', function () { adjustRest(-15); });
    $('rest-plus').addEventListener('click', function () { adjustRest(15); });
    $('rest-skip').addEventListener('click', skipRest);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      showRest();
      flush();
      if (readJson(KEY_REST, null)) keepAwake();
    });
    window.addEventListener('online', flush);
    setInterval(function () { if (queue().length) flush(); }, 30000);
    window.WMToday = { show: show, hide: hide };
  }
  function step(dir) {
    var dates = (state.data && state.data.dates) || [];
    var idx = dates.map(function (d) { return d.date; }).indexOf(state.data.date) + dir;
    if (dates[idx]) load(dates[idx].date);
  }

  init();
})();
