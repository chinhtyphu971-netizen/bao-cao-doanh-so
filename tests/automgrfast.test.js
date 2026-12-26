// ⚡ 26/12: vòng 15 giây của máy chia data không được chép cả danh sách khách khi không có data chờ (trước: 1,2–2,5 giây/lần → máy chủ đứng)
module.exports = async function (t) {
  const A = require('../vps/automgr.js');
  const leads = {}; for (let i = 0; i < 45000; i++) leads['l' + i] = {phone: '09' + i, assignedTo: 'u' + (i % 30), assignedAt: 1, distBy: 'vps', distributedDate: '2026-12-01', raw: {a: i, b: 'x'.repeat(40)}};
  const root = {autoMgr: {mode: 'shadow'}, users: {u1: {name: 'A', role: 'staff'}}, branches: {}, leads};
  let leadReads = 0;
  const store = {get: p => { const a = String(p).split('/').filter(Boolean); let x = root; for (const s of a) { x = x && x[s]; } if (a[0] === 'leads' && a.length === 1) leadReads++; return x; }, set() {}, update() {}};
  A._test._setStore(store);
  const t0 = Date.now(); for (let i = 0; i < 5; i++) A.tick(); const ms = (Date.now() - t0) / 5;
  t.ok(ms < 150, `1 vòng với 45.000 khách, không có data chờ: ${ms.toFixed(1)}ms (phải < 150ms)`);
  const S = A._test.snap('2026-12-26'); t.ok(Array.isArray(S.leads) && S.leads.length === 45000, 'khi cần chia vẫn đọc đủ danh sách khách');
};
