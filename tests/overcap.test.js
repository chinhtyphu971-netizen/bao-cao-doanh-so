// 24/12: mọi team đủ 50 data → data dư chia đều tiếp cho người của team được chia hôm nay (không dồn "Chờ chia")
const M = require('../vps/automgr.js')._test;
module.exports = async function (t) {
  const day = '2026-12-24';
  const users = [{id: 'a', name: 'A', role: 'staff', branchId: 'T1'}, {id: 'b', name: 'B', role: 'staff', branchId: 'T1'}, {id: 'c', name: 'C', role: 'staff', branchId: 'T2'}];
  const leads = [];
  ['a', 'b', 'c'].forEach(u => { for (let i = 0; i < 50; i++) leads.push({id: u + i, assignedTo: u, distributedDate: day}); });
  for (let i = 0; i < 6; i++) leads.push({id: 'n' + i, createdAt: i + 1, phone: '09000000' + i});
  const S = {today: day, users, branches: [{id: 'T1'}, {id: 'T2'}], leads, checkins: {}, confirms: {a: true, b: true, c: true},
    rotation: {branchIds: ['T1']}, perks: {}, penaltyToday: null, skips: {}, debt: {}, debtApplied: false};
  const r = M.distribute(S, false), to = r.out.filter(x => x.lead).map(x => x.to);
  t.eq(r.n, 6, 'đủ 50 hết vẫn chia hết 6 data dư');
  t.eq(to.filter(x => x === 'A').length, 3, 'A (team được chia) nhận 3');
  t.eq(to.filter(x => x === 'B').length, 3, 'B (team được chia) nhận 3 — chia đều');
  t.ok(!to.includes('C'), 'C (team nghỉ xoay vòng) không nhận data dư');
  const L2 = []; ['a', 'b', 'c'].forEach(u => { for (let i = 0; i < (u === 'a' ? 40 : 50); i++) L2.push({id: u + i, assignedTo: u, distributedDate: day}); });
  for (let i = 0; i < 6; i++) L2.push({id: 'm' + i, createdAt: i + 1});
  const to2 = M.distribute(Object.assign({}, S, {leads: L2, users: users.map(u => Object.assign({}, u))}), false).out.filter(x => x.lead).map(x => x.to);
  t.ok(to2.every(x => x === 'A'), 'còn người chưa đủ 50 → chia cho người đó trước như cũ');
};
