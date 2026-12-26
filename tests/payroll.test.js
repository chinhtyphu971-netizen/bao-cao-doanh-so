// 💵 26/12: bảng lương — data MKT tính thưởng theo tỉ lệ chốt 5% / 5,5%; doanh số Sale theo Abit (giao thành công trong tháng)
const path = require('path'), fs = require('fs');
module.exports = async function (t) {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const grab = n => { const i = html.indexOf('function ' + n + '('); return html.slice(i, html.indexOf('\n', i)); };
  const head = html.slice(html.indexOf('const PAY_ROLES'), html.indexOf('\n', html.indexOf('const PAY_ROLES')));
  const vn = html.slice(html.indexOf('const payVnDate'), html.indexOf('\n', html.indexOf('const payVnDate')));
  const body = html.slice(html.indexOf('function payInvAbit('), html.indexOf('function payCong('));
  const F = new Function(head + '\n' + vn + '\n' + grab('payMktData') + '\n' + body + '\nreturn {payMktData, payInvAbit};')();
  t.eq(F.payMktData(1000, 40), 800, 'tỉ lệ 4% → cắt còn 800 data');
  t.eq(F.payMktData(1000, 52), 1000, 'tỉ lệ 5,2% → giữ nguyên 1.000');
  t.eq(F.payMktData(1000, 70), 1273, 'tỉ lệ 7% → cộng lên 1.273 (làm tròn)');
  t.eq(F.payMktData(0, 0), 0, 'không có data → 0');
  const tiers = html.slice(html.indexOf('let payCfg = null'), html.indexOf('function paySaveTiers('));
  const K = new Function(tiers + '\nreturn {payKmAllow, set: c=>{ payCfg = c; }};')();
  t.eq(K.payKmAllow(6.9), 0, 'phụ cấp đi lại: dưới 7 km → 0');
  t.eq(K.payKmAllow(7), 350000, 'từ 7 km → 350.000đ (mốc mặc định)');
  K.set({tiers: [{km: 7, amt: 350000}, {km: 15, amt: 500000}]}); t.eq(K.payKmAllow(16), 500000, 'thêm mốc 15 km → 500.000đ thì người 16 km được 500.000đ');
  const at = Date.parse('2026-12-20T10:00:00+07:00'), atNov = Date.parse('2026-11-30T23:30:00+07:00');
  t.eq(JSON.stringify(F.payInvAbit({abit: {status: 'Daphatthanhcong', statusAt: at, doanhso: 413000, total: 513000}, finalAmount: 999}, '2026-12')), JSON.stringify({amt: 413000, app: false}), 'giao thành công 20/12 → lấy doanh số Abit');
  t.eq(F.payInvAbit({abit: {status: 'Muatructiep', statusAt: at}, finalAmount: 500000}, '2026-12').amt, 500000, 'mua trực tiếp, đơn cũ chưa có tiền Abit → tạm tiền hoá đơn');
  t.eq(F.payInvAbit({abit: {status: 'Muatructiep', statusAt: at}, finalAmount: 500000}, '2026-12').app, true, '…và đánh dấu "tạm"');
  t.eq(F.payInvAbit({abit: {status: 'Daphatthanhcong', statusAt: atNov, total: 1}}, '2026-12'), null, 'giao 30/11 23:30 giờ VN → tính tháng 11, không tính tháng 12');
  t.eq(F.payInvAbit({abit: {status: 'Daphathoanthanhcong', statusAt: at, total: 1}}, '2026-12'), null, 'đơn hoàn → không tính');
  t.eq(F.payInvAbit({abit: {status: 'Chuaphatduoc', statusAt: at, total: 1}}, '2026-12'), null, 'đang giao → chưa tính');
  t.eq(F.payInvAbit({shopCancelled: true, abit: {status: 'Daphatthanhcong', statusAt: at, total: 1}}, '2026-12'), null, 'đơn huỷ → không tính');
  t.eq(F.payInvAbit({abit: {parts: {1: {status: 'Daphatthanhcong', statusAt: at, total: 100}, 2: {status: 'Dathutien', statusAt: at, total: 200}}}}, '2026-12').amt, 300, 'đơn tách 2 kiện đều giao xong → cộng tiền 2 kiện');
};
