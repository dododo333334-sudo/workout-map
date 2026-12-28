// 今日訓練的純邏輯（倒數計時、離線佇列、預填、試算表紀錄轉換）。瀏覽器用 window.WMTrain，測試用 require。
(function (root) {
  'use strict';

  // 預設值集中在這裡：新增動作的組數、組間休息、沒填單位時的單位。
  var DEFAULTS = { rest: 90, sets: 3, unit: 'lb' };
  // 重量／次數輸入的長度上限（跟預設值分開，不要混在一起）。
  var INPUT_LIMITS = { weightWhole: 4, weightFrac: 2, reps: 3 };

  // 剩下幾毫秒。用結束時間算，不靠每秒累加，鎖屏或切到背景回來也準。
  function remainingMs(endAt, now) {
    return Math.max(0, endAt - now);
  }

  // ±秒數調整結束時間；扣到負的就等於現在結束。
  function shiftEnd(endAt, deltaSec, now) {
    return Math.max(now, Math.max(endAt, now) + deltaSec * 1000);
  }

  function clockText(ms) {
    var total = Math.ceil(ms / 1000);
    var m = Math.floor(total / 60);
    var s = total % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  // 「8–10」→ 8，「12」→ 12，看不懂回 null。
  function firstNumber(value) {
    var m = String(value == null ? '' : value).match(/\d+(\.\d+)?/);
    return m ? Number(m[0]) : null;
  }

  // 同一台機器的舊寫法、簡稱 → 現在菜單在用的名字。選單和紀錄分組都先過這裡，
  // 同一台機器就不會出現兩個名字；舊紀錄用舊名字存的，也會併到現在的名字底下。
  // 注意：下拉四種握把、划船三台、反向飛鳥兩台、上胸推兩台（掛槓片／插銷式）、
  // 站立式側平舉機與器械側平舉、Cable 二頭彎舉與器械二頭彎舉，都是不同機器，不要合併。
  var NAME_ALIASES = {
    '坐姿器械胸推': '坐姿器械胸推（掛槓片）',
    '滑輪下拉': '滑輪下拉（橫握把）',
    '側平舉': '器械側平舉',
    'cable 三頭下壓': 'Cable 三頭下壓',
    'cable 二頭彎舉': 'Cable 二頭彎舉（繩索）',
    '坐姿划船機': '坐姿划船機（插銷）',
    '器械上斜胸推': '插銷式上斜胸推'
  };
  // 現在在用的名字本身也登記，大小寫、空格、半形括號的寫法都會對回來。
  var KNOWN_NAMES = [
    '腿推機', '坐姿器械胸推（掛槓片）', '滑輪下拉（橫握把）', '器械側平舉', '站立式側平舉機（插銷）',
    'Cable 三頭下壓', '器械捲腹', '坐姿腿彎舉', '划船（公斤機）', '坐姿划船機（插銷）',
    'Newtech M-Torture 2-way row（掛槓片）', '插銷式上斜胸推', '器械坐姿上胸推（掛槓片）',
    '反向飛鳥（第二台）', '蝴蝶機反向飛鳥', 'Cable 二頭彎舉（繩索）', '器械二頭彎舉', '髖外展機',
    '器械斜躺肩推（插銷）', '腿伸屈機', '器械把手下拉（插銷）', '下拉（雙單握把）', '寬握 Cable 下拉'
  ];
  function nameKey(value) {
    return String(value || '').trim().toLowerCase().replace(/\s+/g, '').replace(/\(/g, '（').replace(/\)/g, '）');
  }
  var ALIAS_BY_KEY = {};
  Object.keys(NAME_ALIASES).forEach(function (k) { ALIAS_BY_KEY[nameKey(k)] = NAME_ALIASES[k]; });
  KNOWN_NAMES.forEach(function (n) { ALIAS_BY_KEY[nameKey(n)] = n; });
  function canonicalName(name) {
    var text = String(name || '').trim();
    return ALIAS_BY_KEY[nameKey(text)] || text;
  }

  var PULL = ['背闊肌'];
  var ROW = ['背闊肌', '菱形肌', '斜方肌中下部'];
  var INCLINE = ['上胸'];
  var REAR = ['後三角'];
  var EXACT = {
    '腿推機': ['股四頭', '臀大肌'],
    '坐姿器械胸推（掛槓片）': ['胸大肌'],
    '器械坐姿上胸推（掛槓片）': INCLINE,
    '插銷式上斜胸推': INCLINE,
    '器械斜躺肩推（插銷）': ['前三角', '中三角'],
    '腿伸屈機': ['股四頭'],
    '蝴蝶機反向飛鳥': REAR,
    '反向飛鳥（第二台）': REAR,
    '站立式側平舉機（插銷）': ['中三角'],
    '器械側平舉': ['中三角'],
    '器械二頭彎舉': ['肱二頭'],
    'Cable 三頭下壓': ['肱三頭'],
    'Cable 二頭彎舉（繩索）': ['肱二頭'],
    '坐姿腿彎舉': ['腿後肌群'],
    '髖外展機': ['臀中肌、臀小肌'],
    '坐姿划船機（插銷）': ROW,
    '划船（公斤機）': ROW,
    'Newtech M-Torture 2-way row（掛槓片）': ROW,
    '器械把手下拉（插銷）': PULL,
    '滑輪下拉（橫握把）': PULL,
    '下拉（雙單握把）': PULL,
    '寬握 Cable 下拉': PULL
  };
  var KEYWORDS = [
    [/腿彎舉|腿後/, ['腿後肌群']],
    [/腿伸|屈伸/, ['股四頭']],
    [/腿推|深蹲|哈克/, ['股四頭', '臀大肌']],
    [/髖外展|外展/, ['臀中肌、臀小肌']],
    [/臀推|髖推|臀橋/, ['臀大肌']],
    [/內收/, ['內收肌']],
    [/小腿|提踵/, ['小腿腓腸肌']],
    [/硬舉/, ['臀大肌', '腿後肌群']],
    [/背伸|挺身/, ['豎脊肌']],
    [/捲腹|腹肌|核心/, ['腹直肌']],
    [/側平舉/, ['中三角']],
    [/反向飛鳥|後束|面拉/, REAR],
    [/肩推|推舉/, ['前三角', '中三角']],
    [/上斜|上胸/, INCLINE],
    [/胸推|臥推|夾胸|飛鳥/, ['胸大肌']],
    [/三頭/, ['肱三頭']],
    [/二頭|彎舉/, ['肱二頭']],
    [/下拉|引體/, PULL],
    [/划船|row/i, ROW],
    [/聳肩/, ['斜方肌上部']],
    [/前臂|腕/, ['前臂']],
    [/肩/, ['前三角']],
    [/胸/, ['胸大肌']],
    [/背/, ['背闊肌']],
    [/腿/, ['股四頭']]
  ];

  function normName(v) { return String(v || '').toLowerCase().replace(/\s+/g, ''); }

  // 換動作依主要肌群分組，先比對機器名稱，再比對課表和關鍵字。
  function primaryRegions(machine, days, muscles) {
    var name = canonicalName(machine);
    if (!name) return null;
    var primary = Object.prototype.hasOwnProperty.call(EXACT, name) ? EXACT[name] : null;
    if (!primary) {
      var normalized = normName(name);
      var longest = 0;
      (days || []).forEach(function (day) {
        (day.exercises || []).forEach(function (ex) {
          var program = normName(ex.name);
          if (program.length < 3 || program.length <= longest) return;
          if (normalized.indexOf(program) >= 0 || program.indexOf(normalized) >= 0) {
            primary = ex.primary;
            longest = program.length;
          }
        });
      });
    }
    if (!primary) {
      var match = KEYWORDS.find(function (entry) { return entry[0].test(name); });
      if (!match) return null;
      primary = match[1];
    }
    var regions = [];
    primary.forEach(function (muscle) {
      ((muscles && muscles[muscle]) || []).forEach(function (region) {
        if (regions.indexOf(region) < 0) regions.push(region);
      });
    });
    return regions;
  }

  // 教練的正整數秒數優先，未填時才依實際動作分類。
  function restSeconds(name, day, plannedRest) {
    if ((typeof plannedRest === 'number' || typeof plannedRest === 'string') &&
        Number.isSafeInteger(Number(plannedRest)) && Number(plannedRest) > 0) return Number(plannedRest);
    if (/^(?:day\s*)?a$/i.test(String(day || '').trim()) && name === '坐姿器械胸推（掛槓片）') return 165;
    if (/腿推|划船|下拉|上斜胸推|上胸推|肩推/.test(name) || name === 'Newtech M-Torture 2-way row（掛槓片）') return 120;
    if (/側平舉|三頭|二頭|飛鳥|腿彎舉|腿伸屈|腿伸展|髖外展|髖內收|捲腹|提踵/.test(name)) return 75;
    return DEFAULTS.rest;
  }

  function elapsedRest(rest, now) {
    if (!rest || !rest.id || !Number.isFinite(rest.startedAt) || now < rest.startedAt) return null;
    return Math.floor((now - rest.startedAt) / 1000);
  }

  function restText(endAt, now) {
    if (endAt > now) return clockText(endAt - now);
    return '+' + clockText(Math.floor((now - endAt) / 1000) * 1000).padStart(5, '0');
  }

  // 同一 ID 可同時有組數和實休，更新備註時仍須先建組，刪組則一起丟棄。
  function queueAdd(queue, op) {
    var others = queue.filter(function (q) { return q.id !== op.id; });
    var same = queue.filter(function (q) { return q.id === op.id; });
    if (op.op === 'delete') return others.concat(op);
    if (op.op === 'rest') {
      if (same.some(function (q) { return q.op === 'delete'; })) return queue;
      return others.concat(same.filter(function (q) { return q.op === 'log'; }), op);
    }
    return others.concat(op, same.filter(function (q) { return q.op === 'rest'; }));
  }

  // 送成功後移掉；送出途中又被改過（v 不同）的保留，下次再送。
  function queueDrop(queue, sent) {
    return queue.filter(function (q) {
      return !sent.some(function (s) { return s.id === q.id && s.op === q.op && s.v === q.v; });
    });
  }

  // 後端即使整批回應 success，每一筆操作仍可能失敗。
  function acknowledgedOps(sent, outcomes) {
    var confirmed = new Set();
    (Array.isArray(outcomes) ? outcomes : []).forEach(function (outcome) {
      if (outcome && !outcome.error) confirmed.add(outcome.op + ':' + outcome.id);
    });
    return sent.filter(function (op) { return confirmed.has(op.op + ':' + op.id); });
  }

  // 從 log.js 的 TRAINING_LOG 找某台機器在 beforeDate 之前最近一次的每一組。
  function lastFromLog(log, name, beforeDate) {
    var best = null;
    var target = canonicalName(name);
    (Array.isArray(log) ? log : []).forEach(function (session) {
      if (!session || !(session.date < beforeDate)) return;
      (session.exercises || []).forEach(function (ex) {
        if (canonicalName(ex.machine) !== target || (best && best.date > session.date)) return;
        var sets = [];
        (ex.sets || []).forEach(function (set) {
          if (set.warmup) return;
          var reps = Array.isArray(set.reps) ? set.reps : [set.reps];
          reps.forEach(function (r) {
            sets.push({ set: sets.length + 1, weight: set.emptyBar ? 0 : set.weight, unit: set.unit || 'lb', perSide: !!set.perSide, reps: r });
          });
        });
        if (sets.length) best = { date: session.date, sets: sets };
      });
    });
    return best;
  }

  // 試算表「紀錄」裡某個動作在 beforeDate 之前最近一次的每一組。
  function lastFromRecords(records, name, beforeDate) {
    var target = canonicalName(name);
    var past = (records || []).filter(function (r) { return canonicalName(r.exercise) === target && r.date < beforeDate; });
    if (!past.length) return null;
    var date = past.reduce(function (a, r) { return r.date > a ? r.date : a; }, '');
    return {
      date: date,
      sets: past.filter(function (r) { return r.date === date; }).sort(function (a, b) { return a.set - b.set; })
    };
  }

  // 單位和每邊：手動切過的優先，再來是菜單，最後是上次。
  function loadSetup(card, last) {
    var first = last && last.sets[0];
    return {
      unit: card.unitEdit || card.unit || (first && first.unit) || DEFAULTS.unit,
      perSide: card.perSideEdit != null ? card.perSideEdit : card.perSide != null ? card.perSide : !!(first && first.perSide)
    };
  }

  // 菜單 + 臨時改名 / 加的動作 + 當天已記但不在菜單上的動作 → 畫面上的卡片。順序只是建議，哪張都能先做。
  function buildCards(items, edits, logged) {
    edits = edits || {};
    var rename = edits.rename || {}, unit = edits.unit || {}, side = edits.perSide || {};
    var menu = items || [];
    var recommendations = new Map();
    menu.forEach(function (item) {
      var name = canonicalName(item.exercise);
      if (!recommendations.has(name)) recommendations.set(name, item);
    });
    function replacementDefaults(card) {
      var target = recommendations.get(card.name);
      var hasWeight = target && target.weight != null && target.weight !== '';
      return Object.assign(card, {
        weight: hasWeight ? target.weight : null,
        unit: hasWeight ? target.unit || '' : '',
        perSide: hasWeight ? target.perSide : null,
        rest: target ? target.rest : null,
        reps: target ? target.reps || '' : '',
        note: target ? target.note || '' : '',
        extra: target ? target.extra || [] : [],
        replaced: true
      });
    }
    var cards = menu.map(function (it, i) {
      var key = 'm' + i;
      var planned = canonicalName(it.exercise);
      var renamed = rename[key] ? canonicalName(rename[key]) : '';
      var card = {
        key: key, planned: planned, name: renamed || planned, sets: it.sets, reps: it.reps, rest: it.rest,
        weight: it.weight, unit: it.unit || '', perSide: it.perSide, note: it.note, extra: it.extra || [], day: it.day
      };
      return renamed && renamed !== planned ? replacementDefaults(card) : card;
    });
    (edits.added || []).forEach(function (a) {
      var card = { key: a.key, planned: '', name: canonicalName(rename[a.key] || a.name), sets: DEFAULTS.sets, reps: '', rest: null, weight: null,
        unit: '', perSide: null, note: '', extra: [], day: a.day || '', added: true };
      cards.push(card.name === canonicalName(a.name) ? card : replacementDefaults(card));
    });
    var names = cards.map(function (c) { return c.name; });
    (logged || []).forEach(function (r) {
      var loggedName = canonicalName(r.exercise);
      if (names.indexOf(loggedName) >= 0) return;
      names.push(loggedName);
      cards.push({ key: 'o:' + loggedName, planned: '', name: loggedName, sets: 1, reps: '', rest: null, weight: null,
        unit: r.unit, perSide: r.perSide, note: '', extra: [], day: r.day, added: true });
    });
    cards.forEach(function (c) {
      var recommendation = c.added && recommendations.get(c.name);
      c.rest = restSeconds(c.name, c.day, recommendation ? recommendation.rest : c.rest);
      if (unit[c.key]) c.unitEdit = unit[c.key];
      if (side[c.key] != null) c.perSideEdit = side[c.key];
    });
    return cards;
  }

  // 每一組的預設值：重量先用菜單建議，沒有就用上次同一組；次數用目標次數第一個數字，沒有就用上次。
  function prefill(item, last, setNo) {
    var sets = (last && last.sets) || [];
    var ref = sets[Math.min(setNo, sets.length) - 1] || null;
    var weight = item.weight != null && item.weight !== '' ? item.weight : (ref ? ref.weight : '');
    var reps = firstNumber(item.reps);
    if (reps == null) reps = ref ? ref.reps : '';
    return { weight: weight == null ? '' : weight, reps: reps };
  }

  function formatLast(last) {
    if (!last || !last.sets.length) return '';
    var parts = [];
    var prev = null;
    last.sets.forEach(function (s) {
      var load = (s.weight == null || s.weight === '' ? '' : s.weight + ' ' + s.unit + (s.perSide ? ' 每邊' : '')) + ' × ';
      if (prev && prev.load === load) prev.reps.push(s.reps);
      else parts.push(prev = { load: load, reps: [s.reps] });
    });
    return parts.map(function (p) { return p.load + p.reps.join('、'); }).join('，');
  }

  // 每日走路目標。達成百分比 = Math.round(步數 / 目標 * 100)，超過目標可以超過 100。
  var STEPS_GOAL = 7000;

  function formatThousands_(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  // 菜單回應裡的 steps：{ count, updatedAt } 或 null。舊後端沒有這個欄位時當成尚未同步。
  // 有步數才帶百分比；尚未同步不給 0%，避免畫面上出現空的達成率。
  function stepsDisplay(steps, date) {
    var blank = {
      synced: false, countText: '', meta: '', status: '尚未同步',
      percent: null, percentText: '', goalLabel: '', goalHint: '', ratio: 0, met: false
    };
    if (!steps || typeof steps !== 'object') return blank;
    var raw = steps.count;
    if (typeof raw === 'string') raw = raw.replace(/[\s,\uFF0C\u00A0]/g, '');
    var n = typeof raw === 'number' ? raw : Number(raw);
    if (!isFinite(n) || n < 0) return blank;
    var count = Math.round(n);
    var countText = formatThousands_(count);
    var meta = stepsUpdatedLabel_(steps.updatedAt, date);
    var percent = Math.round((count / STEPS_GOAL) * 100);
    var percentText = percent + '%';
    var goalText = '目標 ' + formatThousands_(STEPS_GOAL);
    var goalHint = ' · ' + goalText;
    var goalLabel = percentText + goalHint;
    var ratio = count > 0 ? Math.min(1, count / STEPS_GOAL) : 0;
    var met = percent >= 100;
    var status = countText + ' 步，' + percentText + '，' + goalText;
    if (meta) status += '，' + meta;
    return {
      synced: true, countText: countText, meta: meta, status: status,
      percent: percent, percentText: percentText, goalLabel: goalLabel, goalHint: goalHint,
      ratio: ratio, met: met
    };
  }

  // updatedAt 是 "yyyy-MM-dd HH:mm"（後面若多了秒也只顯示到分鐘）。同一天只留時間。
  function stepsUpdatedLabel_(updatedAt, date) {
    var m = String(updatedAt == null ? '' : updatedAt).trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (!m) return '';
    var hm = m[4] + ':' + m[5];
    var iso = m[1] + '-' + m[2] + '-' + m[3];
    var selected = typeof date === 'string' ? date : '';
    if (!selected || iso === selected) return hm + ' 更新';
    var day = Number(m[2]) + '/' + Number(m[3]);
    if (selected.slice(0, 4) !== m[1]) day = m[1] + '/' + day;
    return day + ' ' + hm + ' 更新';
  }

  function dayCode(day) {
    var m = String(day || '').match(/^\s*Day\s*([ABC])\s*$/i);
    return m ? m[1].toUpperCase() : 'other';
  }

  // 重量輸入：最多 4 位整數、一個小數點、兩位小數（270、1000、27.5、12.5）。逗號當小數點。
  function sanitizeWeight(value) {
    var s = String(value == null ? '' : value).replace(/,/g, '.').replace(/[^\d.]/g, '');
    var dot = s.indexOf('.');
    if (dot < 0) return s.slice(0, INPUT_LIMITS.weightWhole);
    var whole = s.slice(0, dot).slice(0, INPUT_LIMITS.weightWhole);
    var frac = s.slice(dot + 1).replace(/\./g, '').slice(0, INPUT_LIMITS.weightFrac);
    return whole + '.' + frac;
  }

  function sanitizeReps(value) {
    return String(value == null ? '' : value).replace(/\D/g, '').slice(0, INPUT_LIMITS.reps);
  }

  // 點「完成」時的次數／重量驗證：次數一定要大於 0，重量空白或小數點一個都算沒填，填了就要是數字。
  function parseSetInput(rawWeight, rawReps) {
    var reps = Number(rawReps);
    if (!(reps > 0)) return { error: '請先填次數' };
    var weight = rawWeight === '' || rawWeight === '.' ? '' : Number(rawWeight);
    if (weight !== '' && !isFinite(weight)) return { error: '重量請填數字' };
    return { weight: weight, reps: reps };
  }

  // 動作回饋附在原有單組備註後面，保留原文。固定標頭讓輸入的公式也只是文字。
  function splitFeedback(note) {
    var text = String(note || '');
    var marker = /(^|\n)給教練：/.exec(text);
    if (!marker) return { base: text, feedback: '' };
    return { base: text.slice(0, marker.index), feedback: text.slice(marker.index + marker[0].length) };
  }
  function feedbackNotes(records, value) {
    var parts = records.map(function (r) { return splitFeedback(r.note); });
    var owner = parts.findIndex(function (part) { return part.feedback; });
    if (owner < 0) owner = 0;
    return parts.map(function (part, i) {
      if (!value.trim() || i !== owner) return part.base;
      return (part.base ? part.base + '\n' : '') + '給教練：' + value;
    });
  }

  // 伺服器上的紀錄加上還沒送出的佇列，得到每一組目前的狀態。
  // key 是「動作|第幾組」，動作先過 canonicalName：舊名字寫的紀錄會併到現在的名字底下。
  // 同一組換了組號（刪掉前面一組、後面的往前移）或被刪掉時，先拿掉舊位置。
  function setRecords(logged, queue, date) {
    var map = {};
    function put(r) {
      var copy = Object.assign({}, r, { exercise: canonicalName(r.exercise) });
      map[copy.exercise + '|' + copy.set] = copy;
    }
    (logged || []).forEach(put);
    (queue || []).forEach(function (op) {
      if (op.date !== date) return;
      if (op.op === 'rest') {
        var row = Object.values(map).find(function (r) { return r.id === op.id; });
        if (row) row.actualRest = op.seconds;
        return;
      }
      Object.keys(map).forEach(function (k) { if (map[k].id === op.id) delete map[k]; });
      if (op.op === 'log') put(op);
    });
    return map;
  }

  // 橘色標籤上的教練處方。重量、單位、每邊用菜單上的，不用 Adam 臨時切的單位。
  function coachLabel(card) {
    if (!card || card.added && !card.replaced) return '';
    if (card.replaced && card.weight == null && !card.reps) return '';
    var bits = [];
    if (card.weight != null && card.weight !== '') {
      bits.push(String(card.weight) + (card.unit ? ' ' + card.unit : '') + (card.perSide ? ' 每邊' : ''));
    }
    if (card.sets) bits.push(card.sets + ' 組');
    if (card.reps) bits.push(String(card.reps) + ' 下');
    return bits.length ? '教練建議 ' + bits.join(' × ') : '';
  }

  function positiveOrder(value) {
    var n = Number(value);
    return isFinite(n) && n > 0 ? Math.round(n) : 0;
  }

  // 這天實際開始的順序。1 = 第一個按下完成的動作。同一動作沿用同一個數字。
  // records 裡已有的 order 優先，其次是手機上記住的，再來用時間戳補沒寫到的舊列。
  function assignOrder(records, localOrders, exercise) {
    var map = {};
    (records || []).forEach(function (r) {
      if (!r || !r.exercise) return;
      var n = positiveOrder(r.order);
      if (n && (!map[r.exercise] || n < map[r.exercise])) map[r.exercise] = n;
    });
    var local = localOrders && typeof localOrders === 'object' ? localOrders : {};
    Object.keys(local).forEach(function (name) {
      if (!name || map[name]) return;
      var n = positiveOrder(local[name]);
      if (n) map[name] = n;
    });
    if (!map[exercise]) {
      var groups = {};
      (records || []).forEach(function (r) {
        if (!r || !r.exercise || map[r.exercise]) return;
        var g = groups[r.exercise] || (groups[r.exercise] = { at: '' });
        if (r.at && (!g.at || String(r.at) < g.at)) g.at = String(r.at);
      });
      var used = {};
      Object.keys(map).forEach(function (k) { used[map[k]] = true; });
      var n = 1;
      Object.keys(groups).sort(function (a, b) {
        var as = groups[a].at, bs = groups[b].at;
        if (as && bs && as !== bs) return as < bs ? -1 : 1;
        if (as && !bs) return -1;
        if (!as && bs) return 1;
        return a < b ? -1 : a > b ? 1 : 0;
      }).forEach(function (name) {
        while (used[n]) n += 1;
        map[name] = n;
        used[n] = true;
        n += 1;
      });
    }
    if (map[exercise]) return map[exercise];
    var max = 0;
    Object.keys(map).forEach(function (k) { if (map[k] > max) max = map[k]; });
    return max + 1;
  }

  function parseAt(value) {
    if (value == null || value === '') return NaN;
    var s = String(value).trim();
    var direct = Date.parse(s);
    if (!isNaN(direct)) return direct;
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return NaN;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0)).getTime();
  }

  // 完成通知用：做了幾個動作、幾組，以及第一組到最後一組的分鐘數（沒有時間戳就省略）。
  function sessionSummary(records) {
    var names = {};
    var sets = 0;
    var first = null;
    var last = null;
    (records || []).forEach(function (r) {
      if (!r || !r.exercise) return;
      names[r.exercise] = 1;
      sets += 1;
      var t = parseAt(r.at);
      if (isNaN(t)) return;
      if (first == null || t < first) first = t;
      if (last == null || t > last) last = t;
    });
    var minutes = null;
    if (first != null && last != null && last > first) minutes = Math.round((last - first) / 60000);
    return { exercises: Object.keys(names).length, sets: sets, minutes: minutes };
  }

  function summaryLine(summary) {
    var line = (summary.exercises || 0) + ' 個動作、' + (summary.sets || 0) + ' 組';
    if (summary.minutes == null) return line;
    if (summary.minutes < 1) return line + '，總時間不到 1 分鐘';
    return line + '，總時間約 ' + summary.minutes + ' 分鐘';
  }

  // 休息環的圓周和缺口。純幾何：剩下的時間比例跟 tick 用的 remainingMs 一致，動畫只負責把這個數字畫順。
  function ringDash(left, total, radius) {
    var len = 2 * Math.PI * radius;
    return { length: len, offset: len * (1 - left / Math.max(total, 1)) };
  }

  // 倒數結束且這次還沒響過。畫面是否在前景由呼叫端看 visibility，這裡只看時間戳。
  function alarmPending(rest, now) {
    return !!(rest && !rest.fired && remainingMs(rest.endAt, now) <= 0);
  }

  // 試算表「紀錄」→ log.js 同樣格式的 sessions，保留既有格式轉換。
  function recordsToSessions(records) {
    var byKey = {};
    var order = [];
    (records || []).slice().sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : a.set - b.set;
    }).forEach(function (r) {
      if (String(r.id).indexOf('legacy-') === 0) return; // 從 log.js 搬過去的，log.js 本身已經會顯示
      var key = r.date + '|' + r.day;
      var s = byKey[key];
      if (!s) {
        s = byKey[key] = { date: r.date, day: dayCode(r.day), exercises: [], _ex: {} };
        if (s.day === 'other') s.label = r.day || '訓練';
        order.push(s);
      }
      var machineName = canonicalName(r.exercise);
      var ex = s._ex[machineName];
      if (!ex) {
        ex = s._ex[machineName] = { machine: machineName, sets: [] };
        s.exercises.push(ex);
      }
      var tail = ex.sets[ex.sets.length - 1];
      if (tail && tail.weight === r.weight && tail.unit === r.unit && !!tail.perSide === !!r.perSide) tail.reps.push(r.reps);
      else {
        var set = { weight: r.weight == null ? 0 : r.weight, unit: r.unit, reps: [r.reps] };
        if (r.perSide) set.perSide = true;
        ex.sets.push(set);
      }
    });
    return order.map(function (s) {
      delete s._ex;
      return s;
    });
  }

  function isoParts_(iso) {
    var p = String(iso || '').split('-');
    if (p.length !== 3) return null;
    var y = Number(p[0]), m = Number(p[1]), d = Number(p[2]);
    if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
    return { y: y, m: m, d: d };
  }

  function isoFromDate_(dt) {
    return dt.getFullYear() + '-' + ('0' + (dt.getMonth() + 1)).slice(-2) + '-' + ('0' + dt.getDate()).slice(-2);
  }

  function shiftIso_(iso, days) {
    var p = isoParts_(iso);
    if (!p) return iso;
    var dt = new Date(p.y, p.m - 1, p.d);
    dt.setDate(dt.getDate() + days);
    return isoFromDate_(dt);
  }

  // 今天所在的週一到週日，再往前後各墊幾天。pad 2 是 11 天，給後端 14 天上限留餘裕。
  function prefetchWindow(today, padDays) {
    var pad = padDays == null ? 2 : padDays;
    var p = isoParts_(today);
    if (!p) return { from: today, to: today, dates: today ? [today] : [] };
    var dt = new Date(p.y, p.m - 1, p.d);
    var weekday = dt.getDay();
    var mondayDelta = weekday === 0 ? -6 : 1 - weekday;
    var from = shiftIso_(today, mondayDelta - pad);
    var to = shiftIso_(today, mondayDelta + 6 + pad);
    var dates = [];
    var cursor = from;
    while (cursor <= to && dates.length < 21) {
      dates.push(cursor);
      cursor = shiftIso_(cursor, 1);
    }
    return { from: from, to: to, dates: dates };
  }

  // 日期欄不只列課表：補上中間的休息日，沒排課也至少能看今天所在的一週。
  function calendarDates(menuDates, today, selected) {
    var labels = Object.create(null);
    var week = prefetchWindow(today, 0);
    var anchors = [week.from, week.to, selected];
    function valid(iso) {
      return typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) && shiftIso_(iso, 0) === iso;
    }
    (menuDates || []).forEach(function (entry) {
      if (!entry || !valid(entry.date)) return;
      labels[entry.date] = entry.day || '';
      anchors.push(entry.date);
    });
    anchors = anchors.filter(valid).sort();
    var dates = [];
    for (var cursor = anchors[0], end = anchors[anchors.length - 1]; cursor && cursor <= end; cursor = shiftIso_(cursor, 1)) {
      dates.push({ date: cursor, day: labels[cursor] || '' });
      if (cursor === end) break;
    }
    return dates;
  }
  // 舊後端不認得 menuRange：有的回「不認得的動作」，更舊的會把不明 action 當成一份菜單。
  function menuRangeUnsupported(data, errMessage) {
    if (errMessage) {
      var msg = String(errMessage);
      if (msg.indexOf('不認得') >= 0) return true;
      return false;
    }
    if (!data || data.result !== 'success') return false;
    if (data.menus && typeof data.menus === 'object') return false;
    return true;
  }

  // 把伺服器回的當天紀錄和手機上較新的合併。
  // trustServer：這次請求開始之後沒有新的本地寫入，伺服器那份可以當底。
  // 不信任時，本地有的列蓋過伺服器（剛存的不會消失），伺服器多出來的列仍保留。
  // inflight／queue 的 log 會補上或蓋掉同一 id；delete 會拿掉。tombstones 是已撤銷、還沒被伺服器確認的 id。
  function mergeMenuLogged(serverLogged, localLogged, queueOps, opts) {
    opts = opts || {};
    var trust = !!opts.trustServer;
    var inflight = opts.inflight || [];
    var tombs = opts.tombstones || [];
    var byId = {};
    var order = [];
    function put(row) {
      if (!row || row.id == null || row.id === '') return;
      var id = String(row.id);
      if (!Object.prototype.hasOwnProperty.call(byId, id)) order.push(id);
      byId[id] = row;
    }
    (serverLogged || []).forEach(put);
    if (!trust) (localLogged || []).forEach(put);
    function apply(op) {
      if (!op || op.id == null || op.id === '') return;
      var id = String(op.id);
      if (op.op === 'rest' && byId[id]) {
        byId[id] = Object.assign({}, byId[id], { actualRest: op.seconds });
        return;
      }
      if (op.op === 'delete') {
        delete byId[id];
        return;
      }
      if (op.op === 'log') {
        if (!Object.prototype.hasOwnProperty.call(byId, id)) order.push(id);
        byId[id] = op;
      }
    }
    inflight.forEach(apply);
    (queueOps || []).forEach(apply);
    var revived = {};
    inflight.concat(queueOps || []).forEach(function (op) {
      if (op && op.op === 'log' && op.id != null) revived[String(op.id)] = true;
    });
    tombs.forEach(function (t) {
      if (!t || t.id == null) return;
      var id = String(t.id);
      if (revived[id]) return;
      delete byId[id];
    });
    return order.filter(function (id) { return Object.prototype.hasOwnProperty.call(byId, id); }).map(function (id) { return byId[id]; });
  }

  // 同時最多跑 limit 個。一個失敗就整批失敗；呼叫端要自己接住單日的錯誤。
  function mapPool(items, limit, worker) {
    var list = Array.isArray(items) ? items : [];
    var width = Math.max(1, Number(limit) || 1);
    return new Promise(function (resolve, reject) {
      var out = new Array(list.length);
      var next = 0;
      var active = 0;
      var failed = false;
      if (!list.length) { resolve(out); return; }
      function launch() {
        if (failed) return;
        while (active < width && next < list.length) {
          (function (idx) {
            var item = list[idx];
            active += 1;
            var pending;
            try { pending = worker(item, idx); } catch (err) { pending = Promise.reject(err); }
            Promise.resolve(pending).then(function (value) {
              out[idx] = value;
              active -= 1;
              if (next >= list.length && active === 0) resolve(out);
              else launch();
            }, function (err) {
              failed = true;
              reject(err);
            });
          })(next);
          next += 1;
        }
      }
      launch();
    });
  }

  var api = {
    DEFAULTS: DEFAULTS, INPUT_LIMITS: INPUT_LIMITS,
    elapsedRest: elapsedRest, restText: restText,
    remainingMs: remainingMs, shiftEnd: shiftEnd, clockText: clockText, firstNumber: firstNumber,
    canonicalName: canonicalName, primaryRegions: primaryRegions,
    queueAdd: queueAdd, queueDrop: queueDrop, acknowledgedOps: acknowledgedOps, lastFromLog: lastFromLog, lastFromRecords: lastFromRecords,
    loadSetup: loadSetup, buildCards: buildCards, prefill: prefill,
    formatLast: formatLast, STEPS_GOAL: STEPS_GOAL, stepsDisplay: stepsDisplay, dayCode: dayCode, recordsToSessions: recordsToSessions,
    sanitizeWeight: sanitizeWeight, sanitizeReps: sanitizeReps, parseSetInput: parseSetInput,
    splitFeedback: splitFeedback, feedbackNotes: feedbackNotes,
    setRecords: setRecords, coachLabel: coachLabel,
    assignOrder: assignOrder, sessionSummary: sessionSummary, summaryLine: summaryLine,
    alarmPending: alarmPending, ringDash: ringDash,
    prefetchWindow: prefetchWindow, calendarDates: calendarDates, menuRangeUnsupported: menuRangeUnsupported,
    mergeMenuLogged: mergeMenuLogged, mapPool: mapPool
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WMTrain = api;
})(this);
