// 28/12: tuyệt đối không chia trùng — cả hàng chờ từng nhận số → chuyển bạn khác chưa nhận; không còn ai → để chờ
const M = require('../vps/automgr.js')._test;
module.exports = async function (t) {
  const day = '2026-12-28';
  const users = [{id: 'a', name: 'A', role: 'staff', branchId: 'T1'}, {id: 'c', name: 'C', role: 'staff', branchId: 'T2'}];
  const base = () => ({today: day, users: users.map(u => Object.assign({}, u)), branches: [{id: 'T1'}, {id: 'T2'}], checkins: {}, rotation: {branchIds: ['T1']}, perks: {}, penaltyToday: null, skips: {}, debt: {}, debtApplied: false});
  const L = [{id: 'old', assignedTo: 'a', distributedDate: '2026-12-01', phone: '0912345678'}, {id: 'new', createdAt: 1, phone: '0912345678'}];
  let r = M.distribute(Object.assign(base(), {leads: L.map(x => Object.assign({}, x)), confirms: {a: true, c: true}}), false);
  t.eq(r.out.filter(x => x.lead).map(x => x.to).join(), 'C', 'A từng nhận số → chuyển sang C (chưa nhận)');
  r = M.distribute(Object.assign(base(), {leads: L.map(x => Object.assign({}, x)), confirms: {a: true}}), false);
  t.eq(r.n, 0, 'chỉ còn A (đã từng nhận) → số để chờ, không chia trùng');
};
