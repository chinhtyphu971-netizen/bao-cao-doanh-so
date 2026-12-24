// ⏰ CỔNG NHẬN DỮ LIỆU MÁY CHẤM CÔNG (giao thức PUSH / ADMS của ZKTeco) — máy SenseFace 2A tự gửi từng lần chấm về đây
// Cài trên máy: Menu → Kết nối (COMM.) → Cloud Server Setting → Server Mode: ADMS / PUSH · Server Address: 14-225-27-58.sslip.io · Port 443 · HTTPS bật
// Hỗ trợ cả 2 kiểu firmware:
//   • TA push (máy chấm công):  GET /iclock/cdata?SN=..&options=all · POST /iclock/cdata?table=ATTLOG (mã \t giờ …) · table=OPERLOG (USER PIN=..\tName=..)
//   • AC push (máy kiểm soát ra vào): POST /iclock/registry · POST /iclock/push · GET /iclock/ping · POST /iclock/cdata?table=rtlog (time=..\tpin=..\tevent=..)
//     · table=tabledata&tablename=user (user pin=..\tname=..) · POST /iclock/querydata (trả lời lệnh DATA QUERY)
// Ghi vào kho:
//   attPunch/{YYYY-MM-DD}/p{mã máy}/t{HHMMSS} = 1    — mọi lần chấm (trùng thì gộp)
//   attDevUser/p{mã máy} = tên trên máy              — để app hiện bảng ghép người
//   attDev/{SN} = {at, ip, n, last}                  — máy còn kết nối không
//   attLog/{uid}/{YYYY-MM}/{DD} = {a,b,c,d}          — bảng công từng người (nếu mã đã ghép ở attMap) → "⏰ Chấm công của tôi" cập nhật ngay
// Chỉ nhận máy có số SN trong danh sách cho phép (attDevAllow/{SN} = true, mặc định máy NYU7254800058) → người ngoài không gửi giờ giả được.
'use strict';

const FROM = '2026-12-05'; // 04/12 = chấm thử lúc lắp máy → bỏ
const DEFAULT_SN = ['NYU7254800058'];
let store = null;
const st = {reqs: 0, punches: 0, rejected: 0, lastAt: 0, lastSN: '', lastPath: '', lastErr: '', askedUsers: {}, proto: {}, seedQ: {}, cmdRes: [], pull: {}};
const vnDayOff = k => new Date(Date.now() + 7 * 3600000 + k * 86400000).toISOString().slice(0, 10); // ngày VN lệch k ngày

function init(s) { store = s; setTimeout(() => { try { rebuildDay(vnNow().d); } catch (e) { st.lastErr = 'rebuild: ' + e.message; } }, 5000).unref(); }
// 🔁 tính lại bảng công 1 ngày từ các lần chấm (dùng khi đổi cách chia buổi, vd 6/12 bỏ lần chấm trùng trong 60 phút)
function rebuildDay(d) {
  const map = store.get('attMap') || {}, punch = store.get(`attPunch/${d}`) || {}, up = {}; let n = 0;
  Object.keys(punch).forEach(pk => { const pin = pk.slice(1), uid = map[pin]; if (!uid || uid === '-') return;
    const k = `attLog/${uid}/${d.slice(0, 7)}/${d.slice(8)}`, old = store.get(k) || {};
    const L = Object.keys(punch[pk] || {}).map(h => h.slice(1, 3) + ':' + h.slice(3, 5)); ['a', 'b', 'c', 'd'].forEach(x => { if (/^\d{2}:\d{2}$/.test(old[x] || '')) L.push(old[x]); });
    const v = split(L), nv = (v.a || v.b || v.c || v.d) ? v : null; if (JSON.stringify(nv) !== JSON.stringify(old.a || old.b || old.c || old.d ? {a: old.a || null, b: old.b || null, c: old.c || null, d: old.d || null} : null)) { up[k] = nv; n++; } });
  if (n) { store.update('/', up, 'iclock'); console.log(`[iclock] tính lại công ${d}: ${n} người`); }
  return n;
}
const pad = n => String(n).padStart(2, '0');
function allowed(sn) {
  if (!sn) return false;
  const a = store.get('attDevAllow');
  if (a && typeof a === 'object') return !!a[sn];
  return DEFAULT_SN.includes(sn);
}
function text(res, code, body) { res.statusCode = code; res.setHeader('Content-Type', 'text/plain'); res.setHeader('Connection', 'close'); res.end(body); }
function readRaw(req, max) {
  return new Promise((ok, bad) => { const ch = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > max) { bad(new Error('too big')); req.destroy(); } else ch.push(c); });
    req.on('end', () => ok(Buffer.concat(ch).toString('utf8'))); req.on('error', bad); });
}
// "a=1\tb=2" → {a:'1', b:'2'} (khoá viết thường)
function kv(line) { const o = {}; line.split(/\t/).forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim().toLowerCase().replace(/^\S+\s+/, '')] = p.slice(i + 1).trim(); }); return o; }

