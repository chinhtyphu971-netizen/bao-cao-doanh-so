// Kiểm tra máy chủ CHẶN app bản cũ ghi dữ liệu (chạy máy chủ thật trên cổng tạm, dữ liệu tạm)
const path = require('path'), fs = require('fs'), os = require('os'), cp = require('child_process');
const WebSocket = require(path.join(__dirname, '../vps/node_modules/ws'));
module.exports = async function (t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bcds-')), PORT = 18000 + Math.floor(Math.random() * 1000), KEY = 'test-key';
  const srv = cp.spawn(process.execPath, [path.join(__dirname, '../vps/server.js')], {env: Object.assign({}, process.env, {BAOCAO_CHILD: '1', PORT: String(PORT), ICLOCK_PORT: String(PORT + 1000), DATA_DIR: dir, ADMIN_KEY: KEY}), stdio: 'ignore'});
  const base = `http://127.0.0.1:${PORT}`, sleep = ms => new Promise(r => setTimeout(r, ms));
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (e) {} await sleep(200); }
    const adm = (sub, body) => fetch(`${base}/admin/${sub}`, {method: 'POST', headers: {'Content-Type': 'application/json', 'x-admin-key': KEY, Authorization: 'Bearer ' + KEY}, body: JSON.stringify(body)}).then(r => r.json());
    const tok = (await adm('token', {uid: 'u1', role: 'staff', days: 1})).token;
    t.ok(!!tok, 'lấy được vé đăng nhập thử');
    const client = b => new Promise(ok => { const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`); let id = 0; const P = new Map(), olds = [];
      ws.on('message', d => { const m = JSON.parse(d); if (m.t === 'old') olds.push(m); if (m.t === 'auth') ok(api); if (m.t === 'r' && P.has(m.id)) { P.get(m.id)(m); P.delete(m.id); } });
      ws.on('open', () => ws.send(JSON.stringify(b === undefined ? {t: 'auth', token: tok} : {t: 'auth', token: tok, b})));
      const req = m => new Promise(r => { m.id = ++id; P.set(m.id, r); ws.send(JSON.stringify(m)); });
      const api = {write: (p, v) => req({t: 'w', w: [[p, v]]}), olds, close: () => ws.close()}; });
    // chưa đặt minBuild → ai cũng ghi được
    let c = await client(undefined); t.ok((await c.write('t/a', 1)).ok, 'chưa đặt bản tối thiểu: app cũ vẫn ghi được'); c.close();
    await adm('set', {path: 'system/minBuild', value: '2026-12-15k'});
    c = await client(undefined); let r = await c.write('t/b', 1); t.ok(!r.ok && r.err === 'old_build' && c.olds.length === 1, 'app quá cũ (không gửi số bản) bị chặn ghi + được báo tải lại'); c.close();
    c = await client('2026-12-15j'); r = await c.write('t/c', 1); t.ok(!r.ok && r.err === 'old_build', 'bản 15j < 15k bị chặn ghi'); c.close();
    c = await client('2026-12-15k'); t.ok((await c.write('t/d', 1)).ok, 'bản đúng 15k ghi được'); c.close();
    c = await client('2026-12-16a'); t.ok((await c.write('t/e', 1)).ok, 'bản mới hơn ghi được'); c.close();
  } finally { srv.kill('SIGKILL'); fs.rmSync(dir, {recursive: true, force: true}); }
};
