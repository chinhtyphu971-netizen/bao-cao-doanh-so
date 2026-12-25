// 🎂 25/12: quà sinh nhật nhân viên — đúng ngày (giờ VN, từ 7h) +1 lượt chuyên cần, mỗi năm 1 lần
module.exports = async function (t) {
  const M = require('../vps/staffbday.js')._test;
  const C = require('../vps/core');
  const root = {staffInfo: {a: {birthday: '2000-12-26'}, b: {birthday: '1999-12-27'}, c: {birthday: '2001-12-26'}}, users: {a: {name: 'A'}, b: {name: 'B'}, c: {name: 'C', loginBlocked: true}}, attBal: {a: {left: -2}}};
  const S = {get: p => C.getAt(root, C.splitPath(p)), update: (p, o) => { for (const [k, v] of Object.entries(o)) { const a = C.splitPath(k); let x = root; a.slice(0, -1).forEach(s => { x = x[s] = x[s] || {}; }); x[a[a.length - 1]] = v; } }};
  M._set(S);
  const at = (h) => new Date(Date.UTC(2026, 11, 26, h, 0, 0));
  t.eq(M.tick(at(6)), 0, 'trước 7h sáng → chưa tặng');
  t.eq(M.tick(at(8)), 1, 'đúng ngày 26/12 → tặng 1 người (C đã nghỉ, B là 27/12)');
  t.eq(root.attBal.a.left, -1, 'lượt chuyên cần A: -2 → -1');
  t.ok(root.luckyGrantLog && root.luckyGrantLog.bday_2026_a, 'có ghi nhật ký tặng lượt');
  t.eq(M.tick(at(15)), 0, 'chạy lại trong ngày → không tặng lần 2');
};