// ---- chia buổi (giống attSplit trong index.html): trước 12:30 = sáng · 12:30–16:00 = vào chiều · sau = ra về
const NOON = 12 * 60 + 30, PM_END = 16 * 60, DUP_MIN = 60, AO_FROM = 11 * 60, PO_FROM = 16 * 60 + 30; // 14/12: từ 11:00 / 16:30 luôn là RA // chấm thêm trong 60 phút sau giờ vào = bấm trùng → bỏ qua
const mn = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
function split(list) {
  const P = Array.from(new Set(list)).sort((x, y) => mn(x) - mn(y)), M = P.map(mn);
  let amI = M.findIndex(x => x < NOON); const pmI = M.findIndex(x => x >= NOON && x < PM_END);
  if (amI >= 0 && M.filter(x => x < NOON).length === 1 && M[amI] >= 600) amI = -1; // cả sáng chỉ 1 lần, lúc 10:00–12:29 → đó là ra trưa
  let amOut = null, pmOut = null;
  for (let i = M.length - 1; i >= 0; i--) if (M[i] < NOON && i !== amI && !(amI >= 0 && M[i] - M[amI] < DUP_MIN && M[i] < AO_FROM)) { amOut = P[i]; break; }
  for (let i = M.length - 1; i >= 0; i--) if (M[i] >= NOON && i !== pmI && !(pmI >= 0 && M[i] - M[pmI] < DUP_MIN && M[i] < PO_FROM)) { pmOut = P[i]; break; }
  return {a: amI >= 0 ? P[amI] : null, b: amOut, c: pmI >= 0 ? P[pmI] : null, d: pmOut};
}

