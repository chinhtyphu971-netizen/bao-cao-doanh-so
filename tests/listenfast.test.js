// ⚡ 23/12: listener truy vấn "bằng" dùng chỉ mục + ghi nhiều nhánh chỉ tính lại phần chạm listener — kết quả phải y như trước
const fs = require('fs'), os = require('os'), path = require('path');
module.exports = async t => {
  const Store = require('../vps/store.js');
  const s = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'lf-')));
  for (let i = 0; i < 50; i++) s.set('/leads/l' + i, {assignedTo: i % 3 === 0 ? 'A' : 'B', n: i});
  const got = []; const L = {path: '/leads', q: {by: 'child', child: 'assignedTo', hs: true, he: true, sv: 'A', ev: 'A'}, qid: 1, send: m => got.push(m)};
  s.addListener(L);
  const first = got[0]; t.ok(first && first.t === 'd' && Object.keys(first.v).length === 17 && Object.keys(first.v).every(k => first.v[k].assignedTo === 'A'), 'listener "bằng" (chỉ mục): đúng 17 data của A ngay lần đầu');
  got.length = 0;
  s.write([['/leads/l1/assignedTo', 'A'], ['/invoices/x', {a: 1}]]); // ghi nhiều nhánh: data chuyển sang A + hoá đơn
  t.ok(got.length === 1 && got[0].t === 'c' && got[0].c.length === 1 && got[0].c[0][0] === 'l1', 'ghi nhiều nhánh: chỉ báo đúng data vừa chuyển sang A (không tính lại cả kho)');
  got.length = 0; s.write([['/leads/l0/assignedTo', 'B'], ['/stats/y', 1]]);
  t.ok(got.length === 1 && got[0].c[0][0] === 'l0' && got[0].c[0][1] === null, 'data chuyển khỏi A → báo xoá khỏi danh sách A');
  got.length = 0; s.set('/leads', {z1: {assignedTo: 'A'}, z2: {assignedTo: 'B'}}); // ghi đè cả nhánh → dựng lại chỉ mục
  const ch = got.flatMap(m => m.c || []), added = ch.filter(x => x[1]).map(x => x[0]); t.ok(added.join() === 'z1' && !added.includes('z2') && ch.filter(x => !x[1]).length === 17, 'ghi đè cả kho → chỉ mục dựng lại, kết quả đúng');
};
