// Nhật ký cộng/trừ lượt quay: mọi thay đổi attBal / luckyBonus đều ghi spinLog (ai, lúc nào, trước → sau)
const fs = require('fs'), os = require('os'), path = require('path'), Store = require('../vps/store.js');
module.exports = async function (t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-')), st = new Store(dir); st.audit = require('../vps/spinaudit.js');
  const logs = () => { const L = st.get('spinLog'); return L ? Object.values(L).flatMap(d => Object.values(d)) : []; };
  st.write([['attBal/u1', {left: 2, streak: 1, selfSpun: 3}]], 'attauto');
  st.write([['attBal/u1/left', 12]], 'app:gm1');
  st.write([['luckyBonus/u2/n', 5], ['luckyBonus/u2/left', 1]], 'srv');
  st.write([['attBal/u1/streak', 4]], 'app:gm1'); // chuỗi không phải lượt → không ghi
  st.write([['reports/x', {a: 1}]], 'app:u1');      // không liên quan → không ghi
  const L = logs().sort((a, b) => a.f.localeCompare(b.f) || a.b - b.b);
  const s = L.map(x => `${x.u} ${x.f} ${x.a}→${x.b} ${x.by}`);
  t.ok(s.includes('u1 attBal.left 0→2 attauto') && s.includes('u1 attBal.selfSpun 0→3 attauto'), 'ghi cả object: ghi từng trường lượt đổi + nguồn (attauto)');
  t.ok(s.includes('u1 attBal.left 2→12 app:gm1'), 'sửa tay +10 lượt từ app → ghi rõ người sửa (app:gm1), 2 → 12');
  t.ok(s.includes('u2 luckyBonus.n 0→5 srv') && s.includes('u2 luckyBonus.left 0→1 srv'), 'máy chủ quay thưởng đổi lượt tặng → ghi (srv)');
  t.eq(L.length, 5, 'chuỗi buổi, dữ liệu khác không ghi nhật ký (đúng 5 dòng)');
  st.cas('attBal/u1/left', require('../vps/core.js').hashOf(12), 11, 'app:u1'); t.ok(logs().some(x => x.f === 'attBal.left' && x.a === 12 && x.b === 11 && x.by === 'app:u1'), 'giao dịch (cas) cũng ghi nhật ký');
  try { fs.rmSync(dir, {recursive: true, force: true}); } catch (e) {}
};
