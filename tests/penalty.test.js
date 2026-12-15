// Phạt báo cáo: ai chưa nộp báo cáo hôm qua → team bị phạt · có thẻ miễn phạt thì dùng thẻ thay vì phạt
const M = require('../vps/automgr.js')._test, mockStore = require('./mockstore');
module.exports = async function (t) {
  const day = '2026-12-14', subAt = Date.parse('2026-12-14T20:00:00+07:00');
  const users = [{id: 'a', name: 'A', role: 'staff', branchId: 'T1'}, {id: 'b', name: 'B', role: 'staff', branchId: 'T1'}, {id: 'c', name: 'C', role: 'staff', branchId: 'T2'}, {id: 'd', name: 'D', role: 'staff', branchId: 'T3'}];
  const st = mockStore({reports: {r1: {date: day, userId: 'a', submittedAt: subAt}, r2: {date: day, userId: 'c', submittedAt: subAt}}, penaltyPasses: {d: 1}});
  M._setStore(st); const r = M.penaltyCompute({users}, day);
  t.eq(Object.keys(r.branches).sort(), ['T1'], 'B chưa nộp → Team T1 bị phạt · Team T2 nộp đủ không bị phạt');
  t.eq(r.passUsed.map(x => x.id), ['d'], 'D chưa nộp nhưng có thẻ miễn phạt → dùng thẻ, Team T3 không bị phạt');
  const st2 = mockStore({reports: {r1: {date: day, userId: 'a', submittedAt: Date.parse('2026-12-15T00:30:00+07:00')}}});
  M._setStore(st2); t.ok(!!M.penaltyCompute({users: users.slice(0, 1)}, day).branches.T1, 'nộp sau 0:00 hôm sau → vẫn tính là chưa nộp (phạt)');
};