// ghi 1 loạt lần chấm [{pin, d:'YYYY-MM-DD', t:'HH:MM:SS'}]
function savePunches(list, sn) {
  const up = {}, touched = new Set(); let n = 0;
  list.forEach(({pin, d, t}) => {
    if (!/^\d+$/.test(pin) || pin === '0' || !/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{2}:\d{2}:\d{2}$/.test(t) || d < FROM) return;
    const k = `attPunch/${d}/p${pin}/t${t.replace(/:/g, '')}`; // tiền tố p/t → khoá không phải số (tránh bị đổi thành mảng)
    if (store.get(k)) return; // đã có (máy gửi lại)
    up[k] = 1; touched.add(d + '|' + pin); n++;
  });
  if (!n) return 0;
  store.update('/', up, 'iclock');
  // cập nhật bảng công của người đã ghép mã
  const map = store.get('attMap') || {}, up2 = {};
  touched.forEach(x => { const [d, pin] = x.split('|'), uid = map[pin]; if (!uid || uid === '-') return;
    const day = store.get(`attPunch/${d}/p${pin}`) || {}, k = `attLog/${uid}/${d.slice(0, 7)}/${d.slice(8)}`, old = store.get(k) || {};
    // 🔀 gộp với giờ đã có (vd tải file máy cũ cùng ngày) → không ghi đè mất giờ chấm ở máy kia
    const L = Object.keys(day).map(h => h.slice(1, 3) + ':' + h.slice(3, 5)); ['a', 'b', 'c', 'd'].forEach(x => { if (/^\d{2}:\d{2}$/.test(old[x] || '')) L.push(old[x]); });
    const v = split(L); up2[k] = (v.a || v.b || v.c || v.d) ? v : null; });
  up2[`attDev/${sn}/last`] = Date.now();
  store.update('/', up2, 'iclock');
  touched.forEach(x => { const [d, pin] = x.split('|'); autoConfirm(d, map[pin]); });
  st.punches += n;
  return n;
}
// 🗓️ Điểm danh tự động (chia data): Sale (staff / team_manager) chấm vào lần đầu HÔM NAY → tự tích checkins + managerConfirms (= được vào vòng chia data)
//   • Quản lý đã bấm BỎ xác nhận (managerConfirms = false) → tôn trọng, không tự tích lại
//   • ra trưa (có giờ ra buổi sáng) mà tới 13:00 chưa chấm vào chiều → tự bỏ (nghỉ chiều → không chia data buổi chiều); chấm vào lại → tự tích lại
//   • attAutoConf/{ngày}/{uid} = 'on' | 'off' — đánh dấu việc tự động (chỉ tự bỏ những người do máy tự tích)
const vnNow = () => { const t = new Date(Date.now() + 7 * 3600e3); return {d: t.toISOString().slice(0, 10), m: t.getUTCHours() * 60 + t.getUTCMinutes()}; };
const SALE = u => u && (u.role === 'staff' || u.role === 'team_manager') && u.active !== false && !u.loginBlocked;
function autoConfirm(d, uid) {
  if (!uid || uid === '-' || d !== vnNow().d || !SALE(store.get('users/' + uid))) return;
  if (store.get(`managerConfirms/${d}/${uid}`) === false) return; // Quản lý đã chủ động bỏ
  const up = {};
  if (store.get(`managerConfirms/${d}/${uid}`) !== true) up[`managerConfirms/${d}/${uid}`] = true;
  if (store.get(`checkins/${d}/${uid}`) !== true) up[`checkins/${d}/${uid}`] = true;
  if (!Object.keys(up).length && store.get(`attAutoConf/${d}/${uid}`) === 'on') return;
  up[`attAutoConf/${d}/${uid}`] = 'on';
  store.update('/', up, 'iclock'); console.log(`[iclock] tự điểm danh ${uid} ${d}`);
}
const UNCONF_AT = 12 * 60 + 59; // 24/12: chạy từ 12:59 → đúng 13:00 đã bỏ xong (trước là 13:05, lọt data 13:00–13:05) · chưa chấm vào chiều → tự bỏ điểm danh (chấm vào sau đó → tự điểm danh lại)
function autoUnconfirmTick() {
  try {
    const {d, m} = vnNow(); if (m < UNCONF_AT || m > 18 * 60) return;
    const auto = store.get(`attAutoConf/${d}`) || {}, map = store.get('attMap') || {}, byUid = {};
    Object.entries(map).forEach(([pin, uid]) => { if (uid && uid !== '-') (byUid[uid] = byUid[uid] || []).push(pin); });
    const up = {};
    Object.entries(auto).forEach(([uid, v]) => { if (v !== 'on') return;
      const L = []; (byUid[uid] || []).forEach(pin => Object.keys(store.get(`attPunch/${d}/p${pin}`) || {}).forEach(h => L.push(h.slice(1, 3) + ':' + h.slice(3, 5))));
      const sp = split(L); if (!(sp.a || sp.b) || !sp.b || sp.c || sp.d) return; // chỉ người ĐÃ ra trưa và chưa có lần chấm nào buổi chiều
      if (store.get(`managerConfirms/${d}/${uid}`) !== true) return;
      up[`managerConfirms/${d}/${uid}`] = null; up[`checkins/${d}/${uid}`] = null; up[`attAutoConf/${d}/${uid}`] = 'off'; });
    if (Object.keys(up).length) { store.update('/', up, 'iclock'); console.log('[iclock] tự bỏ điểm danh (nghỉ chiều):', Object.keys(up).length / 3); }
  } catch (e) { st.lastErr = 'unconfirm: ' + e.message; }
}
setInterval(autoUnconfirmTick, 60e3).unref(); // kiểm tra mỗi phút

