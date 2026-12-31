// 22/12 08:3x: khởi động lại máy chủ (quá tải buổi sáng, phản hồi 10–20 giây)
// MÁY CHỦ DỮ LIỆU bao-cao-doanh-so — thay Firebase Realtime Database (chi phí cố định trên VPS)
// HTTP: /health · /crm/* (cổng CRM Zalo, khoá X-CRM-Key) · /api/login · /upload · /files/* · /admin/* (khoá ADMIN_KEY)   WebSocket: /ws (đọc/ghi/lắng nghe thời gian thực)
'use strict';
// chạy lại chính mình với bộ nhớ heap lớn hơn (dữ liệu nằm trong RAM)
if (require.main === module && !process.env.BAOCAO_CHILD) {
  const cp = require('child_process');
  const child = cp.spawn(process.execPath, ['--max-old-space-size=' + (process.env.HEAP_MB || 3072), __filename], {env: Object.assign({}, process.env, {BAOCAO_CHILD: '1'}), stdio: 'inherit'});
  ['SIGTERM', 'SIGINT'].forEach(sig => process.on(sig, () => child.kill(sig)));
  child.on('exit', code => process.exit(code == null ? 1 : code));
  return;
}
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const {WebSocketServer} = require('ws');
const C = require('./core');
const Store = require('./store');
const lagwatch = require('./lagwatch'); lagwatch.wrapTimers(); /* 🔍 25/12: ghi nguyên nhân máy chủ đứng > 2 giây (sysLagLog) */

const PORT = +process.env.PORT || 8080;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const ADMIN_KEY = process.env.ADMIN_KEY || 'dev-admin-key';
const PUBLIC_HOST = process.env.PUBLIC_HOST || ('localhost:' + PORT);
const FILES_DIR = path.join(DATA_DIR, 'files');
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://bao-cao-doanh-so.vercel.app').split(',');
fs.mkdirSync(FILES_DIR, {recursive: true});

// tự cập nhật script cập nhật trên VPS: chỉ khởi động lại máy chủ khi vps/ hoặc api/ thay đổi
// (sửa index.html không làm máy chủ khởi động lại → các bạn đang dùng không bị gián đoạn)
try {
  const UPD = '/usr/local/bin/baocao-update';
  const want = `#!/bin/bash
cd /opt/app || exit 0
git fetch -q origin main || exit 0
OLD=$(git rev-parse HEAD); NEW=$(git rev-parse origin/main)
if [ "$OLD" != "$NEW" ] || [ ! -d /opt/app/vps/node_modules ]; then
  git reset -q --hard origin/main
  if [ ! -d /opt/app/vps/node_modules ] || ! git diff --quiet "$OLD" "$NEW" -- vps/package.json; then (cd /opt/app/vps && npm install --omit=dev --no-audit --no-fund -q); fi
  if [ ! -d /opt/app/vps/node_modules ] || ! git diff --quiet "$OLD" "$NEW" -- vps/ api/; then systemctl restart baocao-data; fi
fi
`;
  if (fs.existsSync(UPD) && fs.readFileSync(UPD, 'utf8') !== want) { fs.writeFileSync(UPD + '.tmp', want, {mode: 0o755}); fs.renameSync(UPD + '.tmp', UPD); console.log('[server] đã cập nhật script tự cập nhật'); }
} catch (e) { console.error('update-script', e.message); }

const STARTED_AT = Date.now();
const store = new Store(path.join(DATA_DIR, 'db'));
store.audit = require('./spinaudit'); // 📒 15/12: nhật ký mọi lần cộng/trừ lượt quay (spinLog/{ngày})
const apihost = require('./apihost');
const fbsync = require('./fbsync');
const relayenv = require('./relayenv'); // 🔀 18/12: cấu hình Abit lấy từ Vercel → Abit chạy thẳng trên VPS
relayenv.init(DATA_DIR, uid => fbsync.idToken(uid));
const crm = require('./crm');
crm.init(store, DATA_DIR);
const iclock = require('./iclock'); // ⏰ máy chấm công SenseFace 2A gửi thẳng từng lần chấm (giao thức PUSH)
iclock.init(store);
const viewscrape = require('./viewscrape'); // 👁 21/12: tự lấy lượt xem link bài đăng MKT (TikTok / Facebook)
require('./fbgraph').init(DATA_DIR, store); require('./channelscan').init(store); require('./costsnap').init(store); require('./staffbday').init(store); /* 🎂 25/12: quà sinh nhật */ /* 💰 23/12: chốt giá vốn từng hoá đơn */ require('./photomig').init(store, FILES_DIR, rel => `https://${PUBLIC_HOST}/files/${rel}?t=${fileTok(rel)}`); /* 🖼️ 22/12: chuyển ảnh base64 cũ ra file (bật: system/photoMigOn) */ // 📥 22/12: gợi ý bài mới trên kênh phụ trách của MKT // 🔗 21/12: mã Trang Facebook (file riêng, không nằm trong dữ liệu app)
viewscrape.init(store);
const automgr = require('./automgr'); // 🤖 máy quản lý ảo: xoay team 7:35, phạt báo cáo, chia data từ 8:00 (autoMgr/mode: off|shadow|on)
automgr.init(store);
const attauto = require('./attauto'); // ⏰ 13/12: tự tính chuyên cần mỗi 10 phút (attAuto/mode: off|shadow|on)
attauto.init(store);
const shortremind = require('./shortremind'); // ⏰ 15/12: nhắc Sale trả lời đơn kho báo thiếu (shortRemindCfg)
shortremind.init(store);
const START = Date.now();

