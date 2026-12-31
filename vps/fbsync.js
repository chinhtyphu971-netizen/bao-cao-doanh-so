// 🔁 ĐỒNG BỘ 2 CHIỀU VPS ⇄ Firebase (giai đoạn dùng song song)
// - Firebase là "gốc": máy chủ nghe mọi thay đổi trên Firebase (mỗi nhánh cấp 1) và chép vào kho VPS.
// - Ai dùng VPS ghi gì → máy chủ đẩy ngay sang Firebase (người dùng Firebase thấy luôn).
// - Giao dịch so khớp (quay thưởng, nhận đơn…) chạy thẳng trên Firebase để không bị trùng giữa 2 bên.
// Cấu hình lưu ở DATA_DIR/fbsync.json: {sa: <khoá dịch vụ JSON>, dbUrl, enabled}
'use strict';
const fs = require('fs'), path = require('path');
const C = require('./core');

const st = {mode: 'full', fromFbNodes: {}, enabled: false, ready: false, nodes: 0, readyNodes: 0, fromFb: 0, toFb: 0, toFbErr: 0, cas: 0, casFail: 0, lastErr: null, startedAt: 0, readyAt: 0, removedOnStart: 0};
let store = null, cfgFile = null, app = null, db = null, pollTimer = null;
const attached = new Map(); // tên nhánh → hàm gỡ
const KEEP_LOCAL = new Set(['_vpsTest', 'productCosts', 'invoiceCosts', 'productCostLog', 'costViewers', 'staffInfo', 'staffAllow', 'payroll', 'mktIntake']); /* 📥 31/12: mã kết nối tiện ích MKT + hộp chờ chỉ ở VPS */ /* 🪪 25/12: + thông tin nhân viên */ // 🔒 23/12: giá vốn chỉ ở VPS, không chép lên Firebase

const same = (a, b) => C.hashOf(a) === C.hashOf(b);
function fromFb(p, val) { // ghi thay đổi từ Firebase vào kho VPS (không đẩy ngược)
  const n = C.normalize(val === undefined ? null : val);
  if (same(store.get(p), n)) return;
  store.write([[p, n]], 'fb'); st.fromFb++;
  const top = C.splitPath(p)[0] || '/'; st.fromFbNodes[top] = (st.fromFbNodes[top] || 0) + 1;
}

function readCfg() { try { return JSON.parse(fs.readFileSync(cfgFile, 'utf8')); } catch (e) { return null; } }
function saveCfg(c) { fs.writeFileSync(cfgFile, JSON.stringify(c), {mode: 0o600}); }

async function accessToken() { const t = await app.options.credential.getAccessToken(); return t.access_token; }
async function topNodes() {
  const r = await fetch(`${app.options.databaseURL.replace(/\/+$/, '')}/.json?shallow=true&access_token=${encodeURIComponent(await accessToken())}`);
  if (!r.ok) throw new Error('shallow ' + r.status);
  return (await r.json()) || {};
}

function attachNode(name, isObj) {
  if (attached.has(name)) return;
  const ref = db.ref(name), P = '/' + name;
  if (!isObj) { // nhánh là giá trị đơn
    const cb = s => fromFb(P, s.val());
    ref.on('value', cb, e => { st.lastErr = name + ': ' + e.message; });
    attached.set(name, () => ref.off('value', cb)); st.readyNodes++; return;
  }
  const add = s => fromFb(P + '/' + s.key, s.val());
  const rem = s => fromFb(P + '/' + s.key, null);
  const err = e => { st.lastErr = name + ': ' + e.message; };
  ref.on('child_added', add, err); ref.on('child_changed', add, err); ref.on('child_removed', rem, err);
  attached.set(name, () => { ref.off('child_added', add); ref.off('child_changed', add); ref.off('child_removed', rem); });
  // sau khi tải xong lần đầu: xoá những con chỉ còn ở VPS (đã bị xoá trên Firebase lúc máy chủ tắt)
  ref.once('value').then(snap => {
    const keep = new Set(); snap.forEach(c => { keep.add(c.key); });
    const cur = store.get(P); const del = [];
    if (cur && typeof cur === 'object') for (const k of Object.keys(cur)) if (!keep.has(k)) del.push([P + '/' + k, null]);
    if (del.length) { store.write(del, 'fb'); st.removedOnStart += del.length; }
    st.readyNodes++; if (st.readyNodes >= st.nodes && !st.ready) { st.ready = true; st.readyAt = Date.now(); console.log('[fbsync] đã khớp xong với Firebase'); }
  }).catch(err);
}