// 👥 NẠP SẴN NGƯỜI DÙNG xuống máy (1 lần / máy): mọi mã đã ghép ở attMap (trừ người nghỉ việc) → lệnh DATA UPDATE (mã + tên, quyền thường)
// attDevSeed/{SN} = 'done' khi đã gửi xong · Quản lý xoá node này (= null) để nạp lại. Mỗi lần máy hỏi lệnh → gửi 10 người.
let cmdSeq = 1000;
function seedCmds(sn, ac) {
  if (store.get(`attDevSeed/${sn}`) === 'done') return '';
  if (!st.seedQ[sn]) {
    const map = store.get('attMap') || {}, users = store.get('users') || {}, q = [];
    const clean = v => String(v || '').replace(/[\t\r\n=]/g, ' ').trim().slice(0, 24);
    Object.keys(map).filter(pin => /^\d+$/.test(pin) && map[pin] && map[pin] !== '-').sort((a, b) => a - b).forEach(pin => {
      const u = users[map[pin]] || {}; if (u.loginBlocked || (store.get('attDevExclude') || {})[map[pin]]) return;
      const name = clean(u.name) || clean(store.get(`attDevUser/p${pin}`)) || ('Ma ' + pin);
      if (ac) { q.push(`DATA UPDATE user CardNo=\tPin=${pin}\tPassword=\tGroup=0\tStartTime=0\tEndTime=0\tName=${name}\tPrivilege=0`);
        q.push(`DATA UPDATE userauthorize Pin=${pin}\tAuthorizeTimezoneId=1\tAuthorizeDoorId=1`); }
      else q.push(`DATA UPDATE USERINFO PIN=${pin}\tName=${name}\tPri=0\tPasswd=\tCard=\tGrp=1\tTZ=0000000100000000\tVerify=-1`);
    });
    st.seedQ[sn] = q; console.log(`[iclock] ${sn}: nạp ${q.length} lệnh người dùng (${ac ? 'AC' : 'TA'})`);
  }
  const q = st.seedQ[sn]; if (!q.length) { delete st.seedQ[sn]; store.update('/', {[`attDevSeed/${sn}`]: 'done'}, 'iclock'); return ''; }
  return q.splice(0, 10).map(c => `C:${cmdSeq++}:${c}`).join('\n');
}

