'use strict';
// 🖼️ 22/12: CHUYỂN ẢNH CŨ (base64 nằm thẳng trong dữ liệu) RA FILE trên VPS — packPhotos (ảnh đóng hàng) + depositProofs (ảnh cọc / chat)
// Lý do: ~185MB ảnh base64 nằm trong bộ nhớ máy chủ (gấp 6 lần toàn bộ data khách) → máy chủ nặng, ảnh chụp dữ liệu lâu.
// Cách làm: mỗi lượt ~3 giây lấy vài ảnh: ghi file (files/<nhánh>/<HĐ>/<mã ảnh>.jpg) → đọc lại kiểm tra đủ byte → mới thay {data} bằng {url, sp, b:'vps'}.
// App đã đọc được cả 2 kiểu (photoSrc: data || url) nên người xem không thấy khác gì. Bật/tắt: system/photoMigOn (true/false).
const fs = require('fs'), path = require('path');
const NODES = ['packPhotos', 'depositProofs'];
let store = null, filesDir = '', urlOf = null, timer = null, busy = false;
const st = {on: false, moved: 0, bytes: 0, fail: 0, lastErr: null, left: null, startedAt: null, doneAt: null};
const obj = v => (v && typeof v === 'object' ? v : {});
const safe = s => String(s).replace(/[^\w.-]/g, '_');
function pending(limit) { // tìm vài ảnh còn base64
  const out = []; for (const node of NODES) { const N = obj(store.get(node));
    for (const inv of Object.keys(N)) { const P = obj(N[inv]); for (const pid of Object.keys(P)) { const p = P[pid];
      if (p && typeof p.data === 'string' && p.data.startsWith('data:') && !p.url) { out.push({node, inv, pid, data: p.data}); if (out.length >= limit) return out; } } } }
  return out;
}
function countLeft() { let n = 0; for (const node of NODES) { const N = obj(store.get(node)); for (const inv of Object.keys(N)) for (const p of Object.values(obj(N[inv]))) if (p && typeof p.data === 'string' && !p.url) n++; } return n; }
function step() {
  if (busy || !store) return; if (store.get('system/photoMigOn') !== true) { if (st.on) { st.on = false; publish(); } return; }
  busy = true; st.on = true; st.startedAt = st.startedAt || Date.now();
  try {
    const L = pending(15); if (!L.length) { st.left = 0; st.doneAt = st.doneAt || Date.now(); publish(); return; }
    const up = {};
    for (const x of L) {
      try {
        const m = /^data:([\w/+.-]+);base64,(.+)$/s.exec(x.data); if (!m) { st.fail++; continue; }
        const ext = /png/.test(m[1]) ? 'png' : (/webp/.test(m[1]) ? 'webp' : 'jpg');
        const rel = [x.node, safe(x.inv), safe(x.pid) + '.' + ext].join('/'), file = path.join(filesDir, rel), buf = Buffer.from(m[2], 'base64');
        if (!buf.length) { st.fail++; continue; }
        fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, buf);
        if (fs.statSync(file).size !== buf.length) { st.fail++; st.lastErr = 'ghi thiếu ' + rel; continue; } // kiểm tra đủ byte rồi mới bỏ base64
        const base = `${x.node}/${x.inv}/${x.pid}`; up[base + '/data'] = null; up[base + '/url'] = urlOf(rel); up[base + '/sp'] = rel; up[base + '/b'] = 'vps'; up[base + '/migAt'] = Date.now();
        st.moved++; st.bytes += x.data.length;
      } catch (e) { st.fail++; st.lastErr = String(e && e.message || e).slice(0, 150); }
    }
    if (Object.keys(up).length) store.update('/', up, 'photomig');
    if (st.moved % 150 < 15) { st.left = countLeft(); publish(); }
  } finally { busy = false; }
}
function publish() { try { store.update('/', {sysPhotoMig: Object.assign({}, st, {at: Date.now(), mb: Math.round(st.bytes * 0.75 / 1048576)})}, 'photomig'); } catch (e) {} }
module.exports = {
  init(s, dir, urlFn) { store = s; filesDir = dir; urlOf = urlFn; if (timer) clearInterval(timer); timer = setInterval(step, 3000); if (timer.unref) timer.unref(); },
  status: () => Object.assign({}, st), _test: {step, pending, countLeft, _st: st}
};
