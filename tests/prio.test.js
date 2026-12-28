// 28/12: ưu tiên theo ngày (autoMgr/prio) — người ưu tiên nhận trước tới cap, sau đó chia đều toàn bộ
const M = require('../vps/automgr.js')._test;
module.exports = async function (t) {
  const day = '2026-12-28';
  const users = [{id: 'g', name: 'G', role: 'general_manager'}, {id: 'a', name: 'A', role: 'staff', branchId: 'T1'}, {id: 'c', name: 'C', role: 'staff', branchId: 'T2'}];
  const L = []; ['a', 'c'].forEach(u => { for (let i = 0; i < 100; i++) L.push({id: u + i, assignedTo: u, distributedDate: day}); }); for (let i = 0; i < 98; i++) L.push({id: 'g' + i, assignedTo: 'g', distributedDate: day});
  for (let i = 0; i < 8; i++) L.push({id: 'n' + i, createdAt: i + 1, phone: '09100000' + i});
  const S = {today: day, users, branches: [{id: 'T1'}, {id: 'T2'}], leads: L, checkins: {}, confirms: {a: true, c: true, g: true}, rotation: {branchIds: ['T1']}, perks: {}, penaltyToday: null, skips: {}, debt: {}, debtApplied: false, prio: {uids: ['g'], cap: 100}};
  const to = M.distribute(S, false).out.filter(x => x.lead).map(x => x.to);
  t.eq(to.slice(0, 2).join(), 'G,G', 'G (ưu tiên) nhận trước tới đủ 100');
  t.eq(to.filter(x => x === 'G').length, 4, 'đủ 100 rồi G vẫn nằm trong lượt chia đều toàn bộ (2 + 2)');
  t.eq(to.filter(x => x === 'A').length, 2, 'A chia đều'); t.eq(to.filter(x => x === 'C').length, 2, 'C chia đều');
};