// 🔄 ĐỒNG BỘ TÀI KHOẢN APP ↔ MÁY CHẤM CÔNG (sau lần nạp đầu):
//   • tài khoản Sale / MKT mới (chưa ghép mã) → tự cấp mã máy tiếp theo (≥77), ghi attMap, đẩy mã + tên xuống máy → Quản lý chỉ việc lấy mặt
//   • đổi tên tài khoản → cập nhật tên trên máy · khoá tài khoản (nghỉ việc) → xoá người đó khỏi máy (giữ attMap để còn lịch sử công)
//   attDevSync/{SN}/p{mã} = {n: tên đã đẩy, del: true nếu đã xoá} — để không gửi lặp
const AUTO_ROLES = ['staff', 'team_manager', 'mkt', 'mkt_manager'];
function autoAssignPins() {
  const map = store.get('attMap') || {}, users = store.get('users') || {}, mapped = new Set(Object.values(map)), up = {}, ex = store.get('attDevExclude') || {};
  let next = Math.max(76, ...Object.keys(map).map(Number).filter(n => Number.isFinite(n) && n < 100000)) + 1;
  Object.values(users).forEach(u => { if (!u || !u.id || !AUTO_ROLES.includes(u.role) || u.loginBlocked || ex[u.id] || mapped.has(u.id)) return;
    while (map[String(next)] || up[`attMap/${next}`]) next++; up[`attMap/${next}`] = u.id; mapped.add(u.id); console.log(`[iclock] cấp mã máy ${next} cho ${u.name}`); next++; });
  if (Object.keys(up).length) store.update('/', up, 'iclock');
}
function syncCmds(sn, ac) {
  if (store.get(`attDevSeed/${sn}`) !== 'done') return '';
  try { autoAssignPins(); } catch (e) { st.lastErr = 'assign: ' + e.message; }
  const map = store.get('attMap') || {}, users = store.get('users') || {}, done = store.get(`attDevSync/${sn}`) || {}, up = {}; let cmds = [];
  const full = () => cmds.length >= 20; // mỗi lần máy hỏi lệnh gửi tối đa ~20 lệnh, phần còn lại gửi lần sau
  const clean = v => String(v || '').replace(/[\t\r\n=]/g, ' ').trim().slice(0, 24);
  Object.keys(map).filter(pin => /^\d+$/.test(pin) && map[pin] && map[pin] !== '-').forEach(pin => {
    const u = users[map[pin]]; if (!u || full()) return; const k = 'p' + pin, was = done[k] || {}, devName = store.get(`attDevUser/${k}`);
    if (u.loginBlocked || (store.get('attDevExclude') || {})[map[pin]]) { if (was.del) return; // nghỉ việc / tài khoản thử (attDevExclude/{uid}=true) → xoá khỏi máy
      cmds.push(ac ? `DATA DELETE user Pin=${pin}` : `DATA DELETE USERINFO PIN=${pin}`); up[`attDevSync/${sn}/${k}`] = {n: was.n || '', del: true, at: Date.now()}; return; }
    const name = clean(u.name); if (!name) return;
    const known = was.n || (devName && clean(devName)); if (known === name && !was.del) { if (!was.n) up[`attDevSync/${sn}/${k}`] = {n: name}; return; }
    if (ac) { cmds.push(`DATA UPDATE user CardNo=\tPin=${pin}\tPassword=\tGroup=0\tStartTime=0\tEndTime=0\tName=${name}\tPrivilege=0`); cmds.push(`DATA UPDATE userauthorize Pin=${pin}\tAuthorizeTimezoneId=1\tAuthorizeDoorId=1`); }
    else cmds.push(known && !was.del ? `DATA UPDATE USERINFO PIN=${pin}\tName=${name}` // người đã có trên máy: chỉ đổi tên, KHÔNG đụng quyền / mật khẩu / khuôn mặt
      : `DATA UPDATE USERINFO PIN=${pin}\tName=${name}\tPri=0\tPasswd=\tCard=\tGrp=1\tTZ=0000000100000000\tVerify=-1`); // người mới
    up[`attDevSync/${sn}/${k}`] = {n: name, at: Date.now()}; up[`attDevUser/${k}`] = name; // (bỏ cờ del → người được đưa lại lên máy)
  });
  if (Object.keys(up).length) store.update('/', up, 'iclock');
  if (!cmds.length) return '';
  console.log(`[iclock] ${sn}: đồng bộ ${cmds.length} lệnh người dùng`);
  return cmds.map(c => `C:${cmdSeq++}:${c}`).join('\n');
}

function saveUsers(lines, sn) {
  const up = {};
  lines.forEach(o => { const pin = o.pin, name = o.name; if (/^\d+$/.test(pin || '') && name) up[`attDevUser/p${pin}`] = name; });
  if (Object.keys(up).length) store.update('/', up, 'iclock');
  return Object.keys(up).length;
}
// "2026-12-05 07:30:12" | "2026-12-05T07:30:12"
function dt(s) { const m = String(s || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/); return m ? {d: `${m[1]}-${pad(m[2])}-${pad(m[3])}`, t: `${pad(m[4])}:${m[5]}:${pad(m[6] || 0)}`} : null; }

// time_second kiểu ZK: ((năm-2000)*12*31 + (tháng-1)*31 + ngày-1)*86400 + giờ*3600 + phút*60 + giây
function zkSec(v) { let n = Number(v); if (!Number.isFinite(n) || n <= 0) return null; const s = n % 60; n = Math.floor(n / 60); const mi = n % 60; n = Math.floor(n / 60); const h = n % 24; n = Math.floor(n / 24);
  const day = n % 31 + 1; n = Math.floor(n / 31); const mo = n % 12 + 1; const y = Math.floor(n / 12) + 2000; return {d: `${y}-${pad(mo)}-${pad(day)}`, t: `${pad(h)}:${pad(mi)}:${pad(s)}`}; }