// ---------- vé đăng nhập (HMAC) ----------
const TOKEN_KEY = crypto.createHash('sha256').update('token:' + ADMIN_KEY).digest();
const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
function signToken(uid, role, days = 30) { const body = b64u(JSON.stringify({uid, r: role, exp: Date.now() + days * 86400000})); return body + '.' + b64u(crypto.createHmac('sha256', TOKEN_KEY).update(body).digest()); }
const PRIVATE_COST = new Set(['productCosts', 'invoiceCosts', 'productCostLog', 'costViewers', 'staffAllow', 'payroll']); /* 26/12: + bảng lương */ /* 25/12: + phụ cấp nhân viên */
// 23/12: CHỈ người có tên trong costViewers (anh Thiện, thảo lớn, chính) — không phải mọi Quản lý chung; danh sách này cũng chỉ chính họ sửa được
const canCost = sess => !!(sess && sess.uid && store.get('costViewers/' + sess.uid) === true);
function verifyToken(t) {
  if (typeof t !== 'string') return null; const [body, sig] = t.split('.'); if (!body || !sig) return null;
  const want = b64u(crypto.createHmac('sha256', TOKEN_KEY).update(body).digest());
  if (want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  try { const j = JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString()); return j.exp > Date.now() ? j : null; } catch (e) { return null; }
}

require('./admin-shim')._init(store, verifyToken, (uid, r) => signToken(uid, r));

// ---------- thư viện cho app (chế độ VPS): /client.js = lõi + thư viện + lớp thay Firebase ----------
let clientJs = null;
function clientBundle() { if (!clientJs) clientJs = ['core.js', 'fbclient.js', 'web-shim.js'].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n;\n'); return `window.VPS_HOST=${JSON.stringify(PUBLIC_HOST)};\n` + clientJs; }

// ---------- chép dữ liệu từ Firebase (1 lần, khi chuyển) ----------
const importState = {running: false, done: [], failed: [], current: null, bytes: 0, startedAt: 0, finishedAt: 0};
async function importFirebase(dbUrl, idToken, only, skip, resume) {
  importState.running = true; importState.done = []; importState.failed = []; importState.bytes = 0; importState.startedAt = Date.now(); importState.finishedAt = 0;
  try {
    const base = dbUrl.replace(/\/+$/, '');
    let nodes = only && only.length ? only : Object.keys(await (await fetch(`${base}/.json?shallow=true&auth=${encodeURIComponent(idToken)}`)).json() || {});
    nodes = nodes.filter(n => !(skip || []).includes(n) && !(resume && store.get('/' + n) !== null));
    for (const n of nodes) {
      importState.current = n;
      try {
        const sh = await (await fetch(`${base}/${encodeURIComponent(n)}.json?shallow=true&auth=${encodeURIComponent(idToken)}`)).json();
        const keys = sh && typeof sh === 'object' ? Object.keys(sh).sort() : null;
        if (!keys || keys.length <= 300) { const r = await fetch(`${base}/${encodeURIComponent(n)}.json?auth=${encodeURIComponent(idToken)}`); const txt = await r.text(); if (!r.ok) throw new Error(r.status + ' ' + txt.slice(0, 120)); importState.bytes += txt.length; store.set('/' + n, JSON.parse(txt), 'fb'); }
        else { // nhánh lớn: chép từng đợt 400 con để không tràn bộ nhớ
          store.set('/' + n, null, 'fb');
          for (let i = 0; i < keys.length; i += 400) {
            const part = keys.slice(i, i + 400);
            const q = `orderBy=${encodeURIComponent('"$key"')}&startAt=${encodeURIComponent(JSON.stringify(part[0]))}&endAt=${encodeURIComponent(JSON.stringify(part[part.length - 1]))}`;
            const r = await fetch(`${base}/${encodeURIComponent(n)}.json?${q}&auth=${encodeURIComponent(idToken)}`); const txt = await r.text(); if (!r.ok) throw new Error(r.status + ' ' + txt.slice(0, 120));
            importState.bytes += txt.length; store.update('/' + n, JSON.parse(txt) || {}, 'fb'); importState.progress = n + ' ' + Math.min(i + 400, keys.length) + '/' + keys.length;
          }
        }
        importState.done.push(n);
      }
      catch (e) { importState.failed.push(n + ': ' + (e && e.message || e)); }
    }
    store.snapshot();
  } catch (e) { importState.failed.push('root: ' + (e && e.message || e)); }
  importState.current = null; importState.running = false; importState.finishedAt = Date.now();
}

// ---------- tiện ích HTTP ----------
function cors(req, res) {
  const o = req.headers.origin;
  if (o && (ALLOWED_ORIGINS.includes(o) || /^https:\/\/bao-cao-doanh-so[\w-]*\.vercel\.app$/.test(o) || /^http:\/\/localhost(:\d+)?$/.test(o))) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); }
  if (o && String(req.url || '').startsWith('/api/mkt-intake')) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); } /* 📥 31/12: tiện ích TikTok gọi từ trang tiktok.com (xác thực bằng mã kết nối) */
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Admin-Key, X-Intake-Key');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
}
function send(res, code, obj) { res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); }
function readBody(req, limit = 60 * 1024 * 1024) {
  return new Promise((ok, bad) => { const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { bad(new Error('Dữ liệu quá lớn')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => ok(Buffer.concat(chunks))); req.on('error', bad); });
}
async function readJson(req, limit) { const b = await readBody(req, limit); if (!b.length) return {}; if (req.headers['content-encoding'] === 'gzip') return JSON.parse(require('zlib').gunzipSync(b).toString('utf8')); return JSON.parse(b.toString('utf8')); }
const isAdmin = req => { const k = req.headers['x-admin-key'] || ''; return k.length === ADMIN_KEY.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(ADMIN_KEY)); };
const authOf = req => verifyToken(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));

