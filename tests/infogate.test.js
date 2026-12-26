// 🪪 25/12: chưa điền đủ thông tin nhân viên → máy chủ không cho quay (trừ Quản lý chung); app và máy chủ cùng danh sách ô bắt buộc
const path = require('path'), fs = require('fs'), Module = require('module');
module.exports = async function (t) {
  const origLoad = Module._load; Module._load = function (r, ...a) { if (r === './_shared' || r === 'firebase-admin') return {admin: {database: {ServerValue: {}}}, db: () => ({}), onVps: true}; return origLoad.call(this, r, ...a); };
  let I; try { delete require.cache[require.resolve('../api/lucky-spin.js')]; I = require('../api/lucky-spin.js')._info; } finally { Module._load = origLoad; delete require.cache[require.resolve('../api/lucky-spin.js')]; }
  const full = {fullName: 'A', phone: '0901234567', birthday: '2000-01-01', cccd: '001200000001', homeAddr: 'x', liveAddr: 'y', kmToWork: '7', gmail: 'a@gmail.com', idFront: {url: 'u'}, idBack: {url: 'u'}, bankQr: {url: 'u'}};
  const D = v => ({ref: () => ({once: async () => ({val: () => v})})});
  t.eq(await I.infoGate(D(full), 'u1', {role: 'staff'}), null, 'đủ thông tin → quay được');
  t.ok((await I.infoGate(D(Object.assign({}, full, {bankQr: null})), 'u1', {role: 'staff'})).includes('Ảnh QR chuyển khoản'), 'thiếu ảnh QR → chặn, báo rõ thiếu gì');
  t.ok((await I.infoGate(D(null), 'u1', {role: 'mkt'})).length === 11, 'chưa điền gì → thiếu 11 mục');
  for (const r of ['packer', 'warehouse', 'printer']) t.eq(await I.infoGate(D(null), 'u1', {role: r}), null, `${r} (đóng gói / kho / in) không bắt buộc`);
  t.ok(/SI_ROLES = \['staff', 'team_manager', 'mkt', 'mkt_manager'\]/.test(fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8')), 'app và máy chủ cùng danh sách vai trò phải điền');
  t.eq(await I.infoGate(D(null), 'u1', {role: 'general_manager'}), null, 'Quản lý chung không bắt buộc');
  t.eq(await I.infoGate(D(null), 'u1', {role: 'staff'}, false), null, 'chạy trên Vercel (không có staffInfo) → không chặn nhầm');
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const req = [...html.slice(html.indexOf('const SI_FIELDS'), html.indexOf('let siMine')).matchAll(/\['(\w+)','[^']*','\w+',1\]/g)].map(m => m[1]).sort();
  t.eq(req.join(','), ['birthday', 'cccd', 'fullName', 'gmail', 'homeAddr', 'kmToWork', 'liveAddr', 'phone'].join(','), 'ô bắt buộc trên app khớp với máy chủ');
};
