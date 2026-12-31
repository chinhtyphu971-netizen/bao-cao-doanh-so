// 📥 31/12: NHẬN SỐ TỪ TIỆN ÍCH CHROME "TikTok Lấy Số Nhanh" (MKT)
// Tiện ích gửi kèm mã kết nối cá nhân của bạn MKT (tạo trong app: Nhập data → 📥 Số từ tiện ích → 🔌 Kết nối).
//   GET  /api/mkt-intake?op=me              header X-Intake-Key → {ok, name, nicks:[{nick, source}]}
//   POST /api/mkt-intake {nick, items:[{phone, tiktokId, name, link, note}]}  header X-Intake-Key
//        status: ok | invalid | dup_inbox | dup_tiktok | dup_phone (SĐT đã có trong kho: cùng Nguồn / đủ 4 lần)
//        → số vào HỘP CHỜ của bạn MKT (mktIntake/inbox/{uid}); bạn MKT bấm "Đưa vào kho" trong app (áp đủ luật kiểm tra trùng / khoá báo cáo như nhập tay)
// Luật: nick shop phải được quản lý gán cho đúng bạn MKT (mktNicks) · khách (ID TikTok) đã có trong kho → không nhận (tránh 1 khách tính nhiều lần qua nhiều nick)
'use strict';
const crypto = require('crypto');
const {db, onVps} = require('./_shared');

const MAX_ITEMS = 100, MAX_DAY = 3000, MAX_ENTRIES = 4; /* MAX_ENTRIES = PHONE_MAX_ENTRIES trong index.html */
const digits = s => String(s || '').replace(/\D/g, '');
function vnPhone(s) { let d = digits(s); if (d.startsWith('84') && d.length === 11) d = '0' + d.slice(2); if (d.length === 9 && !d.startsWith('0')) d = '0' + d; return /^0\d{9}$/.test(d) ? d : null; }
const nickKey = n => String(n || '').trim().replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9._-]/g, '').replace(/[.]/g, ',').slice(0, 60);
const cleanId = t => String(t || '').trim().replace(/^@+/, '').replace(/[^A-Za-z0-9._]/g, '').slice(0, 60);
const vnDay = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const txt = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

