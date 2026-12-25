// 📦 19/12: giải giới hạn số phần (luckyStock/{vòng}/{mã giải}) — trúng đủ số phần thì giải tự rời vòng quay
const path = require('path'), fs = require('fs'), os = require('os'), cp = require('child_process');
module.exports = async function (t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bcds-stock-')), PORT = 19900 + Math.floor(Math.random() * 90), KEY = 'k';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const srv = cp.spawn(process.execPath, [path.join(__dirname, '../vps/server.js')], {env: Object.assign({}, process.env, {BAOCAO_CHILD: '1', PORT: String(PORT), ICLOCK_PORT: String(PORT + 1000), DATA_DIR: dir, ADMIN_KEY: KEY}), stdio: 'ignore'});
  const base = `http://127.0.0.1:${PORT}`;
  const adm = (sub, body) => fetch(`${base}/admin/${sub}`, {method: body ? 'POST' : 'GET', headers: {'Content-Type': 'application/json', 'x-admin-key': KEY}, body: body ? JSON.stringify(body) : undefined}).then(r => r.json());
  const get = p => fetch(`${base}/admin/get?path=${encodeURIComponent(p)}`, {headers: {'x-admin-key': KEY}}).then(r => r.json());
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (e) {} await sleep(200); }
    await adm('update', {path: '/', value: {
      'users/u1': {name: 'Bạn Một', role: 'staff', branchId: 'b1'}, 'users/u2': {name: 'Bạn Hai', role: 'staff', branchId: 'b1'},
      'attBal/u1': {left: 6}, 'attBal/u2': {left: 6},
      'staffInfo/u1': {fullName: 'A', phone: '0901234567', birthday: '2000-01-01', cccd: '001200000001', homeAddr: 'x', liveAddr: 'y', kmToWork: '7', gmail: 'a@gmail.com', idFront: {url: 'u'}, idBack: {url: 'u'}, bankQr: {url: 'u'}}, 'staffInfo/u2': {fullName: 'A', phone: '0901234567', birthday: '2000-01-01', cccd: '001200000001', homeAddr: 'x', liveAddr: 'y', kmToWork: '7', gmail: 'a@gmail.com', idFront: {url: 'u'}, idBack: {url: 'u'}, bankQr: {url: 'u'}}, /* 25/12: chưa đủ thông tin nhân viên thì không quay được */
      'luckyCfgAtt': {enabled: true, prizes: [{key: 'detergent', name: '1 lọ nước giặt cao cấp', kind: 'manual', w: 99}, {key: 'luck', name: 'Chúc may mắn', kind: 'none', w: 1}]},
      'luckyStock/att/detergent': {left: 3}}});
    const tok = {u1: (await adm('token', {uid: 'u1', role: 'staff', days: 1})).token, u2: (await adm('token', {uid: 'u2', role: 'staff', days: 1})).token};
    const spin = u => fetch(`${base}/api/lucky-spin`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + tok[u]}, body: JSON.stringify({pool: 'att'})}).then(r => r.json());
    // 2 người quay CÙNG LÚC 12 lượt — giải nước giặt chỉ còn 3 phần
    const rs = await Promise.all(['u1', 'u2', 'u1', 'u2', 'u1', 'u2', 'u1', 'u2', 'u1', 'u2', 'u1', 'u2'].map(spin));
    const ok = rs.filter(r => r.ok), det = ok.filter(r => r.prize && r.prize.key === 'detergent').length;
    t.ok(ok.length === 12, 'quay đủ 12 lượt (' + ok.length + ')');
    t.ok(det === 3, 'nước giặt chỉ trúng đúng 3 phần dù tỉ lệ 99% và 2 người quay cùng lúc (' + det + ')');
    t.ok((await get('luckyStock/att/detergent/left')) === 0, 'số phần còn về 0 → giải đóng');
    // giải không đặt số phần → không giới hạn như cũ
    await adm('set', {path: 'luckyStock/att/detergent', value: null}); await adm('update', {path: '/', value: {'attBal/u1/left': 3}});
    const r2 = await Promise.all([spin('u1'), spin('u1'), spin('u1')]);
    t.ok(r2.filter(r => r.ok && r.prize.key === 'detergent').length >= 2, 'bỏ giới hạn → giải quay lại vòng như bình thường');
    // 🔁 hết phần + có giải thay thế → ô đó đổi thành giải mới (cùng tỉ lệ)
    await adm('update', {path: '/', value: {'luckyStock/att/detergent': {left: 2, then: {key: 'sausage', name: '1 cây xúc xích', short: 'Xúc xích', icon: '🌭'}}, 'attBal/u1/left': 4, 'attBal/u2/left': 4}});
    const r3 = await Promise.all(['u1', 'u2', 'u1', 'u2', 'u1', 'u2', 'u1', 'u2'].map(spin)), k3 = r3.filter(r => r.ok).map(r => r.prize.key);
    t.ok(k3.filter(k => k === 'detergent').length === 2, 'nước giặt trúng đúng 2 phần cuối (' + k3.join(',') + ')');
    t.ok(k3.filter(k => k === 'sausage').length >= 4 && r3.filter(r => r.ok && r.prize.key === 'sausage').every(r => r.prize.name === '1 cây xúc xích'), 'hết nước giặt → trúng ô đó nhận 1 cây xúc xích');
    const pz = await get('luckyCfgAtt/prizes'); const L = Array.isArray(pz) ? pz : Object.values(pz);
    t.ok(L.some(p => p.key === 'sausage' && p.name === '1 cây xúc xích' && p.w === 99) && !L.some(p => p.key === 'detergent'), 'vòng quay tự đổi ô nước giặt thành xúc xích (giữ tỉ lệ)');
  } finally { srv.kill('SIGKILL'); fs.rmSync(dir, {recursive: true, force: true}); }
};