// ---------- đăng nhập (giống api/login.js) ----------
const MAX_FAIL = 5, LOCK_MS = 10 * 60 * 1000;
const normName = s => String(s || '').trim().normalize('NFC').toLowerCase();
async function handleLogin(req, res) {
  let body = {}; try { body = await readJson(req, 64 * 1024); } catch (e) {}
  const name = String(body.name || '').slice(0, 80), pin = String(body.pin || '');
  if (!/^\d{4}$/.test(pin) || (!name && !body.uid)) return send(res, 400, {error: 'Nhập tên và mã PIN gồm đúng 4 số.'});
  const users = store.get('/users') || {};
  const list = Object.keys(users).map(k => Object.assign({id: k}, users[k] || {}));
  const u = body.uid ? list.find(x => x.id === String(body.uid)) : list.find(x => normName(x.name) === normName(name));
  if (!u) return send(res, 404, {error: 'Chưa có tài khoản với tên này. Liên hệ Quản lý để được tạo tài khoản trước khi đăng nhập.'});
  const f = store.get('/loginFails/' + u.id) || {}; const now = Date.now();
  if ((f.n || 0) >= MAX_FAIL && now - (f.at || 0) < LOCK_MS) return send(res, 429, {error: `Nhập sai PIN quá nhiều lần. Thử lại sau ${Math.ceil((LOCK_MS - (now - f.at)) / 60000)} phút.`});
  const secret = store.get('/userPins/' + u.id); const realPin = String(secret != null ? secret : (u.pin || ''));
  if (!realPin || realPin !== pin) {
    const n = ((f.n || 0) >= MAX_FAIL ? 0 : (f.n || 0)) + 1; store.set('/loginFails/' + u.id, {n, at: now});
    return send(res, 401, {error: n >= MAX_FAIL ? 'Sai mã PIN. Tên này bị khoá 10 phút.' : `Sai mã PIN cho tên này. (còn ${MAX_FAIL - n} lần thử)`});
  }
  if (u.loginBlocked) return send(res, 403, {error: 'Tài khoản này đã ngừng hoạt động. Liên hệ Quản lý nếu cần mở lại.'});
  if (f.n) store.set('/loginFails/' + u.id, null);
  if (body.verify) return send(res, 200, {ok: true, userId: u.id});
  return send(res, 200, {ok: true, token: signToken(u.id, String(u.role || 'staff')), userId: u.id});
}

// ---------- ảnh (thay Firebase Storage) ----------
// 🔒 link ảnh có mã bí mật (giống Firebase Storage): /files/<đường dẫn>?t=<mã> — không có mã đúng thì không xem được
const fileTok = rel => b64u(crypto.createHmac('sha256', TOKEN_KEY).update('file:' + rel).digest()).slice(0, 22);
const FILE_TOKEN_SINCE = Date.parse('2026-12-03T12:30:00Z'); // ảnh tải lên TRƯỚC mốc này (link cũ chưa có mã) vẫn xem được
const safeRel = p => C.splitPath(p).filter(s => s !== '..' && s !== '.').map(s => s.replace(/[^\w.\-]/g, '_')).join('/');
async function handleUpload(req, res) {
  const a = authOf(req); if (!a && !isAdmin(req)) return send(res, 401, {error: 'Chưa đăng nhập'});
  let body; try { body = await readJson(req, 25 * 1024 * 1024); } catch (e) { return send(res, 400, {error: 'Ảnh không hợp lệ'}); }
  const rel = safeRel(body.path || ''); const m = /^data:([\w/+.-]+);base64,(.+)$/s.exec(String(body.dataUrl || ''));
  if (!rel || !m) return send(res, 400, {error: 'Thiếu đường dẫn hoặc ảnh'});
  if (!idPathOk(rel, a) && !isAdmin(req)) return send(res, 403, {error: 'Không được tải ảnh vào hồ sơ người khác'}); /* 🪪 25/12: ảnh CCCD chỉ tải vào thư mục của chính mình */
  const file = path.join(FILES_DIR, rel); fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, Buffer.from(m[2], 'base64'));
  return send(res, 200, {ok: true, url: `https://${PUBLIC_HOST}/files/${rel}?t=${fileTok(rel)}`, sp: rel});
}
/* 🪪 25/12: ảnh CCCD nằm ở staffId/<uid>/… — chỉ chính bạn đó (hoặc người trong costViewers) được tải lên / xoá */
const idPathOk = (rel, a) => { const s = C.splitPath(rel); return s[0] !== 'staffId' || (!!a && (s[1] === a.uid || store.get('costViewers/' + a.uid) === true)); };
function handleDeleteFile(req, res, rel) { const a = authOf(req); if (!a && !isAdmin(req)) return send(res, 401, {error: 'Chưa đăng nhập'}); if (!idPathOk(safeRel(rel), a) && !isAdmin(req)) return send(res, 403, {error: 'Không được xoá'}); try { fs.unlinkSync(path.join(FILES_DIR, safeRel(rel))); } catch (e) {} return send(res, 200, {ok: true}); }
const MIME = {jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav', pdf: 'application/pdf'};
function serveFile(req, res, rel, url) {
  const sr = safeRel(rel), file = path.join(FILES_DIR, sr); if (!file.startsWith(FILES_DIR)) return send(res, 403, {});
  fs.stat(file, (e, st) => { if (e || !st.isFile()) return send(res, 404, {error: 'Không có ảnh'});
    const t = url.searchParams.get('t') || '', want = fileTok(sr);
    const okTok = t.length === want.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(want));
    if (!okTok && !isAdmin(req) && st.mtimeMs >= FILE_TOKEN_SINCE) return send(res, 404, {error: 'Không có ảnh'});
    res.setHeader('Content-Type', MIME[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream'); res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); res.setHeader('Content-Length', st.size);
    fs.createReadStream(file).pipe(res); });
}

// ---------- quản trị ----------
async function handleAdmin(req, res, sub, url) {
  // nạp khoá Firebase từ trang Vercel (gửi kiểu no-cors nên khoá quản trị nằm trong thân)
  if (sub === 'fbsync-key' && req.method === 'POST') { const b = await readJson(req, 64 * 1024); const k = String(b.key || ''); if (k.length !== ADMIN_KEY.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(ADMIN_KEY))) return send(res, 401, {error: 'Sai khoá quản trị'}); return send(res, 200, await fbsync.configure({sa: b.sa, dbUrl: b.dbUrl, enabled: b.enabled})); }
  if (!isAdmin(req)) return send(res, 401, {error: 'Sai khoá quản trị'});
  if (sub === 'status') { const mu = process.memoryUsage(); return send(res, 200, {ok: true, lastSnap: store.lastSnap || null, seq: store.seq, uptimeS: Math.round((Date.now() - START) / 1000), rssMB: Math.round(mu.rss / 1048576), heapMB: Math.round(mu.heapUsed / 1048576), listeners: store.listeners.size, clients: wss.clients.size, walMB: Math.round(store.walBytes / 1048576), sync: fbsync.status()}); }
  if (sub === 'get') { const p = url.searchParams.get('path') || '/'; const shallow = url.searchParams.get('shallow'); const v = store.get(p); return send(res, 200, shallow && v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).map(k => [k, true])) : v); }
  if (sub === 'set' && req.method === 'POST') { const b = await readJson(req, 512 * 1024 * 1024); store.set(b.path || '/', b.value, 'admin'); return send(res, 200, {ok: true, seq: store.seq}); }
  if (sub === 'update' && req.method === 'POST') { const b = await readJson(req, 512 * 1024 * 1024); store.update(b.path || '/', b.value || {}, 'admin'); return send(res, 200, {ok: true, seq: store.seq}); }
  if (sub === 'snapshot' && req.method === 'POST') { await store.snapshotAsync(); return send(res, 200, {ok: true, lastSnap: store.lastSnap}); }
  if (sub === 'backup' && req.method === 'POST') { return send(res, 200, {ok: true, file: await store.backupAsync(path.join(DATA_DIR, 'backup'))}); }
  if (sub === 'import-firebase' && req.method === 'POST') { const b = await readJson(req); if (importState.running) return send(res, 409, {error: 'Đang chép'}); importFirebase(b.dbUrl, b.idToken, b.only, b.skip, b.resume); return send(res, 200, {ok: true, started: true}); }
  if (sub === 'import-status') return send(res, 200, importState);
  if (sub === 'fbsync' && req.method === 'POST') { const b = await readJson(req); return send(res, 200, await fbsync.configure(b)); }
  if (sub === 'fbsync-status') return send(res, 200, fbsync.status());
  if (sub === 'relay-status') return send(res, 200, {env: relayenv.status(), fbsync: fbsync.status()});
  if (sub === 'crm-key') return send(res, 200, {key: req.method === 'POST' ? crm.rotate() : crm.key()}); // POST = đổi khoá mới (khoá cũ hết hiệu lực ngay)
  if (sub === 'crm-status') return send(res, 200, crm.status());
  if (sub === 'iclock-status') return send(res, 200, iclock.status());
  if (sub === 'automgr-status') return send(res, 200, automgr.status());
  if (sub === 'attauto-status') return send(res, 200, attauto.status());
  if (sub === 'shortremind-status') return send(res, 200, shortremind.status());
  if (sub === 'token' && req.method === 'POST') { const b = await readJson(req); return send(res, 200, {token: signToken(b.uid, b.role || 'general_manager', b.days || 30)}); }
  return send(res, 404, {error: 'Không có lệnh này'});
}