// mã sự kiện AC: 0–19 = mở / xác thực thành công · 20+ = lỗi (không đăng ký, sai giờ, …) · 200+ = trạng thái cửa
const AC_OK = e => { const n = Number(e); return Number.isFinite(n) && n >= 0 && n < 20; };

function parseBody(table, tablename, body) {
  const punches = [], users = [];
  body.split(/\r?\n/).forEach(raw => { const line = raw.trim(); if (!line) return;
    const T = String(table || '').toLowerCase();
    if (T === 'attlog') { const c = line.split('\t'), w = dt(c[1]); if (w) punches.push({pin: String(c[0]).trim(), d: w.d, t: w.t}); return; }
    if (T === 'rtlog') { const o = kv(line); const w = dt(o.time); if (w && AC_OK(o.event) && o.pin) punches.push({pin: o.pin, d: w.d, t: w.t}); return; }
    if (/^user\b/i.test(line) || /^USER PIN=/i.test(line)) { const o = kv(line.replace(/^USER\s+/i, '')); users.push({pin: o.pin, name: o.name}); return; }
    if (/^transaction\b/i.test(line) || (T === 'tabledata' && /transaction/i.test(tablename || ''))) { const o = kv(line); const w = dt(o.time || o.checktime) || zkSec(o.time_second);
      const ev = o.event != null ? o.event : o.eventtype; if (w && o.pin && (ev == null || AC_OK(ev))) punches.push({pin: o.pin, d: w.d, t: w.t}); return; }
  });
  return {punches, users};
}

function optionsText(sn) {
  return [`GET OPTION FROM: ${sn}`, 'ATTLOGStamp=None', 'OPERLOGStamp=9999', 'ATTPHOTOStamp=None', 'ErrorDelay=30', 'Delay=10',
    'TransTimes=00:00;12:00', 'TransInterval=1', 'TransFlag=TransData AttLog\tOpLog\tEnrollUser\tChgUser', 'TimeZone=7', 'Realtime=1', 'Encrypt=None', 'ServerVer=2.4.1', 'PushProtVer=2.4.1'].join('\n');
}
function pushConfig(sn) {
  return ['ServerVersion=3.1.2', 'ServerName=BaoCao', 'PushVersion=3.1.2', 'ErrorDelay=30', 'RequestDelay=5', 'TransTimes=00:00\t12:00', 'TransInterval=1',
    'TransTables=User\tTransaction', 'Realtime=1', 'SessionID=' + sn + Date.now(), 'TimeoutSec=20', 'TimeZone=7'].join('\n');
}

