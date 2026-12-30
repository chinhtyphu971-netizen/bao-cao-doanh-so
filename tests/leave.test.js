// 🗓️ 30/12: xin nghỉ — nghỉ đã duyệt không trừ lượt; nghỉ không duyệt −3 (cả ngày không chấm, hoặc vắng nửa buổi)
const A = require('../vps/attauto.js')._test, mockStore = require('./mockstore');
module.exports = async function (t) {
  const d0 = '2027-01-04', d1 = '2027-01-05'; // thứ 2, thứ 3
  const P = {}; P['2027-01-02'] = {p1: {t072000: 1}, p2: {t072000: 1}, p3: {t072000: 1}, p4: {t072000: 1}};
  P[d0] = {p1: {t072000: 1, t113100: 1, t125500: 1, t170100: 1}, p4: {t125500: 1, t170100: 1}}; // u2, u3 không chấm cả ngày · u4 vắng sáng
  P[d1] = {p1: {t072000: 1}, p2: {t072000: 1}, p3: {t072000: 1}, p4: {t072000: 1}};
  const st = mockStore({attPunch: P, attMap: {1: 'u1', 2: 'u2', 3: 'u3', 4: 'u4'}, luckyCfgAtt: {enabled: true, inTime: '07:30', inNoon: '13:00', outNoon: '11:30', outTime: '17:00', grace: 0, maxNeg: 3},
    users: {u1: {name: 'A', role: 'staff', branchId: 'b1'}, u2: {name: 'B', role: 'staff', branchId: 'b1'}, u3: {name: 'C', role: 'staff', branchId: 'b1'}, u4: {name: 'D', role: 'staff', branchId: 'b1'}},
    attBal: {u1: {left: 0}, u2: {left: 2, streak: 3}, u3: {left: 2, streak: 3}, u4: {left: 2}},
    leaveReq: {r1: {uid: 'u2', date: d0, part: 'full', status: 'approved'}, r2: {uid: 'u3', date: d0, part: 'full', status: 'rejected'}}});
  A._setStore(st); let S = A.load(); A.absentDays(S, d1, true);
  t.eq([st.get('attBal/u2/left'), st.get('attBal/u2/streak'), st.get(`attDays/${d0}/u2/absS`)], [2, 3, 'leave'], 'nghỉ cả ngày ĐÃ DUYỆT → không trừ, giữ chuỗi');
  t.eq([st.get('attBal/u3/left'), st.get('attBal/u3/streak'), st.get(`attDays/${d0}/u3/absS`)], [-1, 0, 'absent3'], 'nghỉ bị TỪ CHỐI → −3, đứt chuỗi');
  A.absentDays(A.load(), d1, true); t.eq(st.get('attBal/u3/left'), -1, 'chạy lại không trừ trùng');
  st.set('leaveReq/r2/status', 'approved'); A.absentDays(A.load(), d1, true);
  t.eq([st.get('attBal/u3/left'), st.get(`attDays/${d0}/u3/absS`)], [2, 'leave'], 'duyệt bù sau → trả lại +3');
  S = A.load(); A.attApply(S, A.attCalc(S, d0, 20).filter(r => !r.done), true);
  t.eq([st.get(`attDays/${d0}/u4/amS`), st.get(`attDays/${d0}/u4/amD`)], ['absent', -3], 'vắng buổi sáng không có đơn → buổi sáng −3');
  // có đơn nghỉ sáng đã duyệt → không trừ
  const st2 = mockStore({attPunch: {[d0]: {p4: {t125500: 1, t170100: 1}, p1: {t072000: 1}}}, attMap: {1: 'u1', 4: 'u4'}, luckyCfgAtt: {enabled: true, inTime: '07:30', inNoon: '13:00', outNoon: '11:30', outTime: '17:00', grace: 0, maxNeg: 3},
    users: {u1: {name: 'A', role: 'staff'}, u4: {name: 'D', role: 'staff'}}, attBal: {u4: {left: 2, streak: 2}}, leaveReq: {x: {uid: 'u4', date: d0, part: 'am', status: 'approved'}}});
  A._setStore(st2); S = A.load(); A.attApply(S, A.attCalc(S, d0, 20).filter(r => !r.done), true);
  t.eq([st2.get(`attDays/${d0}/u4/amS`), st2.get(`attDays/${d0}/u4/aoS`), st2.get('attBal/u4/left'), st2.get('attBal/u4/streak')], ['leave', 'skip', 3, 3], 'nghỉ sáng đã duyệt: buổi sáng ghi "nghỉ", không trừ, chiều đúng giờ +1, chuỗi giữ');
  // trước LEAVE_FROM không áp
  t.eq(A.absentDays(A.load(), '2026-12-31', true).length, 0, 'trước 01/01/2027 chưa áp');
};
