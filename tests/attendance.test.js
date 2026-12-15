// Chấm công: tách giờ chấm, tính đúng giờ / muộn / quên chấm / Chủ nhật nghỉ, cộng trừ lượt chuyên cần
const A = require('../vps/attauto.js')._test, mockStore = require('./mockstore');
const sp = L => A.attSplit(L);
module.exports = async function (t) {
  t.eq(sp(['07:55', '11:32']), {am: '07:55', amOut: '11:32', pm: null, pmOut: null}, 'chấm 07:55 + 11:32 → 11:32 là RA trưa (sửa 14/12, không coi là chấm trùng)');
  t.eq(sp(['07:55', '08:20']), {am: '07:55', amOut: null, pm: null, pmOut: null}, 'chấm 2 lần sát nhau buổi sáng (<60 phút, trước 11:00) → coi là trùng');
  t.eq(sp(['07:50', '11:31', '13:25', '17:02']), {am: '07:50', amOut: '11:31', pm: '13:25', pmOut: '17:02'}, 'đủ 4 lần chấm tách đúng 4 buổi');
  t.eq(sp(['13:20', '16:40']), {am: null, amOut: null, pm: '13:20', pmOut: '16:40'}, 'chấm chiều 13:20 + 16:40 → 16:40 là RA (từ 16:30 luôn là ra)');
  // Ngày 2026-12-16 (thứ 4) · u1 đúng giờ đủ 4 buổi · u2 muộn sáng · u3 quên chấm về chiều
  const day = '2026-12-16', P = {}; const punch = (mid, L) => { P[mid] = {}; L.forEach(x => { P[mid]['t' + x.replace(':', '') + '00'] = 1; }); };
  punch('p1', ['07:40', '11:31', '13:20', '17:05']); punch('p2', ['08:10', '11:31', '13:20', '17:05']); punch('p3', ['07:40', '11:31', '13:20']); punch('p4', ['07:40', '11:31', '13:20', '17:05']);
  const st = mockStore({attPunch: {[day]: P}, attMap: {1: 'u1', 2: 'u2', 3: 'u3', 4: 'u4'}, luckyCfgAtt: {enabled: true, inTime: '08:00', outNoon: '11:30', inNoon: '13:30', outTime: '17:00', grace: 0, maxNeg: 3},
    users: {u1: {name: 'A', role: 'staff'}, u2: {name: 'B', role: 'staff'}, u3: {name: 'C', role: 'staff'}, u4: {name: 'D', role: 'staff'}}, attBal: {u1: {left: 0}, u2: {left: 0}, u3: {left: 0}, u4: {left: 0}}});
  A._setStore(st); let S = A.load(); A.attApply(S, A.attCalc(S, '2026-12-17', 9), true);
  t.eq(st.get('attBal/u1/left'), 2, 'đúng giờ sáng + chiều → +2 lượt');
  t.eq([st.get(`attDays/${day}/u2/amS`), st.get('attBal/u2/left')], ['late', -1], 'vào muộn sáng → "late", −2 (+1 chiều) = −1');
  t.eq([st.get(`attDays/${day}/u3/poS`), st.get('attBal/u3/left')], ['miss', 0], 'quên chấm về chiều → "miss", −2 (+2 vào đúng giờ) = 0');
  // chạy lại lần 2 không được cộng trừ thêm
  S = A.load(); A.attApply(S, A.attCalc(S, '2026-12-17', 9).filter(r => !r.done), true);
  t.eq(st.get('attBal/u1/left'), 2, 'chạy lại lần 2 không cộng trùng');
  // Chủ nhật nghỉ chung (chế độ '13' → CN thứ 1, 3, 5 nghỉ) · 2026-12-06 là CN đầu tháng 12
  t.ok(A.attOffSun({'2026-12': {mode: '13'}}, '2026-12-06') && !A.attOffSun({'2026-12': {mode: '13'}}, '2026-12-13'), 'Chủ nhật nghỉ: chế độ 1-3 → 06/12 nghỉ, 13/12 đi làm');
  const sun = '2026-12-06', st2 = mockStore({attPunch: {[sun]: {p1: {t074000: 1, t113100: 1}}}, attMap: {1: 'u1'}, goalSettings: {sundays: {'2026-12': {mode: '13'}}}, luckyCfgAtt: {enabled: true, maxNeg: 3}, users: {u1: {name: 'A', role: 'staff'}}, attBal: {u1: {left: 0}}});
  A._setStore(st2); S = A.load(); A.attApply(S, A.attCalc(S, '2026-12-07', 9), true);
  t.eq([st2.get(`attDays/${sun}/u1/amS`), st2.get('attBal/u1/left')], ['offpunch', -2], 'chấm công ngày Chủ nhật nghỉ → không công, −2 lượt (1 lần)');
};