async function handle(req, res, sub, url) {
  const sn = url.searchParams.get('SN') || url.searchParams.get('sn') || '';
  st.reqs++; st.lastAt = Date.now(); st.lastSN = sn; st.lastPath = req.method + ' ' + sub;
  if (!allowed(sn)) { st.rejected++; if (sn) store.update('/', {[`attDevSeen/${sn.replace(/[.#$\[\]\/]/g, '_')}`]: Date.now()}, 'iclock'); return text(res, 403, 'ERROR'); }
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  store.update('/', {[`attDev/${sn}/at`]: Date.now(), [`attDev/${sn}/ip`]: ip, [`attDev/${sn}/path`]: sub}, 'iclock');
  try {
    const body = req.method === 'POST' ? await readRaw(req, 8 * 1024 * 1024) : '';
    if (sub === 'registry' || sub === 'push' || sub === 'ping') st.proto[sn] = 'ac';
    if (sub === 'cdata' && req.method === 'GET') st.proto[sn] = st.proto[sn] || 'ta';
    if (sub === 'registry') return text(res, 200, 'RegistryCode=' + sn.slice(-8));
    if (sub === 'push') return text(res, 200, pushConfig(sn));
    if (sub === 'ping') return text(res, 200, 'OK');
    if (sub === 'cdata' && req.method === 'GET') return text(res, 200, optionsText(sn));
    if (sub === 'getrequest') {
      const ac = st.proto[sn] === 'ac' || String(url.searchParams.get('pushver') || '').startsWith('3');
      // 📥 20/12: KÉO LẠI lượt chấm từ bộ nhớ máy (dự phòng khi máy chưa gửi lên) — Quản lý ghi attDevPull/{sn} = {from, to} → gửi lệnh 1 lần
      const pull = store.get(`attDevPull/${sn}`);
      if (pull && pull.from && !pull.sentAt) {
        const from = String(pull.from), to = String(pull.to || pull.from); st.pull[sn] = {from, to, until: Date.now() + 15 * 60000};
        store.update('/', {[`attDevPull/${sn}/sentAt`]: Date.now(), [`attDevPull/${sn}/proto`]: ac ? 'ac' : 'ta'}, 'iclock');
        console.log(`[iclock] ${sn} kéo lại lượt chấm ${from} → ${to} (${ac ? 'ac' : 'ta'})`);
        return text(res, 200, ac ? 'C:301:DATA QUERY tablename=transaction,fielddesc=*,filter=*' : `C:301:DATA QUERY ATTLOG StartTime=${from} 00:00:00\tEndTime=${to} 23:59:59`);
      }
      // 👥 nạp sẵn danh sách người (mã + tên) xuống máy → Quản lý chỉ việc lấy khuôn mặt từng người
      const seed = seedCmds(sn, ac); if (seed) return text(res, 200, seed);
      const sync = syncCmds(sn, ac); if (sync) return text(res, 200, sync);
      // lần đầu mỗi lần máy chủ chạy: xin danh sách người trên máy (để app hiện tên khi ghép mã)
      if (!st.askedUsers[sn]) { st.askedUsers[sn] = 1; return text(res, 200, ac ? 'C:101:DATA QUERY tablename=user,fielddesc=*,filter=*' : 'C:101:DATA QUERY USERINFO'); }
      return text(res, 200, 'OK');
    }
    if (sub === 'cdata' || sub === 'querydata') {
      let {punches, users} = parseBody(url.searchParams.get('table'), url.searchParams.get('tablename'), body);
      const pl = st.pull[sn]; let pulled = 0;
      if (pl && Date.now() < pl.until && punches.length) { // đang kéo lại: chỉ nhận ngày trong khoảng yêu cầu (+ hôm nay / hôm qua như thường) — không kéo lại ngày cũ đã sửa tay
        const keep = vnDayOff(-1); punches = punches.filter(p => (p.d >= pl.from && p.d <= pl.to) || p.d >= keep); pulled = punches.filter(p => p.d >= pl.from && p.d <= pl.to).length; }
      const n = savePunches(punches, sn), u = saveUsers(users, sn);
      if (pl && Date.now() < pl.until && pulled) store.update('/', {[`attDevPull/${sn}/seen`]: (Number(store.get(`attDevPull/${sn}/seen`)) || 0) + pulled, [`attDevPull/${sn}/added`]: (Number(store.get(`attDevPull/${sn}/added`)) || 0) + n, [`attDevPull/${sn}/gotAt`]: Date.now()}, 'iclock');
      if (n || u) console.log(`[iclock] ${sn} ${sub} ${url.searchParams.get('table') || ''}: +${n} lần chấm, ${u} người`);
      return text(res, 200, sub === 'querydata' ? 'OK' : (String(url.searchParams.get('table') || '').toUpperCase() === 'ATTLOG' ? 'OK: ' + punches.length : 'OK'));
    }
    if (sub === 'devicecmd') { if (/ID=301\b/.test(body)) store.update('/', {[`attDevPull/${sn}/ret`]: body.slice(0, 200)}, 'iclock'); st.cmdRes.push(body.slice(0, 300)); if (st.cmdRes.length > 40) st.cmdRes.shift(); return text(res, 200, 'OK'); }
    return text(res, 200, 'OK');
  } catch (e) { st.lastErr = e.message; console.error('[iclock]', e); return text(res, 200, 'OK'); }
}
function status() { return Object.assign({}, st, {askedUsers: Object.keys(st.askedUsers), seedQ: Object.fromEntries(Object.entries(st.seedQ).map(([k, v]) => [k, v.length]))}); }

module.exports = {init, handle, status, _test: {parseBody, split, dt, zkSec, autoUnconfirmTick, vnNow}};