async function refreshNodes(first) {
  const top = await topNodes(); const names = Object.keys(top);
  if (first) {
    st.nodes = names.length;
    const cur = store.get('/'); const del = [];
    if (cur && typeof cur === 'object') for (const k of Object.keys(cur)) if (!(k in top) && !KEEP_LOCAL.has(k)) del.push(['/' + k, null]);
    if (del.length) { store.write(del, 'fb'); st.removedOnStart += del.length; }
  }
  for (const n of names) if (!attached.has(n)) { if (!first) st.nodes++; attachNode(n, top[n] === true); }
  if (!first) { // nhánh cấp 1 đã bị xoá hẳn trên Firebase → xoá ở VPS
    for (const n of [...attached.keys()]) if (!(n in top) && !pendingTop.has(n)) { try { attached.get(n)(); } catch (e) {} attached.delete(n); st.nodes--; st.readyNodes--; if (store.get('/' + n) !== null) store.write([['/' + n, null]], 'fb'); }
    pendingTop.clear();
  }
}
const pendingTop = new Set();

// VPS → Firebase: gọi sau mỗi lần ghi vào kho (trừ ghi từ Firebase)
function onWrite(resolved, origin) {
  if (!st.enabled || !db || origin === 'fb') return;
  const upd = {}; let rootWrite = false;
  for (const [p, v] of resolved) { const k = C.splitPath(p).join('/'); if (!k) { rootWrite = true; continue; } if (KEEP_LOCAL.has(k.split('/')[0])) continue; upd[k] = v; }
  if (rootWrite || !Object.keys(upd).length) return;
  const keys = Object.keys(upd);
  if (st.mode === 'full') for (const k of keys) { const top = k.split('/')[0]; if (!attached.has(top) && !KEEP_LOCAL.has(top)) { pendingTop.add(top); st.nodes++; attachNode(top, true); } } // nhánh mới do VPS tạo → nghe luôn
  const nested = keys.some(a => keys.some(b => a !== b && b.startsWith(a + '/')));
  const done = () => { st.toFb++; }, fail = e => { st.toFbErr++; st.lastErr = 'ghi ' + keys[0] + ': ' + (e && e.message || e); console.error('[fbsync] ghi lỗi', keys[0], e && e.message); };
  if (!nested) db.ref().update(upd).then(done, fail);
  else for (const k of keys) db.ref(k).set(upd[k]).then(done, fail); // có đường dẫn lồng nhau → ghi lần lượt (đúng thứ tự)
}

// giao dịch so khớp chạy trên Firebase (nguyên tử với cả người dùng Firebase lẫn VPS)
async function cas(p, expectHash, v) {
  const parts = C.splitPath(p); const ref = parts.length ? db.ref(parts.join('/')) : db.ref();
  let result = null, cur = null; st.cas++;
  const r = await ref.transaction(c => {
    const n = C.normalize(c === undefined ? null : c);
    if (C.hashOf(n) !== expectHash) { cur = n; return; } // khác → huỷ, trả giá trị mới cho app thử lại
    let val = C.normalize(v);
    if (C.hasSV(val)) val = C.resolveSV(val, Date.now(), sub => C.getAt(n, sub));
    result = val; return val === null ? null : val;
  }, undefined, false);
  if (r.committed) { fromFb(C.joinPath(parts), result); return {ok: true, val: result}; }
  st.casFail++;
  const now = C.normalize(r.snapshot ? r.snapshot.val() : cur);
  if (!same(store.get(C.joinPath(parts)), now)) fromFb(C.joinPath(parts), now);
  return {ok: false, cur: now};
}

