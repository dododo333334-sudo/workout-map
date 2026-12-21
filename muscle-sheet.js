// 肌群圖彈窗：點肌肉看相關動作，點動作看容量折線圖；上面的選單也在這裡切換。
// 容量 = 每一組的重量 × 次數全部加總。熱身組不計；單邊重量以兩邊合計；
// 同一台機器混用磅和公斤時，全部換算成公斤。資料是 log.js 的 TRAINING_LOG
// 加上試算表同步回來的 window.WM_SHEET_LOG（train.js 寫的）。沒有紀錄的肌肉
// 顯示課表（data.js）裡對應的動作。
// 上面的選單也由這裡切換：今日訓練 / 肌群圖。
(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function num(v) { var n = Number(v); return isFinite(n) ? n : NaN; }
  function fmt(v) {
    var rounded = Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10;
    var s = String(rounded);
    var dot = s.indexOf('.');
    var whole = dot < 0 ? s : s.slice(0, dot);
    var frac = dot < 0 ? '' : s.slice(dot);
    return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + frac;
  }
  function shortDate(iso) {
    var p = String(iso).split('-');
    return Number(p[1]) + '/' + Number(p[2]);
  }
  function fullDate(iso) {
    var p = String(iso).split('-');
    return p[0] + '/' + Number(p[1]) + '/' + Number(p[2]);
  }

  /* ---------- 動作 → 肌群 ---------- */
  // 先對照表，再對課表動作名稱，最後用名稱關鍵字猜（試算表新加的機器多半猜得到）。
  var PULL = [['背闊肌'], ['大圓肌', '菱形肌', '肱二頭', '後三角']];
  var ROW = [['背闊肌', '菱形肌', '斜方肌中下部'], ['後三角', '肱二頭']];
  var INCLINE = [['上胸'], ['前三角', '肱三頭']];
  var REAR = [['後三角'], ['菱形肌', '斜方肌中部']];
  var EXACT = {
    '腿推機': [['股四頭', '臀大肌'], ['內收肌', '腿後肌群']],
    '坐姿器械胸推（掛槓片）': [['胸大肌'], ['前三角', '肱三頭']],
    '器械坐姿上胸推（掛槓片）': INCLINE,
    '插銷式上斜胸推': INCLINE,
    '器械斜躺肩推（插銷）': [['前三角', '中三角'], ['肱三頭', '上胸']],
    '腿伸屈機': [['股四頭'], []],
    '蝴蝶機反向飛鳥': REAR,
    '反向飛鳥（第二台）': REAR,
    '站立式側平舉機（插銷）': [['中三角'], ['斜方肌上部']],
    '器械側平舉': [['中三角'], ['斜方肌上部']],
    '器械二頭彎舉': [['肱二頭'], ['肱肌', '前臂']],
    'Cable 三頭下壓': [['肱三頭'], []],
    'Cable 二頭彎舉（繩索）': [['肱二頭'], ['肱肌', '前臂']],
    '坐姿腿彎舉': [['腿後肌群'], ['小腿腓腸肌']],
    '髖外展機': [['臀中肌、臀小肌'], []],
    '坐姿划船機（插銷）': ROW,
    '划船（公斤機）': ROW,
    'Newtech M-Torture 2-way row（掛槓片）': ROW,
    '器械把手下拉（插銷）': PULL,
    '滑輪下拉（橫握把）': PULL,
    '下拉（雙單握把）': PULL,
    '寬握 Cable 下拉': PULL
  };
  var KEYWORDS = [
    [/腿彎舉|腿後/, [['腿後肌群'], ['小腿腓腸肌']]],
    [/腿伸|屈伸/, [['股四頭'], []]],
    [/腿推|深蹲|哈克/, [['股四頭', '臀大肌'], ['內收肌', '腿後肌群']]],
    [/髖外展|外展/, [['臀中肌、臀小肌'], []]],
    [/臀推|髖推|臀橋/, [['臀大肌'], ['腿後肌群']]],
    [/內收/, [['內收肌'], []]],
    [/小腿|提踵/, [['小腿腓腸肌'], []]],
    [/硬舉/, [['臀大肌', '腿後肌群'], ['豎脊肌', '股四頭']]],
    [/背伸|挺身/, [['豎脊肌'], ['臀大肌', '腿後肌群']]],
    [/捲腹|腹肌|核心/, [['腹直肌'], ['腹斜肌']]],
    [/側平舉/, [['中三角'], ['斜方肌上部']]],
    [/反向飛鳥|後束|面拉/, REAR],
    [/肩推|推舉/, [['前三角', '中三角'], ['肱三頭', '上胸']]],
    [/上斜|上胸/, INCLINE],
    [/胸推|臥推|夾胸|飛鳥/, [['胸大肌'], ['前三角', '肱三頭']]],
    [/三頭/, [['肱三頭'], []]],
    [/二頭|彎舉/, [['肱二頭'], ['肱肌', '前臂']]],
    [/下拉|引體/, PULL],
    [/划船|row/i, ROW],
    [/聳肩/, [['斜方肌上部'], ['斜方肌中部']]],
    [/前臂|腕/, [['前臂'], []]],
    [/肩/, [['前三角'], ['中三角']]],
    [/胸/, [['胸大肌'], ['前三角', '肱三頭']]],
    [/背/, [['背闊肌'], ['菱形肌', '肱二頭']]],
    [/腿/, [['股四頭'], ['臀大肌']]]
  ];

  function normName(v) { return String(v || '').toLowerCase().replace(/\s+/g, ''); }

  function musclesOf(machine) {
    if (window.WMTrain && window.WMTrain.canonicalName) machine = window.WMTrain.canonicalName(machine);
    if (EXACT[machine]) return EXACT[machine];
    // 名稱包含課表動作（或被包含）就用課表的肌群，取最長的那個。
    var name = normName(machine);
    var best = null;
    var bestLen = 0;
    arr(window.DAYS).forEach(function (day) {
      arr(day && day.exercises).forEach(function (ex) {
        var program = normName(ex.name);
        if (program.length < 3) return;
        if ((name.indexOf(program) >= 0 || program.indexOf(name) >= 0) && program.length > bestLen) {
          best = [arr(ex.primary), arr(ex.secondary)];
          bestLen = program.length;
        }
      });
    });
    if (best) return best;
    for (var i = 0; i < KEYWORDS.length; i++) {
      if (KEYWORDS[i][0].test(machine)) return KEYWORDS[i][1];
    }
    return null;
  }

  // 換動作選單分組用：這個動作主要肌群在人體圖上的區塊，對應不到回 null。
  function primaryRegions(machine) {
    var muscles = musclesOf(machine);
    return muscles ? regionsOf(muscles[0]) : null;
  }

  function regionsOf(muscleNames) {
    var out = [];
    arr(muscleNames).forEach(function (m) {
      arr(window.MUSCLES && window.MUSCLES[m]).forEach(function (r) {
        if (out.indexOf(r) < 0) out.push(r);
      });
    });
    return out;
  }

  /* ---------- 紀錄整理與容量 ---------- */
  // 容量 = 每一組的重量 × 次數全部加起來（重量 × 次數 × 組數）。熱身組不計；
  // 單邊重量以兩邊合計（×2）。同一台機器混用磅和公斤時，全部換算成公斤。
  function machineIndex() {
    var raw = arr(window.TRAINING_LOG).concat(arr(window.WM_SHEET_LOG));
    var map = {};
    raw.forEach(function (session) {
      if (!session || !/^\d{4}-\d{2}-\d{2}$/.test(session.date || '')) return;
      arr(session.exercises).forEach(function (ex) {
        if (!ex || !ex.machine) return;
        var machineName = window.WMTrain && window.WMTrain.canonicalName ? window.WMTrain.canonicalName(ex.machine) : ex.machine;
        var m = map[machineName] || (map[machineName] = { name: machineName, byDate: {}, entries: [] });
        var entry = m.byDate[session.date];
        if (!entry) {
          entry = m.byDate[session.date] = { date: session.date, sets: [] };
          m.entries.push(entry);
        }
        entry.sets = entry.sets.concat(arr(ex.sets));
      });
    });
    Object.keys(map).forEach(function (name) {
      var m = map[name];
      m.entries.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      var units = {};
      m.entries.forEach(function (entry) {
        entry.sets.forEach(function (set) {
          if (set && !set.warmup && !set.emptyBar && num(set.weight) > 0) units[set.unit || 'lb'] = 1;
        });
      });
      m.mixedUnits = !!(units.lb && units.kg);
      m.unit = m.mixedUnits || units.kg ? 'kg' : 'lb';
      m.unitLabel = m.unit === 'kg' ? '公斤' : '磅';
      m.perSide = m.entries.some(function (entry) {
        return entry.sets.some(function (set) { return set && set.perSide; });
      });
      m.entries.forEach(function (entry) { entry.volume = volumeOf(entry.sets, m); });
      m.latest = m.entries[m.entries.length - 1];
      m.maxVolume = m.entries.reduce(function (a, e) { return Math.max(a, e.volume); }, 0);
    });
    return map;
  }

  function volumeOf(sets, machine) {
    var total = 0;
    arr(sets).forEach(function (set) {
      if (!set || set.warmup || set.emptyBar) return;
      var weight = num(set.weight);
      if (!isFinite(weight) || weight <= 0) return;
      if (machine.mixedUnits && (set.unit || 'lb') === 'lb') weight *= 0.45359237;
      if (set.perSide) weight *= 2;
      var reps = Array.isArray(set.reps) ? set.reps : [set.reps];
      reps.forEach(function (r) {
        var n = num(r);
        if (isFinite(n) && n > 0) total += weight * n;
      });
    });
    return total;
  }

  function setsDetail(sets) {
    var parts = [];
    arr(sets).forEach(function (set) {
      if (!set) return;
      var reps = (Array.isArray(set.reps) ? set.reps : [set.reps])
        .map(function (r) { return num(r); })
        .filter(function (r) { return isFinite(r); });
      var load;
      if (set.emptyBar) load = '空槓';
      else if (isFinite(num(set.weight))) {
        load = fmt(num(set.weight)) + ' ' + (set.unit === 'kg' ? '公斤' : '磅') + (set.perSide ? '/邊' : '');
      } else load = '未填重量';
      parts.push(load + ' × ' + (reps.length ? reps.join('、') : '—') + (set.warmup ? '（熱身）' : ''));
    });
    return parts.join('；');
  }

  /* ---------- 彈出視窗 ---------- */
  var sheetState = { region: null, machine: null };

  function regionName(region) {
    return (window.__REGION_NAMES && window.__REGION_NAMES[region]) || region;
  }

  var returnFocus = null;

  function showSheet() {
    returnFocus = document.activeElement;
    history.pushState({ workoutSheet: true }, '', location.href);
    $('sheet').hidden = false;
    document.documentElement.classList.add('sheet-open');
    $('sheet-close').focus();
  }
  function closeSheet() {
    if (history.state && history.state.workoutSheet) { history.back(); return; }
    hideSheet();
  }

  function hideSheet() {
    if ($('sheet').hidden) return;
    $('sheet').hidden = true;
    document.documentElement.classList.remove('sheet-open');
    sheetState.machine = null;
    if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
  }

  function openMuscle(region) {
    sheetState.region = region;
    sheetState.machine = null;
    renderMuscle();
    showSheet();
  }

  function relatedMachines(region) {
    var index = machineIndex();
    var primary = [];
    var secondary = [];
    Object.keys(index).forEach(function (name) {
      var muscles = musclesOf(name);
      if (!muscles) return;
      if (regionsOf(muscles[0]).indexOf(region) >= 0) primary.push(index[name]);
      else if (regionsOf(muscles[1]).indexOf(region) >= 0) secondary.push(index[name]);
    });
    var byLatest = function (a, b) {
      if (a.latest.date !== b.latest.date) return a.latest.date < b.latest.date ? 1 : -1;
      return a.name < b.name ? -1 : 1;
    };
    primary.sort(byLatest);
    secondary.sort(byLatest);
    return { primary: primary, secondary: secondary };
  }

  function machineRow(machine, level) {
    var li = el('li');
    var btn = el('button', 'machine-row');
    btn.type = 'button';
    var main = el('span', 'machine-main');
    main.appendChild(el('span', 'machine-name', machine.name));
    main.appendChild(el('span', 'machine-meta',
      '最近 ' + shortDate(machine.latest.date) + ' · 容量 ' + fmt(machine.latest.volume) + ' ' + machine.unitLabel +
      ' · 共 ' + machine.entries.length + ' 次'));
    btn.appendChild(main);
    btn.appendChild(el('span', 'tag ' + (level === '主要' ? 'p' : 's'), level));
    var chev = el('span', 'machine-chev', '›');
    chev.setAttribute('aria-hidden', 'true');
    btn.appendChild(chev);
    btn.addEventListener('click', function () {
      sheetState.machine = machine.name;
      renderChart();
      $('sheet-body').scrollTop = 0;
      $('sheet-back').focus();
    });
    li.appendChild(btn);
    return li;
  }

  function renderMuscle() {
    var region = sheetState.region;
    $('sheet').classList.remove('is-detail');
    $('sheet-back').hidden = true;
    $('sheet-title').textContent = regionName(region);
    $('sheet-sub').textContent = '點動作看容量（重量 × 次數 × 組數）變化';
    var body = $('sheet-body');
    body.textContent = '';
    var related = relatedMachines(region);
    if (!related.primary.length && !related.secondary.length) {
      body.appendChild(el('p', 'sheet-empty', '這塊肌肉還沒有相關動作的紀錄。'));
      var program = [];
      var seen = {};
      arr(window.DAYS).forEach(function (day) {
        arr(day && day.exercises).forEach(function (ex) {
          var level = regionsOf(ex.primary).indexOf(region) >= 0 ? '主要'
            : regionsOf(ex.secondary).indexOf(region) >= 0 ? '次要' : '';
          var programName = window.WMTrain && window.WMTrain.canonicalName ? window.WMTrain.canonicalName(ex.name) : ex.name;
          if (level && !seen[programName]) {
            seen[programName] = 1;
            program.push({ name: programName, sets: ex.sets, level: level });
          }
        });
      });
      if (program.length) {
        body.appendChild(el('h3', 'sheet-group', '課表裡有、還沒有紀錄'));
        var list = el('ul', 'machine-list');
        program.forEach(function (ex) {
          var li = el('li');
          var row = el('div', 'program-row');
          row.appendChild(el('span', 'machine-name', ex.name));
          row.appendChild(el('span', 'machine-meta', ex.sets));
          row.appendChild(el('span', 'tag ' + (ex.level === '主要' ? 'p' : 's'), ex.level));
          li.appendChild(row);
          list.appendChild(li);
        });
        body.appendChild(list);
      }
      return;
    }
    [['主要練到', related.primary, '主要'], ['次要練到', related.secondary, '次要']].forEach(function (group) {
      if (!group[1].length) return;
      body.appendChild(el('h3', 'sheet-group', group[0]));
      var list = el('ul', 'machine-list');
      group[1].forEach(function (machine) { list.appendChild(machineRow(machine, group[2])); });
      body.appendChild(list);
    });
  }

  /* ---------- 容量折線圖 ---------- */
  function niceStep(range) {
    var raw = range / 4;
    var mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    var steps = [1, 2, 2.5, 5, 10];
    for (var i = 0; i < steps.length; i++) {
      if (steps[i] * mag >= raw) return steps[i] * mag;
    }
    return 10 * mag;
  }

  function chartSvg(machine) {
    var entries = machine.entries;
    var W = 640, H = 360, L = 78, R = 24, T = 34, B = 46;
    var iw = W - L - R, ih = H - T - B;
    var values = entries.map(function (e) { return e.volume; });
    var max = Math.max.apply(null, values.concat([0]));
    var min = Math.min.apply(null, values);
    var step = niceStep(Math.max(max - min, max * 0.2, 1));
    var lo = Math.max(0, Math.floor((min - step * 0.6) / step) * step);
    var hi = Math.ceil((max + step * 0.6) / step) * step;
    if (hi <= lo) hi = lo + step;
    var first = Date.parse(entries[0].date);
    var span = Date.parse(entries[entries.length - 1].date) - first;
    var x = function (i) { return span > 0 ? L + iw * (Date.parse(entries[i].date) - first) / span : L + iw / 2; };
    var y = function (v) { return T + ih - ((v - lo) / (hi - lo)) * ih; };

    var out = ['<svg viewBox="0 0 ' + W + ' ' + H + '" role="img">'];
    out.push('<text x="' + L + '" y="20" font-size="19" fill="var(--muted)">容量（' + machine.unitLabel + '）</text>');
    for (var tick = 0; tick < 4; tick++) {
      var v = lo + (hi - lo) * tick / 3;
      var yy = y(v).toFixed(1);
      out.push('<line x1="' + L + '" y1="' + yy + '" x2="' + (W - R) + '" y2="' + yy + '" stroke="var(--line)" stroke-width="1"/>');
      out.push('<text x="' + (L - 8) + '" y="' + yy + '" font-size="19" fill="var(--muted)" text-anchor="end" dominant-baseline="middle">' + fmt(v) + '</text>');
    }
    if (entries.length > 1) {
      var pts = entries.map(function (e, i) { return x(i).toFixed(1) + ',' + y(e.volume).toFixed(1); }).join(' ');
      out.push('<polygon points="' + x(0).toFixed(1) + ',' + (T + ih) + ' ' + pts + ' ' +
        x(entries.length - 1).toFixed(1) + ',' + (T + ih) + '" fill="var(--primary)" fill-opacity=".09"/>');
      out.push('<polyline points="' + pts + '" fill="none" stroke="var(--primary)" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>');
    }
    var lastLabelX = -Infinity;
    var maxIdx = values.indexOf(max);
    entries.forEach(function (e, i) {
      var cx = x(i), cy = y(e.volume);
      var last = i === entries.length - 1;
      out.push('<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (last ? 7 : 5) +
        '" fill="' + (last ? 'var(--primary)' : 'var(--card)') + '" stroke="var(--primary)" stroke-width="3"><title>' +
        fullDate(e.date) + ' 容量 ' + fmt(e.volume) + ' ' + machine.unitLabel + '</title></circle>');
      if (last || i === maxIdx) {
        var anchor = cx < L + 40 ? 'start' : cx > W - R - 40 ? 'end' : 'middle';
        var nearLatest = !last && x(entries.length - 1) - cx < 80 && Math.abs(y(entries[entries.length - 1].volume) - cy) < 24;
        var labelY = nearLatest ? cy + 27 : cy - 14;
        out.push('<text x="' + cx.toFixed(1) + '" y="' + labelY.toFixed(1) + '" font-size="19" font-weight="700" fill="var(--ink)" text-anchor="' + anchor + '">' + fmt(e.volume) + '</text>');
      }
      if (i === 0 || last || (cx - lastLabelX > 85 && x(entries.length - 1) - cx > 85)) {
        lastLabelX = cx;
        var anchor2 = cx < L + 30 ? 'start' : cx > W - R - 30 ? 'end' : 'middle';
        out.push('<text x="' + cx.toFixed(1) + '" y="' + (H - 12) + '" font-size="19" fill="var(--muted)" text-anchor="' + anchor2 + '">' + shortDate(e.date) + '</text>');
      }
    });
    out.push('</svg>');
    return out.join('');
  }

  function renderChart() {
    var machine = machineIndex()[sheetState.machine];
    if (!machine) { renderMuscle(); return; }
    var back = $('sheet-back');
    $('sheet').classList.add('is-detail');
    back.hidden = false;
    back.textContent = '‹ ' + regionName(sheetState.region).split('（')[0];
    $('sheet-title').textContent = machine.name;
    $('sheet-sub').textContent = '容量 = 重量 × 次數 × 組數';
    var body = $('sheet-body');
    body.textContent = '';

    var latest = machine.latest;
    var prev = machine.entries[machine.entries.length - 2];
    var stats = el('dl', 'stats');
    function stat(label, value, sub, subClass) {
      var box = el('div', 'stat');
      box.appendChild(el('dt', '', label));
      var dd = el('dd', '', value);
      if (sub) dd.appendChild(el('small', subClass || '', sub));
      box.appendChild(dd);
      stats.appendChild(box);
    }
    var delta = '';
    var deltaClass = '';
    if (prev && prev.volume > 0) {
      var pct = Math.round(((latest.volume - prev.volume) / prev.volume) * 100);
      delta = shortDate(latest.date) + ' · 較上次 ' + (pct > 0 ? '+' : '') + pct + '%';
      if (pct !== 0) {
        deltaClass = pct > 0 ? 'up' : 'down';
        delta = (pct > 0 ? '▲ ' : '▼ ') + delta;
      }
    } else {
      delta = shortDate(latest.date);
    }
    stat('最近一次', fmt(latest.volume) + ' ' + machine.unitLabel, delta, deltaClass);
    var peak = machine.entries.find(function (entry) { return entry.volume === machine.maxVolume; });
    stat('最高', fmt(machine.maxVolume) + ' ' + machine.unitLabel, peak ? shortDate(peak.date) : '');
    stat('紀錄次數', machine.entries.length + ' 次', '');
    body.appendChild(stats);

    var card = el('div', 'chart-card');
    card.innerHTML = chartSvg(machine);
    var svg = card.querySelector('svg');
    svg.setAttribute('aria-label', machine.name + '容量折線圖，最近一次 ' + fmt(latest.volume) +
      '，最高 ' + fmt(machine.maxVolume) + '，單位 ' + machine.unitLabel);
    var selection = el('p', 'chart-selection', '點選資料點，或用方向鍵查看容量');
    selection.id = 'chart-selection';
    selection.setAttribute('role', 'status');
    svg.setAttribute('tabindex', '0');
    svg.setAttribute('aria-describedby', selection.id);
    var points = Array.from(svg.querySelectorAll('circle'));
    var selected = points.length - 1;
    function selectPoint(index) {
      points[selected].classList.remove('is-selected');
      selected = index;
      points[selected].classList.add('is-selected');
      var entry = machine.entries[selected];
      selection.textContent = fullDate(entry.date) + ' · ' + fmt(entry.volume) + ' ' + machine.unitLabel;
    }
    svg.addEventListener('click', function (event) {
      var closest = Infinity;
      var index = selected;
      points.forEach(function (point, i) {
        var rect = point.getBoundingClientRect();
        var distance = Math.hypot(event.clientX - rect.x - rect.width / 2, event.clientY - rect.y - rect.height / 2);
        if (distance < closest) { closest = distance; index = i; }
      });
      selectPoint(index);
    });
    svg.addEventListener('keydown', function (event) {
      var index = selected;
      if (event.key === 'ArrowLeft') index = Math.max(0, index - 1);
      else if (event.key === 'ArrowRight') index = Math.min(points.length - 1, index + 1);
      else if (event.key === 'Home') index = 0;
      else if (event.key === 'End') index = points.length - 1;
      else if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      selectPoint(index);
    });
    card.appendChild(selection);
    body.appendChild(card);
    if (machine.entries.length === 1) {
      body.appendChild(el('p', 'chart-note', '目前只有一次紀錄，再練一次就會連成折線。'));
    }
    var note = '逐組把重量 × 次數加總，熱身組不計。';
    note += '單邊重量以兩邊合計。';
    if (machine.mixedUnits) note += '這台混用過磅和公斤，圖上全部換算成公斤。';
    body.appendChild(el('p', 'chart-note', note));

    body.appendChild(el('h3', 'sheet-group', '每次紀錄'));
    var list = el('ul', 'hist-list');
    machine.entries.slice().reverse().forEach(function (entry) {
      var li = el('li', 'hist-row');
      li.appendChild(el('span', 'hist-date', fullDate(entry.date)));
      li.appendChild(el('span', 'hist-detail', setsDetail(entry.sets)));
      li.appendChild(el('span', 'hist-vol', fmt(entry.volume) + ' ' + machine.unitLabel));
      list.appendChild(li);
    });
    body.appendChild(list);
  }

  /* ---------- 上面的選單：今日訓練 / 肌群圖 ---------- */
  function route() {
    if (location.hash === '#map' || location.hash === '#log' || location.hash === '#progress') return 'map';
    return 'today';
  }
  var ignoreHashPaint = false;
  function paint() {
    var showToday = route() === 'today';
    $('panel-today').hidden = !showToday;
    $('panel-map').hidden = showToday;
    $('view-today').setAttribute('aria-selected', showToday ? 'true' : 'false');
    $('view-map').setAttribute('aria-selected', showToday ? 'false' : 'true');
    $('page-title').textContent = showToday ? '今日訓練' : '肌群圖';
    $('today-sync').hidden = !showToday;
    document.title = showToday ? '今日訓練 · 訓練誌' : '肌群圖 · 訓練誌';
    if (window.WMToday) {
      if (showToday) window.WMToday.show();
      else window.WMToday.hide();
    }
  }
  function navigate(hash) {
    if (location.hash !== '#' + hash) {
      ignoreHashPaint = true;
      location.hash = hash;
      window.setTimeout(function () { ignoreHashPaint = false; }, 50);
    }
    paint();
    window.scrollTo(0, 0);
  }

  function init() {
    if (!$('panel-map') || !$('panel-today') || !$('sheet')) return;
    $('view-today').addEventListener('click', function () { navigate('today'); });
    $('view-map').addEventListener('click', function () { navigate('map'); });
    window.addEventListener('hashchange', function () {
      if (!ignoreHashPaint) paint();
    });
    window.addEventListener('popstate', function () {
      if (!history.state || !history.state.workoutSheet) hideSheet();
    });
    var head = document.querySelector('.sheet-head');
    var startY = null;
    head.addEventListener('pointerdown', function (event) {
      if (event.target.closest('button')) return;
      startY = event.clientY;
      head.setPointerCapture(event.pointerId);
    });
    head.addEventListener('pointerup', function (event) {
      if (startY !== null && event.clientY - startY > 64) closeSheet();
      startY = null;
    });
    head.addEventListener('pointercancel', function () { startY = null; });
    $('sheet-close').addEventListener('click', closeSheet);
    $('sheet-back').addEventListener('click', function () {
      sheetState.machine = null;
      renderMuscle();
      $('sheet-body').scrollTop = 0;
      $('sheet-close').focus();
    });
    $('sheet').addEventListener('click', function (e) {
      if (e.target === $('sheet')) closeSheet();
    });
    document.addEventListener('keydown', function (e) {
      if ($('sheet').hidden) return;
      if (e.key === 'Escape') closeSheet();
      if (e.key === 'Tab') {
        var focusables = $('sheet').querySelectorAll('button:not([hidden]), svg[tabindex]');
        if (!focusables.length) return;
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    // 試算表紀錄同步回來時，開著的視窗跟著更新。
    window.addEventListener('wm:sheet-log', function () {
      if ($('sheet').hidden) return;
      if (sheetState.machine) renderChart();
      else if (sheetState.region) renderMuscle();
    });
    if (location.hash !== '#today' || history.state && history.state.workoutSheet) {
      history.replaceState(null, '', '#today');
    }
    paint();
  }

  window.WMMuscleSheet = { open: openMuscle, primaryRegions: primaryRegions };
  document.addEventListener('DOMContentLoaded', init);
})();
