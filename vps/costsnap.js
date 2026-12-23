'use strict';
// 💰 23/12: CHỐT GIÁ VỐN theo từng hoá đơn — invoiceCosts/{invId} = {u: {MÃ: giá vốn/1 sp lúc chốt}, at, est}
//  · Hoá đơn mới: chốt theo giá vốn LÚC ĐÓ → sau này đổi giá vốn, lợi nhuận đơn cũ không bị tính lại sai.
//  · Hoá đơn có trước khi nhập giá vốn: chốt theo giá vốn hiện tại, đánh dấu est (ước tính / hồi tố).
//  · Đơn sửa thêm mã mới → bổ sung giá vốn mã đó (giữ nguyên các mã đã chốt).
//  Giá vốn nằm ở productCosts/{MÃ} = {cost, by, byName, at} — chỉ Quản lý chung đọc/ghi được (máy chủ chặn), không chép lên Firebase.
let store = null, timer = null;
const obj = v => (v && typeof v === 'object' ? v : {});
const code = c => String(c || '').trim().toUpperCase().replace(/[.#$\[\]\/]/g, '_');
function tick() {
  if (!store) return 0;
  const costs = obj(store.get('productCosts')); if (!Object.keys(costs).length) return 0;
  const firstAt = Math.min(...Object.values(costs).map(x => Number(obj(x).firstAt || obj(x).at) || Date.now()));
  const inv = obj(store.get('invoices')), snaps = obj(store.get('invoiceCosts')), up = {}; let n = 0;
  for (const [id, v] of Object.entries(inv)) {
    if (!v || typeof v !== 'object') continue;
    const cur = obj(snaps[id]), u = Object.assign({}, obj(cur.u)); let changed = false;
    for (const g of (Array.isArray(v.productGroups) ? v.productGroups : Object.values(obj(v.productGroups)))) {
      const c = code(obj(g).productCode); if (!c || u[c] != null) continue; const pc = Number(obj(costs[c]).cost);
      if (pc > 0) { u[c] = pc; changed = true; }
    }
    if (changed) { up[`invoiceCosts/${id}`] = {u, at: cur.at || Date.now(), est: cur.est != null ? cur.est : !(Number(v.createdAt) >= firstAt)}; if (++n >= 400) break; }
  }
  if (n) store.update('/', up, 'costsnap');
  return n;
}
module.exports = {
  init(s) { store = s; if (timer) clearInterval(timer); timer = setInterval(() => { try { tick(); } catch (e) { console.error('costsnap', e.message); } }, 60000); if (timer.unref) timer.unref(); },
  _test: {tick, code, _set: s => { store = s; }}
};
