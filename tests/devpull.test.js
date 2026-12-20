// 📥 20/12: kéo lại lượt chấm từ bộ nhớ máy chấm công (attDevPull/{sn}) — chỉ nhận ngày được yêu cầu, không kéo lại ngày cũ
const path = require('path'), fs = require('fs'), os = require('os'), cp = require('child_process');
module.exports = async function (t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bcds-pull-')), PORT = 19700 + Math.floor(Math.random() * 90), KEY = 'k', SN = 'TESTSN1';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const srv = cp.spawn(process.execPath, [path.join(__dirname, '../vps/server.js')], {env: Object.assign({}, process.env, {BAOCAO_CHILD: '1', PORT: String(PORT), ICLOCK_PORT: String(PORT + 1000), DATA_DIR: dir, ADMIN_KEY: KEY}), stdio: 'ignore'});
  const base = `http://127.0.0.1:${PORT}`, dev = `http://127.0.0.1:${PORT}/iclock`;
  const adm = (sub, body) => fetch(`${base}/admin/${sub}`, {method: body ? 'POST' : 'GET', headers: {'Content-Type': 'application/json', 'x-admin-key': KEY}, body: body ? JSON.stringify(body) : undefined}).then(r => r.json());
  const get = p => fetch(`${base}/admin/get?path=${encodeURIComponent(p)}`, {headers: {'x-admin-key': KEY}}).then(r => r.json());
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (e) {} await sleep(200); }
    await adm('update', {path: '/', value: {[`attDevAllow/${SN}`]: true, [`attDevSeed/${SN}`]: 'done', 'attMap/10': 'u10', 'users/u10': {name: 'Vũ Bích', role: 'mkt'},
      'attPunch/2026-12-19/p10': {t073000: 1, t113400: 1, t125100: 1}, 'attPunch/2026-12-10/p10': {t073000: 1}}});
    await fetch(`${dev}/cdata?SN=${SN}&options=all`); // máy chào (giao thức ADMS)
    let r = await fetch(`${dev}/getrequest?SN=${SN}`).then(x => x.text());
    t.ok(!/^C:301/.test(r), 'chưa yêu cầu thì không gửi lệnh kéo');
    await adm('set', {path: `attDevPull/${SN}`, value: {from: '2026-12-19', to: '2026-12-19', at: 1}});
    r = await fetch(`${dev}/getrequest?SN=${SN}`).then(x => x.text());
    t.ok(/^C:301:DATA QUERY ATTLOG StartTime=2026-12-19 00:00:00\tEndTime=2026-12-19 23:59:59/.test(r), 'gửi lệnh kéo lượt chấm ngày 19/12 cho máy (' + r.slice(0, 40) + ')');
    r = await fetch(`${dev}/getrequest?SN=${SN}`).then(x => x.text()); t.ok(!/^C:301/.test(r), 'lệnh kéo chỉ gửi 1 lần');
    // máy trả về: có lượt 17:03 ngày 19 (máy chưa gửi) + 1 lượt ngày cũ 10/12 đã bị xoá tay → KHÔNG được thêm lại
    const body = ['10\t2026-12-19 07:30:00\t0\t1', '10\t2026-12-19 17:03:12\t0\t1', '10\t2026-12-10 17:00:00\t0\t1'].join('\n');
    r = await fetch(`${dev}/cdata?SN=${SN}&table=ATTLOG&Stamp=9999`, {method: 'POST', body}).then(x => x.text());
    const p19 = await get('attPunch/2026-12-19/p10'), p10 = await get('attPunch/2026-12-10/p10');
    t.ok(p19 && p19.t170312 === 1 && Object.keys(p19).length === 4, 'thêm lượt 17:03 còn thiếu ngày 19/12, không trùng lượt đã có');
    t.ok(p10 && !p10.t170000, 'không kéo lại ngày ngoài khoảng yêu cầu (10/12)');
    const lg = await get('attLog/u10/2026-12/19'), pl = await get(`attDevPull/${SN}`);
    t.ok(lg && lg.d === '17:03', 'bảng công cập nhật giờ ra chiều 17:03');
    t.ok(pl && pl.sentAt && pl.seen === 2 && pl.added === 1, 'ghi kết quả kéo: máy gửi 2 lượt trong ngày, thêm mới 1');
  } finally { srv.kill('SIGKILL'); fs.rmSync(dir, {recursive: true, force: true}); }
};
