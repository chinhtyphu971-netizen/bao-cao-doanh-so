// Vòng quay: 6 lượt thật tặng 1 · lượt tặng KHÔNG đếm · chuỗi 10 ngày đủ công tự trao, không trao trùng
const fs = require('fs'), path = require('path'), A = require('../vps/attauto.js')._test, mockStore = require('./mockstore');
module.exports = async function (t) {
  const src = fs.readFileSync(path.join(__dirname, '../api/lucky-spin.js'), 'utf8');
  const line = (src.match(/^const bonusStep = .*$/m) || [])[0]; t.ok(!!line, 'tìm thấy bộ đếm lượt tặng (bonusStep)');
  const bonusStep = new Function('BONUS6', line.replace(/^const bonusStep = /, 'return ').replace(/; \/\/.*$/, '').replace(/;\s*$/, ''))(6);
  let c = {}, seq = []; for (let i = 0; i < 13; i++) { const r = bonusStep(c); c = r.val; seq.push(r.gift ? 'T' : '.'); }
  t.eq(seq.join(''), '.....T.....T.', 'lượt thật 1–6 → tặng ở lượt 6, lượt thật kế tiếp đếm lại từ 1');
  t.eq(c.left, 2, 'sau 12 lượt thật có 2 lượt tặng');
  t.ok(/if \(tx\.committed && rec\.tier\)/.test(src), 'vòng Sale/MKT: chỉ lượt theo mốc mới đếm (lượt tặng 🎁 không đếm)');
  t.ok(/pool === 'att' && u\.role !== 'general_manager' && !fromGift/.test(src) && /attBal\/\$\{uid\}\/gift/.test(src), 'vòng Chuyên cần: lượt "+N lượt quay chuyên cần" (trúng thưởng) không đếm');
  // chuỗi 10 ngày đủ công → tự trao 1 lượt, chạy lại không trao trùng
  const AD = {}; for (let d = 1; d <= 11; d++) { const ds = `2026-12-${String(d).padStart(2, '0')}`; AD[ds] = {u1: {amS: 'ok', aoS: 'ok', pmS: 'ok', poS: 'ok'}, u2: {amS: d === 5 ? 'late' : 'ok', aoS: 'ok', pmS: 'ok', poS: 'ok'}}; }
  const st = mockStore({attDays: AD, luckyBonus: {u1: {left: 0}}});
  A._setStore(st); const S = {users: [{id: 'u1', name: 'A', role: 'staff'}, {id: 'u2', name: 'B', role: 'staff'}]};
  const r1 = A.streakAward(S, '2026-12-12', true);
  t.eq([st.get('luckyBonus/u1/left'), st.get('attStreak/u1/n'), !!st.get('users/u1/streakNotice'), st.get('attStreak/u2')], [1, 1, true, null], 'đủ 10 ngày → +1 lượt + báo người nhận · người đi muộn ngày 5 chưa đủ chuỗi');
  A.streakAward(S, '2026-12-12', true); t.eq(st.get('luckyBonus/u1/left'), 1, 'chạy lại không trao trùng');
  t.eq(r1.length, 1, 'chỉ 1 người được trao');
};