// 🛟 CHẾ ĐỘ DỰ PHÒNG: cả nhóm đã dùng VPS → Firebase chỉ là bản sao lưu.
// VPS vẫn đẩy mọi thay đổi sang Firebase (ghi lên Firebase gần như không tốn tiền), nhưng KHÔNG tải cả kho về nữa.
// Chỉ nghe phần do BÊN NGOÀI ghi thẳng vào Firebase:
//  - Vercel (Abit gửi trạng thái đơn / đẩy đơn sang Abit): invoices, packStatus, abitMap, abitWebhookLog, abitWebhookRejected, abitLocks, abitEvents
//  - CRM Zalo: leads (status, customerName, _u) · selfLeads (status, customerName, note — KHÔNG có _u) · crmDaily + crmCfg/lastPush (số % dùng CRM mỗi đêm)
//  Nhánh lớn có dấu giờ _u → chỉ lấy mục MỚI đổi; nhánh nhỏ (≤ ~1 MB) → nghe trọn.
//  ⚠️ Máy nào mở ?vps=0 (dùng thẳng Firebase) thì phải chuyển lại chế độ full — chế độ này không nhận phần máy đó ghi.
// 🔀 18/12: Abit webhook / CRM crm-usage / đơn web shop đã CHUYỂN THẲNG sang VPS (Vercel chỉ chuyển tiếp, xem api/_relay.js),
//   VPS tự đẩy đơn sang Abit (relayenv.js) → KHÔNG cần nghe các nhánh Abit/hoá đơn/CRM-usage nữa (trước đây mỗi lần VPS ghi hoá đơn
//   lên Firebase lại bị tải NGƯỢC về qua bộ nghe → tốn lượt tải Firebase). Chỉ còn nghe:
//   - leads (theo _u) + selfLeads: CRM Zalo còn ghi thẳng Firebase
//   - relayQueue: yêu cầu Vercel cất lại khi VPS đang khởi động lại → VPS chạy bù rồi xoá
//   Nhánh EXTRA chỉ nghe khi VPS CHƯA lấy được cấu hình Abit (lúc đó Abit vẫn chạy trên Vercel/Firebase như cũ).
const BACKUP_DELTA = ['leads'], BACKUP_SMALL = ['selfLeads'];
const EXTRA_DELTA = ['invoices', 'packStatus'];
const EXTRA_SMALL = ['abitMap', 'abitWebhookLog', 'abitWebhookRejected', 'abitLocks', 'abitEvents', 'crmDaily', 'crmCfg', 'crmNickMap'];
const relayenv = require('./relayenv');
// ⏱ khởi động lại chỉ tải phần đổi TỪ LÚC TẮT (trừ lùi 10 phút) — không tải lại cả kho (~360 MB mỗi lần)
let aliveFile = null, aliveTimer = null;
function aliveAt() { try { return Number(JSON.parse(fs.readFileSync(aliveFile, 'utf8')).at) || 0; } catch (e) { return 0; } }
function aliveTick() { try { fs.writeFileSync(aliveFile, JSON.stringify({at: Date.now()})); } catch (e) {} }
function attachDelta(name, since) {
  const P = '/' + name, q = db.ref(name).orderByChild('_u').startAt(since);
  const add = s => fromFb(P + '/' + s.key, s.val()), err = e => { st.lastErr = name + ': ' + e.message; };
  q.on('child_added', add, err); q.on('child_changed', add, err);
  attached.set(name, () => { q.off('child_added', add); q.off('child_changed', add); }); st.readyNodes++;
}
function attachSmall(name) {
  const ref = db.ref(name), P = '/' + name;
  const add = s => fromFb(P + '/' + s.key, s.val()), rem = s => fromFb(P + '/' + s.key, null), err = e => { st.lastErr = name + ': ' + e.message; };
  ref.on('child_added', add, err); ref.on('child_changed', add, err); ref.on('child_removed', rem, err);
  attached.set(name, () => { ref.off('child_added', add); ref.off('child_changed', add); ref.off('child_removed', rem); }); st.readyNodes++;
}

function detachExtra() { // cấu hình Abit đã về VPS → thôi nghe các nhánh Abit/hoá đơn
  if (!st.extra) return; st.extra = false;
  for (const n of EXTRA_DELTA.concat(EXTRA_SMALL)) { const off = attached.get(n); if (off) { try { off(); } catch (e) {} attached.delete(n); st.nodes--; st.readyNodes--; } }
  console.log('[fbsync] đã có cấu hình Abit trên VPS → thôi nghe nhánh Abit/hoá đơn');
}
relayenv.onReady(() => { if (st.mode === 'backup') detachExtra(); });