// ---------- HTTP ----------
const server = http.createServer(async (req, res) => {
  cors(req, res); if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  const url = new URL(req.url, 'http://x'); const p = url.pathname;
  try {
    if (p === '/health') return send(res, 200, {ok: true, seq: store.seq, now: Date.now()});
    if (p === '/api/login' && req.method === 'POST') return await handleLogin(req, res);
    if (p.startsWith('/api/') && fbsync.proxyNames.has(p.slice(5).replace(/\/+$/, '')) && fbsync.canProxy() && !relayenv.ready()) { const a = authOf(req); const body = req.method === 'GET' ? null : await readBody(req, 10 * 1024 * 1024); return await fbsync.proxyApi(p.slice(5).replace(/\/+$/, ''), req, res, body, a && a.uid); }
    if (p.startsWith('/api/')) { const body = req.method === 'GET' ? null : await readBody(req, 10 * 1024 * 1024); return await apihost.run(p.slice(5).replace(/\/+$/, ''), req, res, body); }
    if (p === '/client.js') { res.setHeader('Content-Type', 'application/javascript; charset=utf-8'); res.setHeader('Cache-Control', 'no-cache'); return res.end(clientBundle()); }
    if (p === '/upload' && req.method === 'POST') return await handleUpload(req, res);
    if (p.startsWith('/files/')) return req.method === 'DELETE' ? handleDeleteFile(req, res, p.slice(7)) : serveFile(req, res, decodeURIComponent(p.slice(7)), url);
    if (p.startsWith('/admin/')) return await handleAdmin(req, res, p.slice(7), url);
    if (p.startsWith('/crm/')) return crm.handle(req, res, p.slice(5), url, send);
    if (p.startsWith('/iclock/')) return await iclock.handle(req, res, p.slice(8).replace(/\/+$/, '').replace(/\.aspx$/i, ''), url);
    return send(res, 404, {error: 'Không tìm thấy'});
  } catch (e) { console.error(p, e); return send(res, 500, {error: 'Máy chủ lỗi: ' + (e && e.message || e)}); }
});

