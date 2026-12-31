// 📥 31/12: tiện ích TikTok gửi số → hộp chờ MKT (mã kết nối, nick phải được gán, chống trùng theo ID TikTok)
const os = require('os'), path = require('path'), fs = require('fs'), crypto = require('crypto');
module.exports = async function (t) {
  const Store = require('../vps/store.js'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mkti-')), st = new Store(dir);
  require('../vps/admin-shim')._init(st, () => null, () => 'x');
  const apihost = require('../vps/apihost');
  const key = 'Abcdefghijkmnopqrstuvwxyz2345678', kh = crypto.createHash('sha256').update(key).digest('hex').slice(0, 40);
  st.update('/', {'users/m1': {name: 'Bích', role: 'mkt'}, 'users/m2': {name: 'Khác', role: 'mkt'}, [`mktIntake/keys/${kh}`]: {uid: 'm1'},
    'mktNicks/xuongsibich': {nick: '@xuongsibich', uid: 'm1', source: 'Xưởng Sỉ Bích'}, 'mktNicks/nickkhac': {nick: '@nickkhac', uid: 'm2', source: 'X'},
    'leads/L1': {phone: '0900000001', tiktokId: 'CuDa', tiktokIdL: 'cuda'}, 'leads/L2': {phone: '0933333333', phoneNorm: '933333333', source: 'Xưởng Sỉ Bích'},
    'leads/L3': {phoneNorm: 944444444, source: 'A'}, 'leads/L4': {phoneNorm: '944444444', source: 'B'}, 'leads/L5': {phoneNorm: '944444444', source: 'C'}, 'leads/L6': {phoneNorm: '944444444', source: 'D'}, 'leads/L7': {phoneNorm: '955555555', source: 'Nguồn khác'}});
  const call = async (method, body, k = key) => { const r = await apihost.runStored({name: 'mkt-intake', method, headers: {'content-type': 'application/json', 'x-intake-key': k}, body: body ? JSON.stringify(body) : null}); return {s: r.status, j: JSON.parse(r.body || '{}')}; };
  let r = await call('GET', null, 'saiMaKetNoi1234567890xx'); t.ok(r.s === 401, 'sai mã kết nối → từ chối');
  st.set('mktExtCfg', {quick: {a: {label: 'Xin lại SĐT', text: 'Bạn gửi lại số nhé'}}, notice: 'Chào team', latest: '1.0.1'});
  r = await call('GET'); t.ok(r.s === 200 && r.j.name === 'Bích' && r.j.nicks.length === 1, 'đúng mã → biết bạn MKT + nick đã gán');
  t.ok(r.j.cfg && r.j.cfg.quick.length === 1 && r.j.cfg.quick[0].label === 'Xin lại SĐT' && r.j.cfg.notice === 'Chào team' && r.j.cfg.latest === '1.0.1', '⚙️ tiện ích nhận cấu hình từ app (tin nhắn nhanh, thông báo, bản mới nhất)');
  r = await call('POST', {nick: '@lạ', items: [{phone: '0911111111'}]}); t.ok(r.s === 403 && st.get('mktIntake/unknownNick/l'), 'nick chưa gán → từ chối + báo quản lý');
  r = await call('POST', {nick: '@nickkhac', items: [{phone: '0911111111'}]}); t.ok(r.s === 403, 'nick của bạn MKT khác → từ chối');
  r = await call('POST', {nick: '@XuongSiBich', items: [{phone: '0911 111 111', tiktokId: '@khach1', name: 'Lan'}, {phone: '84922222222', tiktokId: 'cuda'}, {phone: '123'}, {phone: '0911111111'}]});
  const ib = Object.values(st.get('mktIntake/inbox/m1') || {});
  t.ok(r.s === 200 && r.j.added === 1 && ib.length === 1 && ib[0].phone === '0911111111' && ib[0].tiktokId === 'khach1' && ib[0].source === 'Xưởng Sỉ Bích', 'số hợp lệ vào hộp chờ kèm ID TikTok + Nguồn của nick');
  t.eq(r.j.results.map(x => x.status), ['ok', 'dup_tiktok', 'invalid', 'dup_inbox'], 'khách đã có trong kho (ID TikTok) / số sai / trùng hộp chờ → không nhận');
  r = await call('POST', {nick: '@xuongsibich', items: [{phone: '0933333333'}, {phone: '0944444444'}, {phone: '0955555555'}]});
  t.eq(r.j.results.map(x => x.status), ['dup_phone', 'dup_phone', 'ok'], 'SĐT đã có trong kho cùng Nguồn / đủ 4 lần → báo ngay; nguồn khác chưa đủ 4 lần → vẫn nhận (như nhập tay)');
};