// 📥 HÀNG CHỜ relayQueue: Vercel cất yêu cầu (webhook Abit / CRM / đơn shop) khi VPS không trả lời → chạy bù trên VPS rồi xoá khỏi Firebase
const qPending = new Map(); let qTimer = null, qBusy = false;
st.queue = {done: 0, fail: 0, pending: 0, last: null};
function attachQueue() {
  const ref = db.ref('relayQueue');
  const add = s => { qPending.set(s.key, s.val()); st.queue.pending = qPending.size; setTimeout(runQueue, 500); };
  const rem = s => { qPending.delete(s.key); st.queue.pending = qPending.size; };
  const err = e => { st.lastErr = 'relayQueue: ' + e.message; };
  ref.on('child_added', add, err); ref.on('child_removed', rem, err);
  attached.set('relayQueue', () => { ref.off('child_added', add); ref.off('child_removed', rem); }); st.readyNodes++;
  if (qTimer) clearInterval(qTimer); qTimer = setInterval(runQueue, 60000);
}
async function runQueue() {
  if (qBusy || !db || !qPending.size) return; qBusy = true;
  try {
    const apihost = require('./apihost');
    for (const [k, it] of [...qPending.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1)) {
      if (!it || !it.name) { qPending.delete(k); await db.ref('relayQueue/' + k).remove().catch(() => {}); continue; }
      let r; try { r = await apihost.runStored(it); } catch (e) { r = {status: 500, body: String(e && e.message || e)}; }
      if (r.status === 503) continue; // VPS chưa sẵn sàng cho loại này (vd chưa có cấu hình Abit) → để lần sau
      qPending.delete(k); await db.ref('relayQueue/' + k).remove().catch(() => {});
      if (r.status >= 200 && r.status < 300) st.queue.done++; else st.queue.fail++;
      st.queue.last = {k, name: it.name, status: r.status, at: Date.now(), body: String(r.body || '').slice(0, 200)};
      console.log('[fbsync] chạy bù hàng chờ', it.name, k, r.status);
    }
  } finally { qBusy = false; st.queue.pending = qPending.size; }
}

async function start() {
  const cfg = readCfg(); if (!cfg || !cfg.enabled || !cfg.sa || !cfg.dbUrl) { st.enabled = false; return; }
  if (cfg.mode === 'backup') {
    try {
      const admin = require('firebase-admin');
      app = admin.apps.find(a => a && a.name === 'sync') || admin.initializeApp({credential: admin.credential.cert(typeof cfg.sa === 'string' ? JSON.parse(cfg.sa) : cfg.sa), databaseURL: cfg.dbUrl}, 'sync');
      db = app.database();
      /* (bỏ: nghe dự phòng Abit lúc khởi động) */
      st.mode = 'backup'; st.enabled = true; st.readyNodes = 0; st.startedAt = Date.now(); st.nodes = BACKUP_DELTA.length + BACKUP_SMALL.length + 1;
      store.casImpl = null; // giao dịch chạy ngay trên VPS (cả nhóm đều ở VPS)
      const last = aliveAt(); // lần cuối máy chủ còn chạy & đang nghe Firebase
      const since = (last && last > Date.now() - 30 * 86400000 ? Math.min(last, Date.now()) : Date.now() - 6 * 3600000) - 10 * 60000; st.since = since;
      aliveTick(); if (aliveTimer) clearInterval(aliveTimer); aliveTimer = setInterval(aliveTick, 30000);
      BACKUP_DELTA.forEach(n => attachDelta(n, since)); BACKUP_SMALL.forEach(attachSmall); attachQueue();
      /* 💸 22/12: Abit / CRM đã chạy HẲN trên VPS → bỏ hẳn phần nghe dự phòng nhánh Abit/CRM/hoá đơn trên Firebase lúc khởi động
         (trước đây mỗi lần khởi động lại, 15 giây đầu chưa có cấu hình Abit → nghe Firebase → tải về ~150MB nhật ký Abit/CRM). */
      st.ready = true; st.readyAt = Date.now();
      console.log('[fbsync] chế độ dự phòng: VPS → Firebase, chỉ nghe phần Abit + CRM, từ', new Date(since).toISOString());
    } catch (e) { st.lastErr = 'start: ' + (e && e.message || e); console.error('[fbsync] lỗi khởi động', e); }
    return;
  }
  st.mode = 'full';
  try {
    const admin = require('firebase-admin');
    app = admin.apps.find(a => a && a.name === 'sync') || admin.initializeApp({credential: admin.credential.cert(typeof cfg.sa === 'string' ? JSON.parse(cfg.sa) : cfg.sa), databaseURL: cfg.dbUrl}, 'sync');
    db = app.database();
    st.enabled = true; st.ready = false; st.readyNodes = 0; st.startedAt = Date.now();
    store.casImpl = cas;
    await refreshNodes(true);
    pollTimer = setInterval(() => { refreshNodes(false).catch(e => { st.lastErr = 'poll: ' + e.message; }); }, 30000);
    aliveTick(); if (aliveTimer) clearInterval(aliveTimer); aliveTimer = setInterval(aliveTick, 30000); // chế độ full cũng ghi mốc → sau này chuyển sang dự phòng biết tải từ đâu
    console.log('[fbsync] bắt đầu đồng bộ', st.nodes, 'nhánh');
  } catch (e) { st.lastErr = 'start: ' + (e && e.message || e); console.error('[fbsync] lỗi khởi động', e); }
}
async function stop() {
  st.enabled = false; st.ready = false; store.casImpl = null; st.fromFbNodes = {}; st.fromFb = 0;
  if (pollTimer) clearInterval(pollTimer); pollTimer = null;
  if (aliveTimer) clearInterval(aliveTimer); aliveTimer = null;
  if (qTimer) clearInterval(qTimer); qTimer = null; qPending.clear(); st.extra = false;
  for (const off of attached.values()) try { off(); } catch (e) {}
  attached.clear();
  if (app) { try { await app.delete(); } catch (e) {} } app = null; db = null;
}

