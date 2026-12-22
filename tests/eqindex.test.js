// ⚡ 22/12: chỉ mục cho truy vấn "bằng" (kiểm tra trùng SĐT) — kết quả phải GIỐNG HỆT quét toàn bộ, và tự cập nhật khi data đổi
const os = require('os'), path = require('path'), fs = require('fs');
const Store = require('../vps/store.js'), C = require('../vps/core.js');
module.exports = async function (t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eqi-')), st = new Store(dir);
  const leads = {}; for (let i = 0; i < 3000; i++) leads['L' + i] = {phoneNorm: String(900000000 + (i % 1000)), phone: '0' + (900000000 + (i % 1000)), name: 'K' + i};
  leads.N1 = {phoneNorm: 912345678}; leads.N2 = {name: 'không số'};
  st.set('leads', leads);
  const q = v => ({by: 'child', child: 'phoneNorm', hs: true, sv: v, he: true, ev: v});
  const scan = v => { const r = C.runQuery(st.get('leads'), q(v)); return r.length ? Object.fromEntries(r) : null; };
  const same = v => JSON.stringify(st.eqQuery('leads', q(v))) === JSON.stringify(scan(v));
  t.ok(same('900000005') && same('912345678') && same(912345678) && same('khong-co'), 'tra chỉ mục ra ĐÚNG như quét toàn bộ (kể cả phân biệt số/chuỗi, không có kết quả)');
  st.set('leads/L5/phoneNorm', '988888888'); st.update('/', {'leads/NEW': {phoneNorm: '900000005'}}); st.set('leads/L1005', null);
  t.ok(same('900000005') && same('988888888'), 'sửa SĐT / thêm data / xoá data → chỉ mục tự cập nhật đúng');
  st.set('leads', {A: {phoneNorm: '1'}}); t.ok(same('1') && same('900000005'), 'ghi đè cả kho → dựng lại chỉ mục đúng');
  const big = {}; for (let i = 0; i < 40000; i++) big['B' + i] = {phoneNorm: String(i)}; st.set('leads', big);
  st.eqQuery('leads', q('5')); let t0 = Date.now(); for (let i = 0; i < 300; i++) st.eqQuery('leads', q(String(i * 7))); const ms = Date.now() - t0;
  t.ok(ms < 200, '300 lần tra trùng SĐT trên kho 40.000 data mất ' + ms + 'ms (trước đây ~45ms MỖI lần)');
};
