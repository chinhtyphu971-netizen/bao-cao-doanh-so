// Thưởng team: tuần cả team không ai đi muộn → mỗi người +1 lượt VIP (trao đầu tuần sau, không trùng)
const A = require('../vps/attauto.js')._test, mockStore = require('./mockstore');
module.exports = async function (t) {
  t.eq(A.teamWeekAward({users: []}, '2026-12-21', false), [], 'tuần 14–20/12 (trước khi có luật) không xét');
  const AD = {}, wk = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'];
  wk.forEach(d => { AD[d] = {a1: {amS: 'ok', pmS: 'ok'}, a2: {amS: 'ok', pmS: 'ok'}, b1: {amS: 'ok', pmS: 'ok'}, b2: {amS: 'ok', pmS: d === '2026-12-23' ? 'late' : 'ok'}, m1: {amS: 'ok', pmS: 'ok'}, m2: {amS: 'ok', pmS: 'ok', poS: d === '2026-12-24' ? 'miss' : 'ok'}, g: {amS: 'late', pmS: 'late'}}; });
  const st = mockStore({attDays: AD, luckyBonus: {a1: {left: 2}}});
  const S = {users: [{id: 'a1', name: 'A1', role: 'staff', branchId: 'TA'}, {id: 'a2', name: 'A2', role: 'team_manager', branchId: 'TA'}, {id: 'b1', name: 'B1', role: 'staff', branchId: 'TB'}, {id: 'b2', name: 'B2', role: 'staff', branchId: 'TB'},
    {id: 'm1', name: 'M1', role: 'mkt', mktBranchId: 'MK'}, {id: 'm2', name: 'M2', role: 'mkt', mktBranchId: 'MT'}, {id: 'g', name: 'GM', role: 'general_manager', branchId: 'TA'}, {id: 'x', name: 'Nghỉ cả tuần', role: 'staff', branchId: 'TB'}]};
  A._setStore(st);
  t.eq(A.teamWeekAward(S, '2026-12-26', true), [], 'chưa hết tuần → chưa trao');
  const r = A.teamWeekAward(S, '2026-12-28', true);
  t.eq([st.get('luckyBonus/a1/left'), st.get('luckyBonus/a2/left'), st.get('luckyBonus/m1/left')], [3, 1, 1], 'team A (Quản lý chung muộn không tính) và nhóm MKT không ai muộn → mỗi người +1 lượt VIP');
  t.eq([st.get('luckyBonus/b1/left'), st.get('luckyBonus/b2/left')], [null, null], 'team B có 1 người muộn 1 buổi → cả team không được');
  t.ok(!!st.get('users/a1/teamWeekNotice') && !st.get('users/b1/teamWeekNotice'), 'báo người được thưởng');
  t.eq(st.get('luckyBonus/m2/left'), null, 'team MKT có người QUÊN CHẤM về 1 buổi → không được');
  t.eq(r.map(x => x.team + ':' + x.ok).sort(), ['b:TA:true', 'b:TB:false', 'm:MK:true', 'm:MT:false'], '4 team được xét (người nghỉ cả tuần không làm hỏng team)');
  A.teamWeekAward(S, '2026-12-29', true); t.eq(st.get('luckyBonus/a1/left'), 3, 'chạy lại không trao trùng');
};