// gọi API cần khoá bí mật chỉ có trên Vercel (Abit): đổi vé VPS → vé Firebase rồi chuyển tiếp sang Vercel
const WEB_API_KEY = 'AIzaSyCGx1gp5ZD-pWFN08aFMB_0HuXOA129DIA', VERCEL = 'https://bao-cao-doanh-so.vercel.app';
const idTokCache = new Map(); // uid → {t, exp}
async function fbIdToken(uid) {
  const c = idTokCache.get(uid); if (c && c.exp > Date.now()) return c.t;
  const ct = await app.auth().createCustomToken(uid);
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=' + WEB_API_KEY, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({token: ct, returnSecureToken: true})});
  const j = await r.json(); if (!j.idToken) throw new Error('Không đổi được vé Firebase');
  idTokCache.set(uid, {t: j.idToken, exp: Date.now() + 50 * 60000}); return j.idToken;
}
async function proxyApi(name, req, res, body, uid) {
  const headers = {'Content-Type': req.headers['content-type'] || 'application/json'};
  if (uid) headers.Authorization = 'Bearer ' + await fbIdToken(uid);
  const url = new URL(req.url, 'http://x');
  const r = await fetch(VERCEL + '/api/' + name + url.search, {method: req.method, headers, body: req.method === 'GET' ? undefined : body});
  const buf = Buffer.from(await r.arrayBuffer());
  res.statusCode = r.status; res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json'); res.end(buf);
}

module.exports = {
  proxyNames: new Set(['abit-push', 'abit-test']),
  canProxy() { return st.enabled && !!app; },
  proxyApi,
  idToken: uid => { if (!app) return Promise.reject(new Error('Firebase chưa kết nối')); return fbIdToken(uid); },
  init(s, dataDir) { store = s; cfgFile = path.join(dataDir, 'fbsync.json'); aliveFile = path.join(dataDir, 'fbsync-alive.json'); store.onWrite = onWrite; return start(); },
  async configure(b) { // {sa?, dbUrl?, enabled?}
    const cfg = readCfg() || {};
    if (b.sa) { const sa = typeof b.sa === 'string' ? JSON.parse(b.sa) : b.sa; if (!sa.private_key || !sa.client_email) throw new Error('Khoá dịch vụ không hợp lệ'); cfg.sa = sa; }
    if (b.dbUrl) cfg.dbUrl = String(b.dbUrl);
    if (b.enabled !== undefined) cfg.enabled = !!b.enabled;
    if (b.mode === 'backup' || b.mode === 'full') cfg.mode = b.mode;
    saveCfg(cfg); await stop(); await start();
    return module.exports.status();
  },
  status() { const cfg = readCfg() || {}; return Object.assign({}, st, {hasKey: !!cfg.sa, keyEmail: cfg.sa ? String(cfg.sa.client_email || '').replace(/^(.{4}).*(@.*)$/, '$1…$2') : null, dbUrl: cfg.dbUrl || null, attached: attached.size, attachedNames: [...attached.keys()]}); }
};
