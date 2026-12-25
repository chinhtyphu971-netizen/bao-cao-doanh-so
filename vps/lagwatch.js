// 🔍 25/12: GHI LẠI NGUYÊN NHÂN MÁY CHỦ CHẬM — mỗi lần vòng xử lý bị đứng > 2 giây → lưu 1 bản ghi vào sysLagLog (giữ 30 bản mới nhất)
//   · dọn bộ nhớ (GC) trong 60 giây gần nhất: tổng ms + lần lâu nhất
//   · việc chạy lâu (> 50ms): tin nhắn từ app (loại + nhánh), hẹn giờ setInterval/setTimeout (file:dòng tạo ra nó)
//   · số tin nhắn app gửi lên 10 giây gần nhất, số máy kết nối mới 60 giây gần nhất, bộ nhớ, đang chụp dữ liệu hay không
//   Chỉ GHI NHẬT KÝ — không đổi cách máy chủ chạy.
'use strict';
const {PerformanceObserver, performance} = require('perf_hooks');
const SPIKE_MS = 2000, OP_MIN_MS = 50, KEEP = 30, WIN = 60000;
const st = {gc: [], ops: [], msgs: [], conns: [], log: [], store: null, wss: null, lastSave: 0};
const trim = (a, now) => { while (a.length && now - a[0].t > WIN) a.shift(); if (a.length > 3000) a.splice(0, a.length - 3000); };

function op(label, ms) { if (ms >= OP_MIN_MS) { st.ops.push({t: Date.now(), l: String(label).slice(0, 80), ms: Math.round(ms)}); trim(st.ops, Date.now()); } }
function msg(type, p) { st.msgs.push({t: Date.now(), k: type + ' ' + (String(p || '').split('/').filter(Boolean)[0] || '/')}); if (st.msgs.length > 20000) st.msgs.splice(0, 10000); }
function conn() { st.conns.push({t: Date.now()}); trim(st.conns, Date.now()); }

// hẹn giờ: đo thời gian chạy từng lần gọi lại; nhãn = nơi tạo hẹn giờ (chỉ đọc khi chạy lâu)
function wrapTimers() {
  if (global.__lagwatchTimers) return; global.__lagwatchTimers = true;
  const where = e => { const s = String(e.stack || '').split('\n').slice(2).find(x => !/lagwatch\.js|node:internal/.test(x)) || ''; const m = s.match(/([^\/\\(]+\.js):(\d+)/); return m ? m[1] + ':' + m[2] : '?'; };
  ['setInterval', 'setTimeout'].forEach(name => { const orig = global[name];
    global[name] = function (fn, ms, ...args) { if (typeof fn !== 'function') return orig.call(this, fn, ms, ...args); const born = new Error();
      return orig.call(this, function (...a) { const t0 = performance.now(); try { return fn.apply(this, a); } finally { const d = performance.now() - t0; if (d >= OP_MIN_MS) op('⏱ ' + name.slice(3) + ' ' + where(born), d); } }, ms, ...args); };
    for (const k of Reflect.ownKeys(orig)) { if (!(k in global[name])) try { global[name][k] = orig[k]; } catch (e) {} } /* giữ util.promisify.custom của Node */ });
}

function onSpike(lag) {
  const now = Date.now(); [st.gc, st.ops, st.conns].forEach(a => trim(a, now));
  const mu = process.memoryUsage(), gcIn = st.gc.filter(g => now - g.t <= WIN);
  const opsAgg = {}; st.ops.filter(o => now - o.t <= WIN).forEach(o => { const x = opsAgg[o.l] || (opsAgg[o.l] = {ms: 0, n: 0, max: 0}); x.ms += o.ms; x.n++; x.max = Math.max(x.max, o.ms); });
  const msgAgg = {}; st.msgs.filter(m => now - m.t <= 10000).forEach(m => { msgAgg[m.k] = (msgAgg[m.k] || 0) + 1; });
  const S = st.store, P = (S && S.perf) || new Map();
  const rec = {at: now, lag: Math.round(lag), heapMB: Math.round(mu.heapUsed / 1048576), rssMB: Math.round(mu.rss / 1048576),
    clients: st.wss ? st.wss.clients.size : null, newConn60s: st.conns.length, snapBusy: !!(S && S._snapBusy),
    gc: {n: gcIn.length, ms: Math.round(gcIn.reduce((a, g) => a + g.ms, 0)), max: Math.round(gcIn.reduce((a, g) => Math.max(a, g.ms), 0)), maxKind: (gcIn.slice().sort((a, b) => b.ms - a.ms)[0] || {}).k || null},
    ops: Object.entries(opsAgg).sort((a, b) => b[1].ms - a[1].ms).slice(0, 10).map(([l, x]) => ({l, ms: x.ms, n: x.n, max: x.max})),
    msgs10s: Object.entries(msgAgg).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, n]) => ({k, n})),
    listenCpu: [...P.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 6).map(([p, x]) => ({p, ms: Math.round(x.ms), n: x.n}))};
  st.log.push(rec); st.log = st.log.slice(-KEEP);
  console.log('[lagwatch] đứng', rec.lag + 'ms', 'gc', rec.gc.ms + 'ms', 'việc lâu:', rec.ops.slice(0, 3).map(o => o.l + ' ' + o.ms + 'ms').join(' · '));
  if (S && now - st.lastSave > 5000) { st.lastSave = now; try { S.update('/', {sysLagLog: st.log}, 'sys'); } catch (e) {} }
}

function init(store, wss) {
  st.store = store; st.wss = wss;
  try { const obs = new PerformanceObserver(list => { for (const e of list.getEntries()) { const k = e.detail && e.detail.kind != null ? e.detail.kind : e.kind; st.gc.push({t: Date.now(), ms: e.duration, k: ({1: 'nhỏ', 2: 'LỚN', 4: 'dọn dần', 8: 'yếu'})[k] || String(k)}); } trim(st.gc, Date.now()); }); obs.observe({entryTypes: ['gc']}); } catch (e) { console.error('[lagwatch] gc', e.message); }
  let last = performance.now();
  const iv = setInterval(() => { const now = performance.now(), lag = now - last - 500; last = now; if (lag > SPIKE_MS) onSpike(lag); }, 500); if (iv.unref) iv.unref();
}
module.exports = {init, op, msg, conn, wrapTimers, _test: {onSpike, st}};
