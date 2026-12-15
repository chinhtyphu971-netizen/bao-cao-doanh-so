// Lõi dùng chung cho MÁY CHỦ và APP: đường dẫn, so sánh thứ tự giống Firebase, lọc truy vấn, chuẩn hoá giá trị
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FBCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MIN_KEY = '[MIN]', MAX_KEY = '[MAX]';

  // ---------- đường dẫn ----------
  function splitPath(p) { return String(p == null ? '' : p).split('/').filter(Boolean); }
  function joinPath(parts) { return '/' + parts.join('/'); }
  function normPath(p) { return joinPath(splitPath(p)); }
  function isAncestorOrSelf(a, b) { // a là tổ tiên (hoặc chính) của b
    const A = splitPath(a), B = splitPath(b); if (A.length > B.length) return false;
    for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) return false; return true;
  }

  // ---------- chuẩn hoá giá trị (như Firebase: null/rỗng = xoá, mảng → object chỉ số) ----------
  function normalize(v) {
    if (v === undefined || v === null) return null;
    if (typeof v === 'number') { if (!isFinite(v)) throw new Error('Số không hợp lệ'); return v; }
    if (typeof v === 'string' || typeof v === 'boolean') return v;
    if (Array.isArray(v)) { const o = {}; v.forEach((x, i) => { const n = normalize(x); if (n !== null) o[String(i)] = n; }); return Object.keys(o).length ? o : null; }
    if (typeof v === 'object') {
      if (v['.sv'] !== undefined) return v; // ServerValue — máy chủ tự tính
      const o = {}; let any = false;
      for (const k of Object.keys(v)) { if (k === '.priority') continue; const val = k === '.value' ? null : normalize(v[k]); if (val !== null) { o[k] = val; any = true; } }
      if (v['.value'] !== undefined && !any) return normalize(v['.value']);
      return any ? o : null;
    }
    return null;
  }
  function clone(v) { return v === null || typeof v !== 'object' ? v : JSON.parse(JSON.stringify(v)); }
  function getAt(tree, parts) { let n = tree; for (const p of parts) { if (n === null || typeof n !== 'object') return null; n = n[p]; if (n === undefined) return null; } return n === undefined ? null : n; }
  // ghi giá trị vào cây (trả về cây mới ở gốc; sửa tại chỗ), xoá nhánh rỗng
  function setAt(tree, parts, val) {
    if (!parts.length) return val;
    if (tree === null || typeof tree !== 'object') tree = {};
    const stack = [tree]; let n = tree;
    for (let i = 0; i < parts.length - 1; i++) { const k = parts[i]; if (n[k] === null || typeof n[k] !== 'object') { if (val === null) return tree; n[k] = {}; } n = n[k]; stack.push(n); }
    const last = parts[parts.length - 1];
    if (val === null) delete n[last]; else n[last] = val;
    for (let i = parts.length - 1; i >= 1; i--) { const node = stack[i]; if (Object.keys(node).length === 0) delete stack[i - 1][parts[i - 1]]; else break; }
    return Object.keys(tree).length ? tree : null;
  }
  // mảng giống Firebase khi đọc: mọi khoá là số nguyên ≥0 và số lớn nhất < 2×số phần tử
  function toVal(v) {
    if (v === null || typeof v !== 'object') return v;
    const ks = Object.keys(v); let allInt = ks.length > 0, max = -1;
    for (const k of ks) { if (!/^(0|[1-9]\d{0,8})$/.test(k)) { allInt = false; break; } const n = +k; if (n > max) max = n; }
    if (allInt && max < 2 * ks.length) { const a = new Array(max + 1).fill(null); ks.forEach(k => { a[+k] = toVal(v[k]); }); return a; }
    const o = {}; ks.forEach(k => { o[k] = toVal(v[k]); }); return o;
  }

  // ---------- ServerValue ----------
  function resolveSV(v, nowMs, curGetter) { // curGetter(subParts) → giá trị hiện tại tại vị trí tương ứng (cho increment)
    const walk = (x, sub) => {
      if (x === null || typeof x !== 'object') return x;
      if (x['.sv'] !== undefined) {
        const sv = x['.sv'];
        if (sv === 'timestamp') return nowMs;
        if (sv && typeof sv === 'object' && sv.increment !== undefined) { const c = curGetter(sub); return (typeof c === 'number' ? c : 0) + Number(sv.increment || 0); }
        return null;
      }
      const o = {}; for (const k of Object.keys(x)) { const r = walk(x[k], sub.concat(k)); if (r !== null && r !== undefined) o[k] = r; } return Object.keys(o).length ? o : null;
    };
    return walk(v, []);
  }
  function hasSV(v) { if (v === null || typeof v !== 'object') return false; if (v['.sv'] !== undefined) return true; for (const k in v) if (hasSV(v[k])) return true; return false; }

  // ---------- thứ tự giống Firebase ----------
  const INT_RE = /^-?(0|[1-9]\d*)$/;
  function isIntKey(k) { if (!INT_RE.test(k)) return false; const n = +k; return n >= -2147483648 && n <= 2147483647; }
  function cmpKey(a, b) {
    if (a === b) return 0; if (a === MIN_KEY || b === MAX_KEY) return -1; if (b === MIN_KEY || a === MAX_KEY) return 1;
    const ai = isIntKey(a), bi = isIntKey(b);
    if (ai && bi) { const d = (+a) - (+b); return d === 0 ? (a.length - b.length) : d; }
    if (ai) return -1; if (bi) return 1; return a < b ? -1 : 1;
  }
  function typeRank(v) { if (v === null || v === undefined) return 0; if (v === false) return 1; if (v === true) return 2; if (typeof v === 'number') return 3; if (typeof v === 'string') return 4; return 5; }
  function cmpVal(a, b) {
    const ra = typeRank(a), rb = typeRank(b); if (ra !== rb) return ra - rb;
    if (ra === 3) return a - b; if (ra === 4) return a < b ? -1 : (a > b ? 1 : 0); return 0;
  }
  function childAt(v, path) { return getAt(v, splitPath(path)); }

  // q = {by:'key'|'child'|'value', child, sv/sk (startAt value/key), ev/ek (endAt), eq (equalTo dùng sv=ev), lf, ll}
  function sortKeyOf(q, k, v) { if (!q || !q.by || q.by === 'key') return k; if (q.by === 'value') return (v !== null && typeof v === 'object') ? null : v; const c = childAt(v, q.child); return (c !== null && typeof c === 'object') ? null : c; }
  function cmpEntry(q, a, b) { // a,b = [key, sortVal]
    if (!q || !q.by || q.by === 'key') return cmpKey(a[0], b[0]);
    const d = cmpVal(a[1], b[1]); return d !== 0 ? d : cmpKey(a[0], b[0]);
  }
  function inRange(q, k, s) {
    if (!q) return true;
    if (!q.by || q.by === 'key') {
      if (q.hs && cmpKey(k, String(q.sv)) < 0) return false;
      if (q.he && cmpKey(k, String(q.ev)) > 0) return false;
      return true;
    }
    if (q.hs) { const d = cmpVal(s, q.sv); if (d < 0) return false; if (d === 0 && q.sk != null && cmpKey(k, q.sk) < 0) return false; }
    if (q.he) { const d = cmpVal(s, q.ev); if (d > 0) return false; if (d === 0 && q.ek != null && cmpKey(k, q.ek) > 0) return false; }
    return true;
  }
  function hasQuery(q) { return !!(q && (q.by || q.hs || q.he || q.lf || q.ll)); }
  // chạy truy vấn trên object con → mảng [key, value] đã sắp xếp
  function runQuery(obj, q) {
    if (obj === null || typeof obj !== 'object') return [];
    let arr = [];
    for (const k of Object.keys(obj)) { const v = obj[k]; const s = sortKeyOf(q, k, v); if (inRange(q, k, s)) arr.push([k, s, v]); }
    arr.sort((a, b) => cmpEntry(q, a, b));
    if (q && q.lf) arr = arr.slice(0, q.lf); else if (q && q.ll) arr = arr.slice(Math.max(0, arr.length - q.ll));
    return arr.map(x => [x[0], x[2]]);
  }
  function sortEntries(q, entries) { // entries [key, value] → sắp xếp theo q
    const arr = entries.map(([k, v]) => [k, sortKeyOf(q, k, v), v]); arr.sort((a, b) => cmpEntry(q, a, b)); return arr.map(x => [x[0], x[2]]);
  }
  function queryId(q) { if (!hasQuery(q)) return 'default'; return JSON.stringify([q.by || 'key', q.child || '', q.hs ? 1 : 0, q.sv === undefined ? null : q.sv, q.sk == null ? null : q.sk, q.he ? 1 : 0, q.ev === undefined ? null : q.ev, q.ek == null ? null : q.ek, q.lf || 0, q.ll || 0]); }

  // so sánh sâu
  function deepEq(a, b) {
    if (a === b) return true; if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
    const ka = Object.keys(a), kb = Object.keys(b); if (ka.length !== kb.length) return false;
    for (const k of ka) { if (!Object.prototype.hasOwnProperty.call(b, k) || !deepEq(a[k], b[k])) return false; } return true;
  }
  // băm ổn định cho transaction
  function stableStr(v) { if (v === null || typeof v !== 'object') return JSON.stringify(v); return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableStr(v[k])).join(',') + '}'; }
  function hashOf(v) { const s = stableStr(v === undefined ? null : v); let h1 = 0x811c9dc5, h2 = 0x01000193; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 + c, 2246822519) ^ (h2 >>> 13); } return (h1 >>> 0).toString(36) + '.' + (h2 >>> 0).toString(36) + '.' + s.length; }

  // mã push giống Firebase (theo thời gian, sắp xếp được)
  const PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
  let lastPushTime = 0; const lastRand = [];
  function pushId(now) {
    let t = now; const dup = t === lastPushTime; lastPushTime = t; const tc = new Array(8);
    for (let i = 7; i >= 0; i--) { tc[i] = PUSH_CHARS.charAt(t % 64); t = Math.floor(t / 64); }
    let id = tc.join('');
    if (!dup) { for (let i = 0; i < 12; i++) lastRand[i] = Math.floor(Math.random() * 64); }
    else { let i; for (i = 11; i >= 0 && lastRand[i] === 63; i--) lastRand[i] = 0; if (i >= 0) lastRand[i]++; }
    for (let i = 0; i < 12; i++) id += PUSH_CHARS.charAt(lastRand[i]);
    return id;
  }
  function validKey(k) { return typeof k === 'string' && k.length > 0 && k.length <= 768 && !/[.#$\[\]\/\x00-\x1F\x7F]/.test(k); }

  // 🏷️ 15/12: so số bản app dạng 'YYYY-MM-DD' + chữ (a, b, … z, aa…) · a < min → true · không có min → false · a rỗng / sai dạng (app quá cũ) → true
  function buildLt(a, min) {
    if (!min || typeof min !== 'string') return false;
    const P = x => { const m = /^(\d{4}-\d{2}-\d{2})([a-z]*)$/.exec(String(x || '').trim()); return m ? [m[1], m[2]] : null; };
    const A = P(a), B = P(min); if (!B) return false; if (!A) return true;
    if (A[0] !== B[0]) return A[0] < B[0];
    if (A[1].length !== B[1].length) return A[1].length < B[1].length;
    return A[1] < B[1];
  }
  return { MIN_KEY, MAX_KEY, splitPath, buildLt, joinPath, normPath, isAncestorOrSelf, normalize, clone, getAt, setAt, toVal, resolveSV, hasSV,
    cmpKey, cmpVal, sortKeyOf, inRange, hasQuery, runQuery, sortEntries, queryId, deepEq, hashOf, pushId, validKey, childAt };
});