module.exports = async (req, res) => {
  if (!onVps) return res.status(503).json({error: 'Chỉ nhận trên máy chủ chính'});
  const D = db();
  const key = String(req.headers['x-intake-key'] || '').trim();
  if (!/^[A-Za-z0-9]{20,64}$/.test(key)) return res.status(401).json({error: 'Thiếu hoặc sai mã kết nối — lấy mã trong app: Nhập data → 📥 Số từ tiện ích → 🔌 Kết nối'});
  const kh = crypto.createHash('sha256').update(key).digest('hex').slice(0, 40);
  const k = (await D.ref('mktIntake/keys/' + kh).once('value')).val();
  if (!k || !k.uid) return res.status(401).json({error: 'Mã kết nối không còn hiệu lực — tạo mã mới trong app'});
  const uid = k.uid, u = (await D.ref('users/' + uid).once('value')).val() || {};
  if (u.loginBlocked || !['mkt', 'mkt_manager'].includes(u.role)) return res.status(403).json({error: 'Tài khoản không phải MKT đang làm'});
  const nicksAll = (await D.ref('mktNicks').once('value')).val() || {};
  const mine = Object.values(nicksAll).filter(x => x && x.uid === uid).map(x => ({nick: x.nick, source: x.source || ''}));
  if (req.method === 'GET') { /* ⚙️ cấu hình tiện ích công ty do quản lý sửa trong app (mktExtCfg) — tiện ích tự tải lại mỗi 5 phút */
    const c = (await D.ref('mktExtCfg').once('value')).val() || {};
    const arr = v => (Array.isArray(v) ? v : Object.values(v || {})).filter(Boolean);
    const cfg = {quick: arr(c.quick).map(q => ({label: txt(q.label, 40), text: txt(q.text, 600)})).filter(q => q.text).slice(0, 12), notice: txt(c.notice, 300), latest: txt(c.latest, 20), storeUrl: txt(c.storeUrl, 300), features: c.features || {}};
    return res.json({ok: true, name: u.name || '', uid, nicks: mine, cfg}); }
  if (req.method !== 'POST') return res.status(405).json({error: 'Chỉ GET / POST'});

  const b = typeof req.body === 'object' && req.body ? req.body : {};
  const nk = nickKey(b.nick), nickShow = '@' + String(b.nick || '').trim().replace(/^@+/, '').slice(0, 60);
  if (!nk) return res.status(400).json({error: 'Thiếu nick shop đang đăng nhập'});
  const nn = nicksAll[nk];
  if (!nn || !nn.uid) {
    await D.ref('mktIntake/unknownNick/' + nk).update({nick: nickShow, uid, name: u.name || '', at: Date.now()});
    return res.status(403).json({error: `Nick ${nickShow} chưa được quản lý gán cho bạn — báo quản lý gán trong app (📥 Số từ tiện ích → 🏷️ Nick)`});
  }
  if (nn.uid !== uid) return res.status(403).json({error: `Nick ${nickShow} đang được gán cho bạn MKT khác`});

  const items = Array.isArray(b.items) ? b.items.slice(0, MAX_ITEMS) : [];
  if (!items.length) return res.status(400).json({error: 'Không có số nào'});
  const day = vnDay(), cntRef = D.ref('mktIntake/count/' + day + '/' + uid);
  const used = Number((await cntRef.once('value')).val()) || 0;
  if (used >= MAX_DAY) return res.status(429).json({error: `Đã gửi ${MAX_DAY} số hôm nay — liên hệ quản lý`});

  const inbox = (await D.ref('mktIntake/inbox/' + uid).once('value')).val() || {};
  const inPh = new Set(Object.values(inbox).map(x => x && x.phone)), inTk = new Set(Object.values(inbox).map(x => x && x.tiktokId && x.tiktokId.toLowerCase()));
  const up = {}, results = []; let added = 0;
  for (const it of items) {
    const phone = vnPhone(it && it.phone), tk = cleanId(it && it.tiktokId);
    if (!phone) { results.push({phone: txt(it && it.phone, 20), status: 'invalid', text: 'SĐT không hợp lệ'}); continue; }
    if (inPh.has(phone)) { results.push({phone, status: 'dup_inbox', text: 'Đã có trong hộp chờ'}); continue; }
    if (tk && inTk.has(tk.toLowerCase())) { results.push({phone, status: 'dup_inbox', text: 'Khách này đã có trong hộp chờ'}); continue; }
    if (tk) { /* 1 khách (ID TikTok) đã có trong kho → không tính thêm data, dù nick / MKT khác gửi */
      const ex = (await D.ref('leads').orderByChild('tiktokIdL').equalTo(tk.toLowerCase()).once('value')).val();
      if (ex) { results.push({phone, status: 'dup_tiktok', text: 'Khách (ID TikTok) đã có trong kho'}); continue; }
    }
    { /* SĐT đã có trong kho — cùng luật nhập tay: đã nhập từ đúng Nguồn này, hoặc đã đủ 4 lần (4 nguồn) → không nhận */
      const pn = phone.replace(/^0+/, ''), A = Object.assign({}, (await D.ref('leads').orderByChild('phoneNorm').equalTo(pn).once('value')).val() || {}, (await D.ref('leads').orderByChild('phoneNorm').equalTo(Number(pn)).once('value')).val() || {});
      const srcs = Object.values(A).filter(Boolean).map(l => String(l.source || '').trim().toLowerCase()), me = String(nn.source || '').trim().toLowerCase();
      if (me && srcs.includes(me)) { results.push({phone, status: 'dup_phone', text: 'Số đã có trong kho (cùng Nguồn)'}); continue; }
      if (srcs.length >= MAX_ENTRIES) { results.push({phone, status: 'dup_phone', text: 'Số đã có trong kho (đủ ' + MAX_ENTRIES + ' lần)'}); continue; }
    }
    const id = 'ti' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
    up[id] = {phone, tiktokId: tk || null, name: txt(it.name, 80) || null, link: /^https:\/\/(www\.)?tiktok\.com\//.test(String(it.link || '')) ? txt(it.link, 300) : null,
      note: txt(it.note, 200) || null, nick: nickShow, nickKey: nk, source: nn.source || '', at: Date.now()};
    inPh.add(phone); if (tk) inTk.add(tk.toLowerCase()); added++;
    results.push({phone, status: 'ok', text: 'Đã vào hộp chờ'});
  }
  if (added) { await D.ref('mktIntake/inbox/' + uid).update(up); await cntRef.set(used + added); }
  return res.json({ok: true, added, results});
};