// ---------- WebSocket: giao thức đọc/ghi/lắng nghe ----------
// app → máy chủ: {t:'auth',token} {t:'l',q,p,o} {t:'u',q} {t:'g',id,p,o} {t:'w',id,w:[[p,v]]} {t:'x',id,p,h,v} {t:'ping'}
// máy chủ → app: {t:'hello',now} {t:'auth',ok,uid} {t:'d',q,v} {t:'c',q,c:[[k,v]]} {t:'r',id,ok,v,err}
// 🩺 22/12: đo tải máy chủ (xem trên app: sysPerf) — độ trễ vòng xử lý, bộ nhớ, số máy kết nối, đường dữ liệu tốn CPU / băng thông nhất
const PERF = {bytes: 0, msgs: 0, inMsgs: 0, inBy: {}, byPath: new Map(), lagMax: 0, lagSum: 0, lagN: 0};
{ let last = Date.now(); setInterval(() => { const now = Date.now(), lag = Math.max(0, now - last - 1000); last = now; PERF.lagMax = Math.max(PERF.lagMax, lag); PERF.lagSum += lag; PERF.lagN++; }, 1000).unref(); }
setInterval(() => { try { const mu = process.memoryUsage(), P = store.perf || new Map(); let lis = 0; for (const c of wss.clients) lis += 0;
  const topCpu = [...P.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 8).map(([k, x]) => ({p: k, ms: Math.round(x.ms), n: x.n}));
  const topNet = [...PERF.byPath.entries()].sort((a, b) => b[1].b - a[1].b).slice(0, 8).map(([k, x]) => ({p: k, kb: Math.round(x.b / 1024), n: x.n}));
  store.update('/', {sysPerf: {at: Date.now(), win: 60, clients: wss.clients.size, listeners: store.listeners.size, lagAvg: PERF.lagN ? Math.round(PERF.lagSum / PERF.lagN) : 0, lagMax: PERF.lagMax, rssMB: Math.round(mu.rss / 1048576), heapMB: Math.round(mu.heapUsed / 1048576), outKB: Math.round(PERF.bytes / 1024), outMsgs: PERF.msgs, inMsgs: PERF.inMsgs, inBy: PERF.inBy, topCpu, topNet}}, 'sys');
  { /* 📈 22/12: lịch sử 24h (5 phút/điểm) + cảnh báo sớm cho Quản lý chung: chậm (độ trễ TB > 500ms) hoặc bộ nhớ cao (> 2200MB / giới hạn 3072) */
    const nowT = Date.now(), lagAvg = PERF.lagN ? Math.round(PERF.lagSum / PERF.lagN) : 0, heapMB = Math.round(mu.heapUsed / 1048576);
    PERF.hist = PERF.hist || []; PERF.acc = PERF.acc || {n: 0, lag: 0, lagMax: 0, heap: 0, cl: 0};
    const A = PERF.acc; A.n++; A.lag += lagAvg; A.lagMax = Math.max(A.lagMax, PERF.lagMax); A.heap = Math.max(A.heap, heapMB); A.cl = Math.max(A.cl, wss.clients.size);
    if (A.n >= 5) { PERF.hist.push({t: nowT, lag: Math.round(A.lag / A.n), lagMax: A.lagMax, heap: A.heap, cl: A.cl}); PERF.hist = PERF.hist.slice(-288); PERF.acc = {n: 0, lag: 0, lagMax: 0, heap: 0, cl: 0}; store.update('/', {sysPerfHist: PERF.hist}, 'sys'); }
    const why = []; if (lagAvg > 500) why.push('Máy chủ phản hồi chậm (trễ TB ' + lagAvg + 'ms)'); if (heapMB > 2200) why.push('Bộ nhớ máy chủ cao (' + heapMB + 'MB / 3072MB)');
    const cur = store.get('sysAlert'); if (why.length) { if (!cur || !cur.on || cur.why !== why.join(' · ')) store.update('/', {sysAlert: {on: true, why: why.join(' · '), at: nowT, since: (cur && cur.on && cur.since) || nowT}}, 'sys'); }
    else if (cur && cur.on) store.update('/', {sysAlert: {on: false, at: nowT, lastWhy: cur.why, lastSince: cur.since}}, 'sys');
  }
  if (!PERF.nodesAt || Date.now() - PERF.nodesAt > 30 * 60000) { PERF.nodesAt = Date.now(); /* 📦 22/12: mỗi 30 phút: nhánh dữ liệu nào lớn nhất (số mục + ước lượng dung lượng qua mẫu 40 mục) — để biết cắt bớt chỗ nào */
    try { const R = store.root || {}, out = {}; for (const k of Object.keys(R)) { const v = R[k]; if (!v || typeof v !== 'object') continue; const ks = Object.keys(v), n = ks.length; if (!n) continue; let smp = 0; const m = Math.min(40, n);
      for (let i = 0; i < m; i++) { const c = v[ks[Math.floor(i * n / m)]]; try { smp += (JSON.stringify(c) || '').length; } catch (e) {} } out[k] = {n, mb: Math.round(smp / m * n / 1048576 * 10) / 10}; }
      const top = Object.entries(out).sort((a, b) => b[1].mb - a[1].mb).slice(0, 25); store.update('/', {sysNodes: {at: Date.now(), top: top.map(([k, x]) => ({k, n: x.n, mb: x.mb}))}}, 'sys'); } catch (e) { console.error('sysNodes', e.message); } }
  PERF.bytes = 0; PERF.msgs = 0; PERF.inMsgs = 0; PERF.inBy = {}; PERF.byPath = new Map(); PERF.lagMax = 0; PERF.lagSum = 0; PERF.lagN = 0; store.perf = new Map(); } catch (e) { console.error('sysPerf', e.message); } }, 60000).unref();
