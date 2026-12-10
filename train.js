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

  var state = { data: null, date: null, loading: false, error: '', active: false };
  var restTimer = null;
  var wakeLock = null;
  var audio = null;
  var keepAlive = null;
  var scheduledNodes = [];
  var scheduledEnd = 0;
  var alertOnVisible = false;
  var flashTimer = null;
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

  function allRecords() { return readJson(KEY_RECORDS, []); }

  function lastFor(name) {
    var date = state.data.date;
    return T.lastFromRecords(allRecords(), name, date) ||
      (state.data.last && state.data.last[name]) || T.lastFromLog(window.TRAINING_LOG, name, date);
  }

  /* ---------- 當天的臨時修改（換動作、加動作、單位、每邊），存在手機 ---------- */
  function readEdits() {
    var all = readJson(KEY_EDITS, {});
    var e = all[state.data.date] || {};
    e.rename = e.rename || {}; e.unit = e.unit || {}; e.perSide = e.perSide || {}; e.added = e.added || [];
    e.orders = e.orders || {};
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
    function add(n) { n = String(n || '').trim(); if (n && !seen[n]) { seen[n] = 1; out.push(n); } }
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

  function render() {
    if (!state.active) return;
    closeDone();
    var list = $('today-list');
    var data = state.data;
    $('today-error').hidden = !state.error;
    $('today-error-text').textContent = state.error ? '讀不到最新菜單：' + state.error + (data ? '。先顯示上次存在手機的菜單。' : '。') : '';
    paintDates();
    paintSync();
    list.textContent = '';
    $('today-add-ex').hidden = !data;
    if (!data) {
      list.appendChild(make('li', 'today-empty', state.loading ? '讀取菜單中…' : '還沒有菜單。'));
      return;
    }
    var records = setRecords();
    var cards = T.buildCards(data.items, readEdits(), Object.keys(records).map(function (k) { return records[k]; }));
    if (!cards.length) list.appendChild(make('li', 'today-empty', '這天沒有菜單。可以請 Luna 在試算表「菜單」分頁寫，或按下面「＋ 加一個動作」自己記。'));
    cards.forEach(function (card) { list.appendChild(exerciseCard(card, records)); });
  }

  function rerenderCard(key) {
    var old = document.querySelector('.tx-card[data-key="' + key.replace(/"/g, '\\"') + '"]');
    var records = setRecords();
    var cards = T.buildCards(state.data.items, readEdits(), Object.keys(records).map(function (k) { return records[k]; }));
    var card = cards.filter(function (c) { return c.key === key; })[0];
    if (!card) { render(); return; }
    var node = exerciseCard(card, records);
    if (old) old.parentNode.replaceChild(node, old);
    else $('today-list').appendChild(node);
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

  function loadText(unit, perSide) { return unit + (perSide ? ' 每邊' : ''); }

  function exerciseCard(card, records) {
    var node = make('li', 'tx-card' + (card.added ? ' is-extra' : ''));
    node.setAttribute('data-key', card.key);
    var last = lastFor(card.name);
    var setup = T.loadSetup(card, last);
    var head = make('div', 'tx-head');
    var title = make('h3', 'tx-name');
    title.appendChild(document.createTextNode(card.name));
    title.appendChild(make('span', 'tx-check', '✓ 完成'));
    head.appendChild(title);
    head.appendChild(make('span', 'tx-meta', card.added ? '自己加的' : card.sets + ' 組 × ' + (card.reps || '?')));
    node.appendChild(head);
    var coach = T.coachLabel(card);
    if (coach || card.note) {
      var note = make('p', 'tx-note');
      if (coach) note.appendChild(document.createTextNode(coach));
      if (card.note) {
        if (coach) note.appendChild(document.createElement('br'));
        note.appendChild(document.createTextNode(card.note));
      }
      node.appendChild(note);
    }
    if (card.planned && card.planned !== card.name) node.appendChild(make('p', 'tx-info', '菜單原本是：' + card.planned));
    var info = ['休息 ' + card.rest + ' 秒'].concat((card.extra || []).map(function (x) { return x.name + ' ' + x.value; }));
    node.appendChild(make('p', 'tx-info', info.join(' · ')));
    if (last) node.appendChild(make('p', 'tx-last', '上次 ' + shortDate(last.date) + '：' + T.formatLast(last)));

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
      openPicker('換成哪個動作？', card.name, function (name) {
        var e = readEdits(); e.rename[card.key] = name; saveEdits(e);
        rerenderCard(card.key);
        toast('已換成「' + name + '」');
      });
    });
    tools.appendChild(swap);
    node.appendChild(tools);

    var used = Object.keys(records).filter(function (k) {
      return k.slice(0, k.lastIndexOf('|')) === card.name;
    }).map(function (k) { return Number(k.split('|').pop()); });
    var count = Math.max(card.sets, Math.max.apply(null, [0].concat(used)));
    var rows = make('ol', 'tx-sets');
    for (var n = 1; n <= count; n++) rows.appendChild(setRow(card, setup, n, records[card.name + '|' + n], last, syncCard));
    node.appendChild(rows);
    var add = make('button', 'tx-add', '＋ 加一組');
    add.type = 'button';
    add.addEventListener('click', function () {
      rows.appendChild(setRow(card, setup, rows.children.length + 1, null, last, syncCard));
      syncCard(false);
      closeDone();
    });
    node.appendChild(add);
    function paintUnits() {
      node.querySelectorAll('.tx-set:not(.is-done) .tx-weight .tx-unit').forEach(function (x) { x.textContent = loadText(setup.unit, setup.perSide); });
    }
    function syncCard(justNow) {
      var was = node.classList.contains('is-complete');
      var list = node.querySelectorAll('.tx-set');
      var complete = list.length > 0;
      for (var i = 0; i < list.length; i++) {
        if (!list[i].classList.contains('is-done')) complete = false;
      }
      node.classList.toggle('is-complete', complete);
      if (justNow && complete && !was) {
        node.classList.remove('is-just-done');
        void node.offsetWidth;
        node.classList.add('is-just-done');
      }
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

  function setRow(card, setup, n, record, last, onChange) {
    var row = make('li', 'tx-set');
    var pre = T.prefill(card, last, n);
    var w = numberInput('第 ' + n + ' 組重量', record ? record.weight : pre.weight, 'weight', record ? loadText(record.unit, record.perSide) : loadText(setup.unit, setup.perSide));
    w.wrap.classList.add('tx-weight');
    var r = numberInput('第 ' + n + ' 組次數', record ? record.reps : pre.reps, 'reps', '下');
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
      if (onChange) onChange(false);
    }
    w.input.addEventListener('input', changed);
    r.input.addEventListener('input', changed);

    btn.addEventListener('click', function () {
      unlockAudio();
      keepAwake();
      var editing = btn.textContent === '更新';
      if (current && !editing) {
        enqueue({ op: 'delete', id: current.id, date: state.data.date, exercise: current.exercise, set: n });
        current = null;
        paint();
        if (onChange) onChange(false);
        closeDone();
        w.wrap.querySelector('.tx-unit').textContent = loadText(setup.unit, setup.perSide);
        toast('已撤銷第 ' + n + ' 組');
        return;
      }
      var reps = Number(r.input.value);
      if (!(reps > 0)) { r.input.focus(); toast('請先填次數'); return; }
      var rawWeight = w.input.value;
      var weight = rawWeight === '' || rawWeight === '.' ? '' : Number(rawWeight);
      if (weight !== '' && !isFinite(weight)) { w.input.focus(); toast('重量請填數字'); return; }
      var op = {
        op: 'log', id: current ? current.id : newId(), at: new Date().toISOString(),
        date: state.data.date, day: card.day || ($('today-day').textContent || ''), exercise: card.name, set: n,
        weight: weight,
        unit: current && editing ? current.unit : setup.unit,
        perSide: current && editing ? current.perSide : setup.perSide, reps: reps,
        order: orderFor(card.name)
      };
      current = op;
      paint('busy');
      if (onChange) onChange(true);
      enqueue(op).then(function () { paint(); });
      if (!editing) startRest(card.rest, card.name + ' 第 ' + n + ' 組完成');
      if (!editing && dayComplete()) showDone();
    });
    return row;
  }

  /* ---------- 選動作（網站上的機器名稱，或自己打） ---------- */
  var pickerDone = null;
  function openPicker(title, value, done) {
    pickerDone = done;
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
  }
  function paintPicker() {
    var q = $('picker-input').value.trim().toLowerCase();
    var box = $('picker-list');
    box.textContent = '';
    exerciseNames().filter(function (n) { return !q || n.toLowerCase().indexOf(q) >= 0; }).slice(0, 40).forEach(function (n) {
      var b = make('button', 'picker-item', n);
      b.type = 'button';
      b.addEventListener('click', function () { choose(n); });
      box.appendChild(b);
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
      rerenderCard(key);
      toast('已加入「' + name + '」');
    });
  }

  function burst(box) {
    if (!box) return;
    box.textContent = '';
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    var colors = ['#1e7a46', '#4cd182', '#b3261e', '#f3b4ab', '#ffd36b', '#fff4d6'];
    for (var i = 0; i < 18; i++) {
      var bit = make('i', 'done-bit');
      bit.style.left = (6 + Math.random() * 88) + '%';
      bit.style.background = colors[i % colors.length];
      bit.style.animationDelay = (Math.random() * 0.18) + 's';
      bit.style.animationDuration = (0.9 + Math.random() * 0.45) + 's';
      box.appendChild(bit);
    }
  }
  function showDone() {
    var box = $('done-modal');
    if (!box) return;
    var summary = T.sessionSummary(dayLogs());
    var line = $('done-summary');
    if (line) line.textContent = T.summaryLine(summary);
    burst($('done-bits'));
    box.hidden = false;
    var ok = $('done-ok');
    if (ok) ok.focus();
  }
  function closeDone() {
    var box = $('done-modal');
    if (box) box.hidden = true;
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
    unlockAudio();
    var rest = { endAt: Date.now() + sec * 1000, total: sec * 1000, label: label, fired: false };
    writeJson(KEY_REST, rest);
    scheduleBeep(rest.endAt);
    showRest();
  }
  function showRest() {
    var rest = readJson(KEY_REST, null);
    var sheet = $('rest');
    if (!rest) { sheet.hidden = true; stopTicking(); return; }
    var now = Date.now();
    if (rest.fired && now - rest.endAt > 3200) { sheet.hidden = true; stopTicking(); return; }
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
    var now = Date.now();
    var left = T.remainingMs(rest.endAt, now);
    $('rest-time').textContent = left > 0 ? T.clockText(left) : '時間到';
    var ring = $('rest-ring');
    var len = 2 * Math.PI * 54;
    ring.style.strokeDasharray = len;
    ring.style.strokeDashoffset = len * (1 - left / Math.max(rest.total, 1));
    $('rest').classList.toggle('is-over', left <= 0);
    // 鎖屏或切到背景時先不要標成已響，回到前景再用時間戳補響。
    if (!T.alarmPending(rest, now) || document.visibilityState === 'hidden') return;
    rest.fired = true;
    writeJson(KEY_REST, rest);
    try { alarm(rest); } catch (err) {}
    setTimeout(showRest, 3200);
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
  function skipRest() {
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
  function tone(when, track) {
    if (!audio) return;
    [0, 0.26, 0.52].forEach(function (offset, i) {
      var osc = audio.createOscillator();
      var gain = audio.createGain();
      var at = when + offset;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(i === 2 ? 1175 : 880, at);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.45, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
      osc.connect(gain).connect(audio.destination);
      osc.start(at);
      osc.stop(at + 0.22);
      if (track) scheduledNodes.push(osc);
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
      if (typeof navigator.vibrate === 'function') navigator.vibrate([350, 100, 350, 100, 500]);
    } catch (err) {}
  }
  function flash() {
    var node = $('rest-flash');
    var sheet = $('rest');
    if (sheet) {
      sheet.classList.remove('is-alert');
      void sheet.offsetWidth;
      sheet.classList.add('is-alert');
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
    $('today-add-ex').addEventListener('click', addExercise);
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
    window.WMToday = { show: show, hide: hide };
  }
  function step(dir) {
    var dates = (state.data && state.data.dates) || [];
    var idx = dates.map(function (d) { return d.date; }).indexOf(state.data.date) + dir;
    if (dates[idx]) load(dates[idx].date);
  }

  init();
})();
