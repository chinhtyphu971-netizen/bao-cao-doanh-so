// ⏰ 15/12: NHẮC SALE TRẢ LỜI ĐƠN KHO BÁO THIẾU ĐÚNG GIỜ (chạy trên VPS — không phụ thuộc máy nào mở app)
// Đơn "thiếu" (packStatus.state = 'short') mà Sale CHƯA trả lời kho (saleReply.at < shortAt hoặc chưa có):
//   • quá saleMin phút  → nhắc Sale của đơn: shortRemind/{saleId} = {at, list:[{id, no, min}]} (app hiện bảng + chuông), nhắc lại mỗi everyMin phút
//   • quá leadMin phút → báo trưởng team của Sale: shortRemindLead/{leaderId} = {at, list:[{id, no, min, sale}]} (không có trưởng team → Quản lý chung)
// Bỏ qua: hoá đơn đã xoá, đơn kho đã có hàng lại (refillReadyAt > shortAt), ngoài giờ làm (trước 7:30, sau 21:30).
// Cài đặt: shortRemindCfg = {on: true|false, saleMin: 15, leadMin: 30, everyMin: 15} · nhật ký số lần nhắc: shortRemindLog/{ngày}
'use strict';
let store = null;
const obj = v => (v && typeof v === 'object') ? v : {};
const VN = 7 * 3600e3;
const vnNow = (t = Date.now()) => { const x = new Date(t + VN); return {d: x.toISOString().slice(0, 10), m: x.getUTCHours() * 60 + x.getUTCMinutes()}; };
const DEF = {on: true, saleMin: 15, leadMin: 30, everyMin: 15, fromMin: 7 * 60 + 30, toMin: 21 * 60 + 30};
const st = {runs: 0, lastRun: 0, lastErr: null, last: null};

function hasReply(p) { const r = p && p.saleReply; return !!(r && r.choice && Number(r.at) >= Number(p.shortAt || 0)); }
function refillReady(p) { return Number(p.refillReadyAt) > Number(p.shortAt || 0); }

// Tính danh sách cần nhắc (không ghi gì) — tách riêng để bộ kiểm tra tự động thử được
function compute(now) {
  const cfg = Object.assign({}, DEF, obj(store.get('shortRemindCfg')));
  const users = obj(store.get('users')), PS = obj(store.get('packStatus'));
  const sale = {}, lead = {};
  const leadersOf = u => { const L = Object.entries(users).filter(([id, x]) => x && !x.loginBlocked && x.active !== false && (
      (u.branchId && x.role === 'team_manager' && x.branchId === u.branchId) || (!u.branchId && u.mktBranchId && x.role === 'mkt_manager' && x.mktBranchId === u.mktBranchId))).map(([id]) => id);
    return L.length ? L : Object.entries(users).filter(([id, x]) => x && x.role === 'general_manager' && !x.loginBlocked).map(([id]) => id); };
  Object.entries(PS).forEach(([id, p]) => {
    if (!p || p.state !== 'short' || !p.saleId || hasReply(p) || refillReady(p)) return;
    if (!store.get('invoices/' + id)) return; // hoá đơn đã xoá
    const min = Math.floor((now - Number(p.shortAt || p.at || 0)) / 60000); if (!(min >= cfg.saleMin)) return;
    const u = users[p.saleId]; if (!u || u.loginBlocked) return;
    const it = {id, no: String(p.invoiceNumber || ''), min};
    (sale[p.saleId] = sale[p.saleId] || []).push(it);
    if (min >= cfg.leadMin) leadersOf(u).forEach(l => { if (l !== p.saleId) (lead[l] = lead[l] || []).push(Object.assign({sale: u.name || p.saleId, saleId: p.saleId}, it)); });
  });
  const byOld = L => L.sort((a, b) => b.min - a.min);
  Object.values(sale).forEach(byOld); Object.values(lead).forEach(byOld);
  return {cfg, sale, lead};
}

function tick(nowArg) {
  try {
    const now = nowArg || Date.now(), {cfg, sale, lead} = compute(now); st.runs++; st.lastRun = now;
    if (!cfg.on) return null;
    const {d, m} = vnNow(now); if (m < cfg.fromMin || m > cfg.toMin) return null;
    const every = Math.max(5, Number(cfg.everyMin) || 15) * 60000, up = {}; let ns = 0, nl = 0;
    const put = (root, uid, list) => { const cur = obj(store.get(`${root}/${uid}`)), prev = new Set((cur.list || []).map(x => x.id)), noNew = list.every(x => prev.has(x.id));
      if (cur.at && now - Number(cur.at) < every && noNew) return false; // chưa tới lượt nhắc lại (có đơn MỚI quá hạn thì nhắc ngay)
      up[`${root}/${uid}`] = {at: now, list: list.slice(0, 30), n: list.length}; return true; };
    Object.entries(sale).forEach(([uid, L]) => { if (put('shortRemind', uid, L)) ns++; });
    Object.entries(lead).forEach(([uid, L]) => { if (put('shortRemindLead', uid, L)) nl++; });
    // ai hết đơn quá hạn → xoá nhắc cũ
    Object.keys(obj(store.get('shortRemind'))).forEach(uid => { if (!sale[uid]) up['shortRemind/' + uid] = null; });
    Object.keys(obj(store.get('shortRemindLead'))).forEach(uid => { if (!lead[uid]) up['shortRemindLead/' + uid] = null; });
    if (ns || nl) { up[`shortRemindLog/${d}/sale`] = (Number(store.get(`shortRemindLog/${d}/sale`)) || 0) + ns; up[`shortRemindLog/${d}/lead`] = (Number(store.get(`shortRemindLog/${d}/lead`)) || 0) + nl; }
    if (Object.keys(up).length) store.update('/', up, 'shortremind');
    st.last = {sale: Object.keys(sale).length, lead: Object.keys(lead).length, orders: Object.values(sale).reduce((a, L) => a + L.length, 0), sent: ns + nl};
    return {sale, lead, sent: ns + nl};
  } catch (e) { st.lastErr = String(e && e.stack || e).slice(0, 400); console.error('[shortremind]', e); return null; }
}
function init(s) { store = s; setInterval(() => tick(), 60000).unref(); setTimeout(() => tick(), 45000).unref(); }
const status = () => Object.assign({}, st);
module.exports = {init, status, tick, _test: {compute, tick, _setStore: x => { store = x; }}};
