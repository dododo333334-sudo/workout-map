// 在 node 裡模擬 Apps Script，載入 apps-script/Code.gs（測試用）
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const makeSheet = name => {
  const sh = {
    name, data: [], frozen: 0, reads: 0,
    getLastRow: () => sh.data.length,
    maxRows: 1000,
    getMaxRows: () => sh.maxRows,
    insertRowsAfter: (r, n) => { sh.maxRows += n; },
    getLastColumn: () => Math.max(0, ...sh.data.map(r => r.length)),
    setFrozenRows: n => { sh.frozen = n; },
    deleteRow: r => { sh.data.splice(r - 1, 1); },
    getRange: (row, col, nrows = 1, ncols = 1) => ({
      setValues: vals => {
        if (vals.length !== nrows || vals.some(r => r.length !== ncols)) throw new Error('setValues 維度不符');
        if (row + nrows - 1 > sh.maxRows) throw new Error('超出工作表列數');
        vals.forEach((line, r) => {
          while (sh.data.length < row + r) sh.data.push([]);
          line.forEach((v, c) => { sh.data[row + r - 1][col + c - 1] = v; });
        });
      },
      getValues: () => {
        sh.reads += 1;
        return Array.from({ length: nrows }, (_, r) =>
          Array.from({ length: ncols }, (_, c) => {
            const v = (sh.data[row + r - 1] || [])[col + c - 1];
            return v === undefined ? '' : v;
          }));
      },
      getFormulas: () => Array.from({ length: nrows }, (_, r) =>
        Array.from({ length: ncols }, (_, c) => {
          const v = (sh.data[row + r - 1] || [])[col + c - 1];
          return typeof v === 'string' && v.startsWith('=') ? v : '';
        })),
      setNumberFormat: () => {}
    })
  };
  return sh;
};

const loadGas = () => {
  const sheets = { '工作表1': makeSheet('工作表1') };
  const ss = {
    getSheetByName: n => sheets[n] || null,
    insertSheet: n => (sheets[n] = makeSheet(n)),
    getSheets: () => Object.values(sheets),
    deleteSheet: s => { delete sheets[s.name]; }
  };
  const pad = n => String(n).padStart(2, '0');
  const cacheStore = new Map();
  const now = () => Date.now();
  const cache = {
    get(key) {
      const hit = cacheStore.get(key);
      if (!hit) return null;
      if (hit.exp && hit.exp <= now()) { cacheStore.delete(key); return null; }
      return hit.value;
    },
    getAll(keys) {
      const out = {};
      keys.forEach(k => {
        const v = cache.get(k);
        if (v != null) out[k] = v;
      });
      return out;
    },
    put(key, value, ttl) {
      if (typeof value !== 'string') throw new Error('cache value must be string');
      if (value.length > 100000) throw new Error('cache value too big');
      cacheStore.set(key, { value, exp: ttl ? now() + ttl * 1000 : 0 });
    },
    putAll(obj, ttl) {
      Object.keys(obj).forEach(k => cache.put(k, obj[k], ttl));
    },
    remove(key) { cacheStore.delete(key); },
    removeAll(keys) { keys.forEach(k => cacheStore.delete(k)); }
  };
  const ctx = {
    console, JSON, Math, Date, Object, Array, String, Number, isFinite, isNaN,
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => cache },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ content: s, setMimeType() { return this; } }) },
    Utilities: {
      formatDate: (d, tz, f) => {
        const shift = tz === 'UTC' ? 0 : 8 * 3600e3;
        const t = new Date(d.getTime() + shift);
        const day = t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
        return f === 'yyyy-MM-dd' ? day : day + ' ' + pad(t.getUTCHours()) + ':' + pad(t.getUTCMinutes()) + ':' + pad(t.getUTCSeconds());
      }
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), ctx);
  return {
    ctx, sheets,
    get: parameter => JSON.parse(ctx.doGet({ parameter }).content),
    post: body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).content),
    forgetCache: () => cacheStore.clear(),
    bumpGen: kind => cache.put('wm:v1:' + kind + ':gen', 'bumped-' + Math.random(), 21600)
  };
};
module.exports = { loadGas };
