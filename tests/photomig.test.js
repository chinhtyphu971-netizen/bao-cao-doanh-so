// 🖼️ 22/12: chuyển ảnh base64 cũ ra file — ghi file đủ byte rồi mới bỏ base64; app vẫn đọc qua url
const fs = require('fs'), os = require('os'), path = require('path');
module.exports = async t => {
  const M = require('../vps/photomig.js'), mockStore = require('./mockstore');
  const st = mockStore(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-'));
  const img = 'data:image/jpeg;base64,' + Buffer.from('ANH-THAT-123').toString('base64');
  st.set('packPhotos', {inv1: {ph1: {data: img, kind: 'packed', at: 1}, ph2: {url: 'https://x/y.jpg', sp: 'a'}}});
  st.set('depositProofs', {inv2: {p9: {data: img, kind: 'chat'}}});
  M.init(st, dir, rel => 'https://vps/files/' + rel + '?t=1');
  M._test.step(); // tắt → không làm gì
  t.ok(st.get('packPhotos/inv1/ph1/data') === img, 'chưa bật system/photoMigOn → không đụng ảnh');
  st.set('system/photoMigOn', true); M._test.step();
  const a = st.get('packPhotos/inv1/ph1'), b = st.get('depositProofs/inv2/p9');
  t.ok(a && !a.data && a.url === 'https://vps/files/packPhotos/inv1/ph1.jpg?t=1' && a.kind === 'packed' && b && !b.data && b.url, 'bật → ảnh base64 thành file + url, giữ thông tin khác (kind, at)');
  t.ok(fs.readFileSync(path.join(dir, 'packPhotos/inv1/ph1.jpg')).toString() === 'ANH-THAT-123', 'file ghi đúng nội dung ảnh');
  t.ok(st.get('packPhotos/inv1/ph2/url') === 'https://x/y.jpg' && M._test.countLeft() === 0, 'ảnh đã là url thì để nguyên; hết ảnh cũ');
};
