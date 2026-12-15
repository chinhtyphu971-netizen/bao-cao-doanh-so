// 📒 15/12: NHẬT KÝ CỘNG / TRỪ LƯỢT QUAY — mọi lần số lượt đổi đều được ghi lại (ai / cái gì đổi, lúc nào, từ bao nhiêu → bao nhiêu)
// Theo dõi: attBal/{uid}/{left, selfSpun, vip, gift} (lượt chuyên cần) · luckyBonus/{uid}/{left, n} (lượt tặng 🎁 + bộ đếm 6 lượt tặng 1)
// Ghi vào spinLog/{ngày VN}/{mã} = {t, u, f, a (trước), b (sau), by}
//   by: 'app:<uid>' = ghi từ app của người đó (kể cả quản lý sửa tay) · 'srv' = máy chủ quay thưởng · 'attauto' = máy chủ tính chuyên cần
//       'admin' = cổng quản trị · 'fb' = đồng bộ từ Firebase · khác = tên mô-đun máy chủ
'use strict';
const C = require('./core');
const WATCH = {attBal: ['left', 'selfSpun', 'vip', 'gift'], luckyBonus: ['left', 'n']};
const VN = 7 * 3600e3;
let seq = 0;

function pick(root, uid, store) { const v = store.get(`${root}/${uid}`); const o = {}; WATCH[root].forEach(f => { o[f] = v && typeof v === 'object' && v[f] != null ? Number(v[f]) || 0 : 0; }); return o; }

// trước khi ghi: tìm (nhóm, người) bị đụng tới và chụp giá trị cũ
function before(store, writes) {
  const keys = new Map();
  for (const [p, v] of writes) {
    const parts = C.splitPath(p); if (!parts.length) continue; // ghi đè cả gốc (chép dữ liệu) — bỏ qua
    const root = parts[0]; if (!WATCH[root]) continue;
    if (parts.length >= 2) keys.set(root + '/' + parts[1], [root, parts[1]]);
    else { const cur = store.get(root); new Set([...Object.keys(cur && typeof cur === 'object' ? cur : {}), ...Object.keys(v && typeof v === 'object' ? v : {})]).forEach(uid => keys.set(root + '/' + uid, [root, uid])); }
  }
  if (!keys.size) return null;
  return [...keys.values()].map(([root, uid]) => ({root, uid, a: pick(root, uid, store)}));
}

// sau khi ghi: so giá trị mới, có đổi thì ghi nhật ký
function after(store, ctx, origin) {
  if (!ctx) return;
  const now = Date.now(), day = new Date(now + VN).toISOString().slice(0, 10), w = [];
  for (const x of ctx) { const b = pick(x.root, x.uid, store);
    WATCH[x.root].forEach(f => { if (x.a[f] !== b[f]) w.push([`spinLog/${day}/${now}_${(++seq % 100000).toString().padStart(5, '0')}`, {t: now, u: x.uid, f: x.root + '.' + f, a: x.a[f], b: b[f], by: String(origin || 'srv').slice(0, 60)}]); }); }
  if (w.length) store.write(w, 'audit');
}

module.exports = {before, after, WATCH};