// 🩺 22/12: nén mức 1 (nhanh, ít tốn CPU — dữ liệu gửi ~100MB/phút lúc đầu giờ, nén mức mặc định làm nghẽn máy chủ)
const wss = new WebSocketServer({server, path: '/ws', perMessageDeflate: {threshold: 1024, zlibDeflateOptions: {level: 1, memLevel: 8}, concurrencyLimit: 4}, maxPayload: 64 * 1024 * 1024});
lagwatch.init(store, wss);
wss.on('connection', (ws, req) => {
  const sess = {uid: null, role: null, L: new Map()}; ws.isAlive = true; ws.miss = 0; lagwatch.conn();
  const out = m => { if (ws.readyState === 1) { const j = JSON.stringify(m); PERF.bytes += j.length; PERF.msgs++; if (m.t === 'd' || m.t === 'c') { const k = (sess.L.get(m.q) || {}).path || '?'; const x = PERF.byPath.get(k) || {b: 0, n: 0}; x.b += j.length; x.n++; PERF.byPath.set(k, x); } ws.send(j); } };
  out({t: 'hello', now: Date.now()});
  ws.on('pong', () => { ws.isAlive = true; ws.miss = 0; }); ws.on('message', () => { ws.isAlive = true; ws.miss = 0; }); // có tin nhắn từ app cũng tính là còn sống
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; } PERF.inMsgs++; PERF.inBy[m.t] = (PERF.inBy[m.t] || 0) + 1;
    lagwatch.msg(m.t, m.p); const lwT0 = Date.now();
    try {
      if (m.t === 'ping') return out({t: 'pong', now: Date.now()});
      if (m.t === 'auth') { const a = verifyToken(m.token); if (a) { sess.uid = a.uid; sess.role = a.r; } sess.build = typeof m.b === 'string' ? m.b.slice(0, 20) : ''; return out({t: 'auth', ok: !!a, uid: a ? a.uid : null, id: m.id}); }
      if (!sess.uid) return out({t: 'r', id: m.id, ok: false, err: 'permission_denied'}); // như Rules: auth != null
      { /* 🔒 23/12: GIÁ VỐN / LỢI NHUẬN — chỉ Quản lý chung (hoặc tài khoản được bật canViewCost) mới đọc/ghi; người khác không đọc được cả gốc dữ liệu */
        const top = C.splitPath(m.p || '')[0] || '';
        if ((m.t === 'g' || m.t === 'l' || m.t === 'w' || m.t === 'x') && (PRIVATE_COST.has(top) || (!top && (m.t === 'g' || m.t === 'l')) || (m.t === 'w' && (m.w || []).some(x => Array.isArray(x) && PRIVATE_COST.has(C.splitPath(x[0] || '')[0] || '')))) && !canCost(sess)) return out({t: 'r', id: m.id, ok: false, err: 'permission_denied'});
        /* 🪪 25/12: THÔNG TIN NHÂN VIÊN staffInfo/{uid} (CCCD, STK, địa chỉ…) — chỉ CHÍNH bạn đó đọc/ghi phần của mình; người trong costViewers xem được tất cả */
        const siBad = p => { const a = C.splitPath(p || ''); return a[0] === 'staffInfo' && a[1] !== sess.uid; };
        if ((m.t === 'g' || m.t === 'l' || m.t === 'x') && siBad(m.p) && !canCost(sess)) return out({t: 'r', id: m.id, ok: false, err: 'permission_denied'});
        if (m.t === 'w' && (m.w || []).some(x => Array.isArray(x) && siBad(x[0])) && !canCost(sess)) return out({t: 'r', id: m.id, ok: false, err: 'permission_denied'}); }
      // 🏷️ 15/12: CHẶN APP BẢN CŨ GHI DỮ LIỆU — bản < system/minBuild (hoặc không gửi số bản = app quá cũ) → từ chối ghi, báo app tự tải lại · đọc vẫn cho
      if ((m.t === 'w' || m.t === 'x') && C.buildLt(sess.build, store.get('system/minBuild'))) { if (!sess.oldWarned || Date.now() - sess.oldWarned > 60000) { sess.oldWarned = Date.now(); console.log('[ws] chặn bản cũ ghi', sess.uid, sess.build || '(không rõ)'); try { store.set(`system/oldBuildHits/${sess.uid}`, {b: sess.build || '', at: Date.now(), p: m.t === 'x' ? m.p : ((m.w || [])[0] || [])[0] || ''}, 'sys'); } catch (e) {} } out({t: 'old', min: store.get('system/minBuild')}); return out({t: 'r', id: m.id, ok: false, err: 'old_build'}); }
      if (m.t === 'l') { if (sess.L.has(m.q)) store.removeListener(sess.L.get(m.q)); const L = {path: m.p, q: m.o || null, qid: m.q, send: out}; sess.L.set(m.q, L); store.addListener(L); return; }
      if (m.t === 'u') { const L = sess.L.get(m.q); if (L) { store.removeListener(L); sess.L.delete(m.q); } return; }
      if (m.t === 'g' && m.o && m.o.by === 'child' && m.o.child && m.o.hs && m.o.he && m.o.sk == null && m.o.ek == null && !m.o.lf && !m.o.ll && C.cmpVal(m.o.sv, m.o.ev) === 0 && m.o.sv !== null && typeof m.o.sv !== 'object') return out({t: 'r', id: m.id, ok: true, v: store.eqQuery(m.p, m.o)}); // ⚡ tra theo chỉ mục
      if (m.t === 'g') { const v = store.get(m.p); const r = C.hasQuery(m.o) ? C.runQuery(v, m.o) : null; return out({t: 'r', id: m.id, ok: true, v: r ? (r.length ? Object.fromEntries(r) : null) : v}); }
      if (m.t === 'w') { const w = (m.w || []).filter(x => Array.isArray(x) && typeof x[0] === 'string'); for (const [p] of w) if (C.splitPath(p).some(s => !C.validKey(s))) return out({t: 'r', id: m.id, ok: false, err: 'invalid_key'}); store.write(w, 'app:' + sess.uid); return out({t: 'r', id: m.id, ok: true}); }
      // 🔒 14/12: máy quản lý ảo đang LÀM THẬT → chặn app BẢN CŨ tự chia data (app cũ giành khoá system/distributionLock rồi mới chia; app mới dùng khoá khác)
      if (m.t === 'x' && C.splitPath(m.p).join('/') === 'system/distributionLock' && store.get('autoMgr/mode') === 'on') { console.log('[ws] chặn app cũ chia data', sess.uid); return out({t: 'r', id: m.id, ok: true, committed: false, v: Date.now()}); }
      if (m.t === 'x') { store.casAsync(m.p, m.h, m.v, 'app:' + sess.uid).then(r => out({t: 'r', id: m.id, ok: true, committed: r.ok, v: r.ok ? r.val : r.cur}), e => out({t: 'r', id: m.id, ok: false, err: String(e && e.message || e)})); return; }
    } catch (e) { console.error('ws', e); out({t: 'r', id: m.id, ok: false, err: String(e && e.message || e)}); }
    finally { const d = Date.now() - lwT0; if (d >= 50) lagwatch.op('📨 ' + m.t + ' ' + C.splitPath(m.p || '').slice(0, 2).join('/') + (m.o && C.hasQuery(m.o) ? '?' : ''), d); }
  });
  ws.on('close', () => { for (const L of sess.L.values()) store.removeListener(L); sess.L.clear(); });
});
// 🩺 22/12: trước đây lỡ 1 nhịp (30 giây) là cắt kết nối → lúc máy chủ chậm, hàng loạt máy bị cắt rồi kết nối lại + tải lại TOÀN BỘ dữ liệu → càng chậm (vòng xoáy quá tải sáng 22/12). Nay: lỡ 4 nhịp liên tiếp (~2 phút) mới cắt
setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.miss = (ws.miss || 0) + 1; if (ws.miss >= 4) { ws.terminate(); continue; } } ws.isAlive = false; try { ws.ping(); } catch (e) {} } }, 30000);

