// 🧹 21/12: Quản lý chọn team trực nhật SAU khi buổi sáng đã tính → vẫn cộng bù +1 cho người vào ≤ 07:15 (chỉ hôm nay, 1 lần)
const A = require('../vps/attauto.js')._test, mockStore = require('./mockstore');
module.exports = async function (t) {
  const day = '2026-12-21', P = {p1: {t071500: 1}, p2: {t071800: 1}, p3: {t071000: 1}};
  const st = mockStore({attPunch: {[day]: P}, attMap: {1: 'u1', 2: 'u2', 3: 'u3'}, luckyCfgAtt: {enabled: true, inTime: '07:30', grace: 0, maxNeg: 3},
    users: {u1: {name: 'Chi', role: 'staff', branchId: 'bChi'}, u2: {name: 'Tú', role: 'staff', branchId: 'bChi'}, u3: {name: 'Khác', role: 'staff', branchId: 'bX'}}, attBal: {u1: {left: 0}, u2: {left: 0}, u3: {left: 0}}});
  A._setStore(st); let S = A.load(); A.attApply(S, A.attCalc(S, day, 7).filter(r => !r.done), true);
  t.eq([st.get('attBal/u1/left'), st.get(`attDays/${day}/u1/dutyD`)], [1, undefined], 'chưa chọn trực nhật: vào đúng giờ +1, chưa có trực nhật');
  // 07:45 Quản lý mới chọn Team Chi trực nhật tuần này
  st.set('attDuty/2026-12-21', 'b:bChi');
  S = A.load(); A.attApply(S, A.attCalc(S, day, 7).filter(r => !r.done), true);
  t.eq([st.get('attBal/u1/left'), st.get(`attDays/${day}/u1/dutyD`)], [2, 1], 'chọn trực nhật muộn → người vào 07:15 được cộng bù +1');
  t.eq(st.get('attBal/u2/left'), 1, 'vào 07:18 (sau 07:15) → không được cộng trực nhật');
  t.eq(st.get('attBal/u3/left'), 1, 'người team khác → không được cộng');
  t.eq(st.get(`attDays/${day}/u1/amS`), 'ok', 'giữ nguyên kết quả buổi sáng');
  S = A.load(); A.attApply(S, A.attCalc(S, day, 9).filter(r => !r.done), true);
  t.eq(st.get('attBal/u1/left'), 2, 'chạy lại không cộng trùng');
  // ngày cũ không cộng bù (tránh trao ngược cho các tuần trước)
  const st2 = mockStore({attPunch: {'2026-12-14': {p1: {t071000: 1}}}, attMap: {1: 'u1'}, luckyCfgAtt: {enabled: true, inTime: '07:30', grace: 0, maxNeg: 3}, users: {u1: {name: 'Chi', role: 'staff', branchId: 'bChi'}}, attBal: {u1: {left: 0}}});
  A._setStore(st2); S = A.load(); A.attApply(S, A.attCalc(S, '2026-12-14', 9).filter(r => !r.done), true);
  st2.set('attDuty/2026-12-14', 'b:bChi'); S = A.load(); A.attApply(S, A.attCalc(S, '2026-12-21', 9).filter(r => !r.done), true);
  t.ok(!st2.get('attDays/2026-12-14/u1/dutyD'), 'chọn trực nhật cho tuần cũ → không trao ngược ngày cũ');
};
