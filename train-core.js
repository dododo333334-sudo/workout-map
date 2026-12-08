// 今日訓練的純邏輯（倒數計時、離線佇列、預填、試算表紀錄轉換）。瀏覽器用 window.WMTrain，測試用 require。
(function (root) {
  'use strict';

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

  // 佇列一筆 id 只留最新一次的操作（記錄後又改、又撤銷，只送最後狀態）。
  function queueAdd(queue, op) {
    return queue.filter(function (q) { return q.id !== op.id; }).concat([op]);
  }

  // 送成功後移掉；送出途中又被改過（v 不同）的保留，下次再送。
  function queueDrop(queue, sent) {
    return queue.filter(function (q) {
      return !sent.some(function (s) { return s.id === q.id && s.v === q.v; });
    });
  }

  // 從 log.js 的 TRAINING_LOG 找某台機器在 beforeDate 之前最近一次的每一組。
  function lastFromLog(log, name, beforeDate) {
    var best = null;
    (Array.isArray(log) ? log : []).forEach(function (session) {
      if (!session || !(session.date < beforeDate)) return;
      (session.exercises || []).forEach(function (ex) {
        if (ex.machine !== name || (best && best.date > session.date)) return;
        var sets = [];
        (ex.sets || []).forEach(function (set) {
          if (set.warmup) return;
          var reps = Array.isArray(set.reps) ? set.reps : [set.reps];
          reps.forEach(function (r) {
            sets.push({ set: sets.length + 1, weight: set.emptyBar ? 0 : set.weight, unit: set.unit || 'lb', reps: r });
          });
        });
        if (sets.length) best = { date: session.date, sets: sets };
      });
    });
    return best;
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

  function formatLast(last, unitWord) {
    if (!last || !last.sets.length) return '';
    var parts = [];
    var prev = null;
    last.sets.forEach(function (s) {
      var load = (s.weight == null || s.weight === '' ? '' : s.weight + (unitWord ? unitWord(s.unit) : s.unit)) + '×';
      if (prev && prev.load === load) prev.reps.push(s.reps);
      else parts.push(prev = { load: load, reps: [s.reps] });
    });
    return parts.map(function (p) { return p.load + p.reps.join('、'); }).join('，');
  }

  function dayCode(day) {
    var m = String(day || '').match(/^\s*Day\s*([ABC])\s*$/i);
    return m ? m[1].toUpperCase() : 'other';
  }

  // 試算表「紀錄」→ log.js 同樣格式的 sessions，讓訓練紀錄分頁一起顯示。
  function recordsToSessions(records) {
    var byKey = {};
    var order = [];
    (records || []).slice().sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : a.set - b.set;
    }).forEach(function (r) {
      var key = r.date + '|' + r.day;
      var s = byKey[key];
      if (!s) {
        s = byKey[key] = { date: r.date, day: dayCode(r.day), exercises: [], _ex: {} };
        if (s.day === 'other') s.label = r.day || '訓練';
        order.push(s);
      }
      var ex = s._ex[r.exercise];
      if (!ex) {
        ex = s._ex[r.exercise] = { machine: r.exercise, sets: [] };
        s.exercises.push(ex);
      }
      var tail = ex.sets[ex.sets.length - 1];
      if (tail && tail.weight === r.weight && tail.unit === r.unit) tail.reps.push(r.reps);
      else ex.sets.push({ weight: r.weight == null ? 0 : r.weight, unit: r.unit, reps: [r.reps] });
    });
    return order.map(function (s) {
      delete s._ex;
      return s;
    });
  }

  var api = {
    remainingMs: remainingMs, shiftEnd: shiftEnd, clockText: clockText, firstNumber: firstNumber,
    queueAdd: queueAdd, queueDrop: queueDrop, lastFromLog: lastFromLog, prefill: prefill,
    formatLast: formatLast, dayCode: dayCode, recordsToSessions: recordsToSessions
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WMTrain = api;
})(this);