// ảnh chụp mỗi 15 phút, sao lưu mỗi 6 giờ (giữ 14 bản)
setInterval(() => { store.snapshotAsync().catch(e => console.error('snapshot', e)); }, 15 * 60000); // không chặn (trước đây chặn ~10 giây mỗi 15 phút)
setInterval(() => { const dir = path.join(DATA_DIR, 'backup'); store.backupAsync(dir).then(() => { const fl = fs.readdirSync(dir).filter(f => f.startsWith('snap-')).sort(); fl.slice(0, Math.max(0, fl.length - 14)).forEach(f => fs.unlinkSync(path.join(dir, f))); }).catch(e => console.error('backup', e)); }, 6 * 3600000);
// 🔀 18/12: tình trạng chuyển tiếp (xem trên app: sysRelay) — chỉ ghi khi đổi
let relayLast = '';
setInterval(() => { try { const f = fbsync.status(), e = relayenv.status();
  const v = {env: {ready: e.ready, from: e.from, at: e.at, keys: e.keys, err: e.err, tries: e.tries}, fb: {mode: f.mode, enabled: f.enabled, extra: !!f.extra, attached: f.attachedNames || null, lastErr: f.lastErr || null, fromFbNodes: f.fromFbNodes || {}, toFb: f.toFb, toFbErr: f.toFbErr}, queue: f.queue || null};
  const j = JSON.stringify(v); if (j !== relayLast) { relayLast = j; store.update('/', {sysRelay: Object.assign(v, {at: Date.now()})}, 'sys'); } } catch (err) { console.error('sysRelay', err.message); } }, 60000);
// 🔎 20/12: tình trạng máy chấm công + phiên bản mã đang chạy (xem trên app: sysIclock) — chỉ ghi khi đổi
let iclLast = ''; const CODE_VER = (() => { try { const g = path.join(__dirname, '..', '.git'); let h = fs.readFileSync(path.join(g, 'HEAD'), 'utf8').trim(); if (h.startsWith('ref: ')) h = fs.readFileSync(path.join(g, h.slice(5)), 'utf8').trim(); return h.slice(0, 7); } catch (e) { return '?'; } })();
setInterval(() => { try { const s = iclock.status(); const v = {ver: CODE_VER, startedAt: STARTED_AT, lastErr: s.lastErr || null, proto: s.proto || {}, pull: s.pull || null, rejected: s.rejected, cmdRes: (s.cmdRes || []).slice(-5)};
  const j = JSON.stringify(v); if (j !== iclLast) { iclLast = j; store.update('/', {sysIclock: Object.assign(v, {at: Date.now()})}, 'sys'); } } catch (err) { console.error('sysIclock', err.message); } }, 60000);
// ⚡ 22/12: tắt NHANH — KHÔNG chụp toàn bộ lúc tắt nữa (mất ~60 giây, hay bị hệ thống buộc tắt giữa chừng → máy chủ "chết" lâu mỗi lần cập nhật).
//   Mỗi thao tác đã ghi ngay xuống sổ WAL (writeSync) → chỉ cần đẩy sổ xuống đĩa (fsync) rồi tắt; lúc bật lên nạp ảnh chụp + sổ WAL là đủ (đã kiểm chứng 13:35 22/12: 569/569 thao tác).
const shutdown = sig => { console.log('[server] nhận', sig, '→ lưu sổ WAL rồi tắt nhanh'); const t0 = Date.now();
  try { fs.fsyncSync(store.wal); fs.writeFileSync(path.join(DATA_DIR, 'db', 'shutdown.json'), JSON.stringify({pid: process.pid, seq: store.seq, startAt: t0, stage: 'wal', ms: Date.now() - t0})); process.exit(0); }
  catch (e) { console.error('[server] lưu WAL lúc tắt lỗi → chụp đầy đủ', e && e.message); }
  try { store.snapshot(); } catch (e) { console.error('[server] chụp lúc tắt lỗi', e && e.message); try { fs.writeFileSync(path.join(DATA_DIR, 'db', 'shutdown.json'), JSON.stringify({pid: process.pid, stage: 'error', err: String(e && e.message || e).slice(0, 300), at: Date.now()})); } catch (_) {} } process.exit(0); };
process.on('SIGTERM', () => shutdown('SIGTERM')); process.on('SIGINT', () => shutdown('SIGINT'));
// 🩺 22/12: chẩn đoán khởi động (sysBoot): ảnh chụp / WAL nạp được bao nhiêu thao tác, lần tắt trước có chụp xong không — để tìm nguyên nhân mất 4 hoá đơn sáng 22/12
setTimeout(() => { try { const prev = store.get('sysBoot/hist') || []; const hist = (Array.isArray(prev) ? prev : Object.values(prev)).slice(-9).concat([Object.assign({}, store.boot, {ver: CODE_VER})]); store.update('/', {sysBoot: {last: Object.assign({}, store.boot, {ver: CODE_VER}), hist}}, 'sys'); } catch (e) { console.error('sysBoot', e.message); } }, 5000);

// ⏰ Cổng riêng cho MÁY CHẤM CÔNG (HTTP thường, mở ra ngoài): máy chỉ gõ được IP + cổng → 14.225.27.58:8081 · CHỈ nhận đường /iclock/ (máy lạ bị chặn theo số SN)
const ICLOCK_PORT = +process.env.ICLOCK_PORT || 8081;
try {
  const hits = [], conns = [];
  const logHit = o => { hits.push(o); if (hits.length > 30) hits.shift(); try { store.update('/', {'sysIclockPort/hits': hits.slice()}, 'sys'); } catch (_) {} };
  const logConn = o => { conns.push(o); if (conns.length > 30) conns.shift(); try { store.update('/', {'sysIclockPort/conns': conns.slice()}, 'sys'); } catch (_) {} };
  const H = (req, res) => { const url = new URL(req.url, 'http://x'); const p = url.pathname;
    // 🔎 ghi 30 lần gọi gần nhất (mọi đường dẫn) → xem máy chấm công có gọi tới không, gọi đường nào
    logHit({t: Date.now(), m: req.method, u: String(req.url).slice(0, 160), ip: String(req.socket.remoteAddress || ''), tls: !!req.socket.encrypted, ua: String(req.headers['user-agent'] || '').slice(0, 60)});
    if (!/^\/iclock\//i.test(p)) { res.statusCode = 404; return res.end('Not found'); }
    iclock.handle(req, res, p.slice(8).replace(/\/+$/, '').replace(/\.aspx$/i, ''), url).catch(e => { console.error('[iclock-port]', e); try { res.end('OK'); } catch (_) {} });
  };
  const cErr = kind => (err, sock) => { logConn({t: Date.now(), ip: String((sock && sock.remoteAddress) || ''), kind, err: String(err && err.message || err).slice(0, 120)}); try { sock.destroy(); } catch (_) {} };
  const httpSrv = http.createServer(H).on('clientError', cErr('http'));
  // 🔐 nhiều firmware ZKTeco gửi HTTPS kể cả khi chỉ nhập IP + cổng → cùng cổng 8081 nhận CẢ http lẫn https (chứng chỉ tự ký, máy chấm công không kiểm tra)
  let httpsSrv = null;
  try {
    const kf = path.join(DATA_DIR, 'iclock-key.pem'), cf = path.join(DATA_DIR, 'iclock-cert.pem');
    if (!fs.existsSync(kf) || !fs.existsSync(cf)) require('child_process').execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', kf, '-out', cf, '-days', '3650', '-subj', '/CN=14.225.27.58'], {timeout: 30000, stdio: 'ignore'});
    httpsSrv = require('https').createServer({key: fs.readFileSync(kf), cert: fs.readFileSync(cf), minVersion: 'TLSv1'}, H).on('tlsClientError', cErr('tls')).on('clientError', cErr('https'));
  } catch (e) { console.error('[iclock-port] không tạo được https:', e.message); store.update('/', {'sysIclockPort/tlsErr': e.message.slice(0, 200)}, 'sys'); }
  require('net').createServer(sock => {
    const ip = String(sock.remoteAddress || ''); let got = false;
    sock.once('data', buf => { got = true; sock.pause(); sock.unshift(buf); const tls = buf[0] === 0x16;
      logConn({t: Date.now(), ip, kind: tls ? 'tls' : 'http', first: buf.slice(0, 24).toString('latin1').replace(/[^\x20-\x7e]/g, '.')});
      (tls && httpsSrv ? httpsSrv : httpSrv).emit('connection', sock); process.nextTick(() => sock.resume()); });
    sock.on('close', () => { if (!got) logConn({t: Date.now(), ip, kind: 'empty'}); });
    sock.on('error', () => {});
  }).on('error', e => { console.error('[iclock-port] không mở được cổng', ICLOCK_PORT, e.message); store.update('/', {'sysIclockPort/listen': 'LỖI: ' + e.message, 'sysIclockPort/at': Date.now()}, 'sys'); })
    .listen(ICLOCK_PORT, '0.0.0.0', () => { console.log('[iclock] cổng máy chấm công', ICLOCK_PORT, httpsSrv ? '(http + https)' : '(http)'); store.update('/', {'sysIclockPort/listen': httpsSrv ? 'ok http+https' : 'ok http', 'sysIclockPort/at': Date.now()}, 'sys'); openFirewall(); });
} catch (e) { console.error('[iclock-port]', e); }
// 🔓 tường lửa Ubuntu (ufw) đang bật mà chưa mở cổng máy chấm công → mở RIÊNG cổng này (TCP) · ghi kết quả vào sysIclockPort để xem trên app
function openFirewall() {
  const {execFile} = require('child_process'), rec = {};
  const run = (cmd, args) => new Promise(ok => execFile(cmd, args, {timeout: 15000}, (err, out, errOut) => ok({err: err ? err.message.slice(0, 200) : '', out: String(out || '').slice(0, 600), errOut: String(errOut || '').slice(0, 200)})));
  (async () => {
    rec.uid = process.getuid ? process.getuid() : -1;
    const st1 = await run('ufw', ['status']); rec.before = st1.out || st1.err || st1.errOut;
    if (/Status:\s*active/i.test(st1.out) && !new RegExp('\\b' + ICLOCK_PORT + '(/tcp)?\\b').test(st1.out)) {
      const r = await run('ufw', ['allow', ICLOCK_PORT + '/tcp']); rec.allow = r.out || r.err || r.errOut;
      const st2 = await run('ufw', ['status']); rec.after = st2.out || st2.err;
    }
    const ipt = await run('iptables', ['-S', 'INPUT']); rec.iptables = (ipt.out || ipt.err || ipt.errOut).slice(0, 600);
    store.update('/', {'sysIclockPort/fw': rec}, 'sys'); console.log('[iclock-port] tường lửa', JSON.stringify(rec).slice(0, 500));
  })().catch(e => store.update('/', {'sysIclockPort/fw': {err: e.message}}, 'sys'));
}
try {
} catch (e) { console.error('[iclock-port]', e); }
server.listen(PORT, '127.0.0.1', () => { console.log(`[server] chạy ở cổng ${PORT}, host ${PUBLIC_HOST}`); fbsync.init(store, DATA_DIR).catch(e => console.error('fbsync', e)); });
module.exports = {store, signToken};
