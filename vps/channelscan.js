// 📥 22/12: TỰ TÌM BÀI MỚI trên KÊNH PHỤ TRÁCH của từng bạn MKT → GỢI Ý vào bảng báo cáo (bạn bấm "✓ Nhận" mới thêm vào bảng, rồi tự chấm điểm)
//   • TikTok: kênh @… = danh sách anh Thiện nhập trong "Sửa tài khoản" (users/{uid}/ttChannels) — chưa nhập thì TỰ HỌC từ các link bạn đó từng dán
//     → lấy video mới qua tikwm (dịch vụ công khai, anh đã đồng ý dùng)
//   • Facebook: Page có tên trùng "Nguồn phụ trách" (users/{uid}/assignedSources) và đã kết nối (fbgraph) → bài viết + reels + video mới
//   ⚠ 22/12: CHỈ GỢI Ý VIDEO (TikTok bỏ bài ảnh trượt · Facebook chỉ reels + video)
//   Ghi: mktPostSuggest/{uid}/{key} = {link, ch, src, title, cover, postedAt, date, n, at}  · bạn bỏ qua → {dismissed:true} (không gợi ý lại)
//   Chạy 30 phút/lần (tắt khi system/viewsOn khác true), chỉ bài đăng trong 3 ngày gần nhất và từ ngày bắt đầu bảng bài đăng (20/12)
'use strict';
const fbgraph = require('./fbgraph');
let store = null, timer = null, busy = false;
const st = {runs: 0, found: 0, lastAt: 0, lastErr: null, channels: 0, detail: []};
const FROM = '2026-12-20', DAYS = 3, MIN = 60000;
const obj = v => (v && typeof v === 'object' ? v : {});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const num = x => { const n = Number(x); return Number.isFinite(n) ? n : null; };
const vnDate = t => { const d = new Date(t + 7 * 3600000); return d.toISOString().slice(0, 10); }; // ngày theo giờ Việt Nam
const cap = x => { const t = String(x == null ? '' : x).replace(/\s+/g, ' ').trim(); return t ? t.slice(0, 300) : null; };

// khoá chuẩn hoá link (giống app: mpLinkKey) — để không gợi ý bài đã có trong bảng
function linkKey(url) { let u = String(url || '').trim(); if (!u) return ''; if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try { const x = new URL(u), host = x.hostname.toLowerCase().replace(/^(www|m|web|mobile|vm|vt)\./, ''), p = x.pathname.replace(/\/+$/, '');
    const tt = p.match(/\/(?:video|photo)\/(\d{8,})/); if (/tiktok\.com$/.test(host) && tt) return 'tt:' + tt[1];
    if (/facebook\.com$|fb\.watch$/.test(host)) { const q = x.searchParams.get('story_fbid') || x.searchParams.get('v') || x.searchParams.get('fbid'); if (q) return 'fb:' + q;
      const m = p.match(/(pfbid\w+)/) || p.match(/\/(?:posts|videos|reel|reels|permalink)\/(\d{8,})/); if (m) return 'fb:' + m[1]; }
    return host + p.toLowerCase(); } catch (e) { return u.toLowerCase(); } }
const fbKey = s => String(s).replace(/[.#$\[\]\/:]/g, '_').slice(0, 120); // khoá Firebase hợp lệ

function ttChannelsOf(u, posts) {
  const set = Array.isArray(u.ttChannels) ? u.ttChannels : (u.ttChannels && typeof u.ttChannels === 'object' ? Object.values(u.ttChannels) : null);
  if (set && set.length) return set.map(x => String(x).trim().replace(/^@/, '').toLowerCase()).filter(Boolean);
  const learned = new Set(); posts.forEach(p => { if (p.uid !== u.id) return; const m = String(p.link || '').match(/tiktok\.com\/@([\w.\-]+)/i); if (m) learned.add(m[1].toLowerCase()); });
  return [...learned];
}
// 📘 23/12: các Trang FB để gợi ý bài cho 1 bạn = (1) Trang phụ trách (assignedSources) khớp tên Trang đã kết nối — khớp cả khi khác dấu/hoa/thường/khoảng trắng
//   + (2) Trang TỰ HỌC từ bài Facebook bạn đó đã báo cáo (views.page) + (3) danh sách gán tay u.fbPages (Quản lý chung gán khi tên lệch nhiều)
const looseName = x => String(x || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]/g, '');
function fbPagesOf(u, posts, pageNames) {
  const byLoose = new Map(pageNames.map(p => [looseName(p), p])), out = new Set();
  const arr = v => Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.values(v) : []);
  [...arr(u.assignedSources), ...arr(u.fbPages)].forEach(s => { const p = byLoose.get(looseName(s)); if (p) out.add(p); });
  posts.forEach(p => { if (p.uid !== u.id) return; const v = obj(p.views); if (v.ch === 'facebook' && v.page) { const q = byLoose.get(looseName(v.page)); if (q) out.add(q); } });
  return [...out];
}
// 🎯 22/12: TikTok — trang NHÚNG hồ sơ (tiktok.com/embed/@kênh, dành cho web khác nhúng) có sẵn danh sách video mới + lượt xem, không cần chữ ký
//   giờ đăng lấy từ chính mã video (mã video TikTok = giây đăng × 2^32 + …)
const ttTime = id => { try { return Number(BigInt(String(id)) >> 32n) * 1000; } catch (e) { return 0; } };
async function tiktokEmbed(user, since) {
  const r = await fetch('https://www.tiktok.com/embed/@' + encodeURIComponent(user), {headers: {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'}, signal: AbortSignal.timeout(20000)});
  const h = await r.text(); const m = h.match(/<script[^>]+id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/);
  if (!r.ok || !m) throw new Error('embed @' + user + ': HTTP ' + r.status + (m ? '' : ' (không có dữ liệu)'));
  const j = JSON.parse(m[1]); const data = obj(obj(j.source).data); const key = Object.keys(data).find(k => /\/embed\/@/i.test(k)); const L = (obj(data[key]).videoList) || [], U = obj(obj(data[key]).userInfo);
  const all = L.filter(v => v && v.id && !v.privateItem).map(v => ({id: String(v.id), link: 'https://www.tiktok.com/@' + (v.authorUniqueId || user) + '/video/' + v.id, title: cap(v.desc), cover: v.originCoverUrl || v.coverUrl || null,
    postedAt: ttTime(v.id), n: num(v.playCount)}));
  const out = all.filter(v => v.postedAt >= since);
  /* 📊 22/12: số liệu KÊNH (trang Thống kê kênh): người theo dõi, tổng lượt thích, ~13 video gần nhất + lượt xem */
  out.chan = {plat: 'tiktok', key: '@' + (U.uniqueId || user), name: U.nickname || ('@' + user), followers: num(U.followerCount), hearts: num(U.heartCount), recent: all.map(v => ({id: v.id, n: v.n, t: v.postedAt}))};
  return out;
}
// 📊 22/12: TỔNG SỐ VIDEO của kênh TikTok — chỉ trang hồ sơ (tiktok.com/@kênh) có (trang nhúng không có) · 6 giờ / kênh / lần, lỗi thì bỏ qua
const ttProf = new Map();
async function tiktokProfile(user) {
  const c = ttProf.get(user); if (c && Date.now() - c.at < (c.v ? 6 * 3600000 : 25 * 60000)) return c.v; /* lỗi / bị chặn → 25 phút sau thử lại */
  let v = null;
  try { const r = await fetch('https://www.tiktok.com/@' + encodeURIComponent(user), {headers: {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'}, signal: AbortSignal.timeout(20000)});
    const h = await r.text(), m = h.match(/<script[^>]+id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
    if (m) { const u = obj(obj(obj(JSON.parse(m[1]).__DEFAULT_SCOPE__)['webapp.user-detail']).userInfo), s2 = Object.assign({}, obj(u.stats), obj(u.statsV2));
      if (s2.videoCount != null) v = {videos: num(s2.videoCount), followers: num(s2.followerCount), hearts: num(s2.heartCount != null ? s2.heartCount : s2.heart)}; } } catch (e) {}
  ttProf.set(user, {at: Date.now(), v}); return v;
}
async function tiktokRecent(user, since) {
  try { return await tiktokEmbed(user, since); } catch (e) { /* dự phòng: tikwm (hay bị chặn với máy chủ) */ }
  return tiktokList(user, since);
}
async function tiktokList(user, since) {
  // tikwm: API danh sách video của kênh nhận POST (form) — GET bị 403; thử POST trước rồi tới GET
  const body = new URLSearchParams({unique_id: user, count: '20', cursor: '0', web: '1', hd: '0'}).toString();
  let r = await fetch('https://www.tikwm.com/api/user/posts', {method: 'POST', body, headers: {'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'X-Requested-With': 'XMLHttpRequest', 'Origin': 'https://www.tikwm.com', 'Referer': 'https://www.tikwm.com/'}, signal: AbortSignal.timeout(20000)});
  if (!r.ok) r = await fetch('https://www.tikwm.com/api/user/posts?' + body, {headers: {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Referer': 'https://www.tikwm.com/'}, signal: AbortSignal.timeout(20000)});
  let j = null; try { j = await r.json(); } catch (e) {}
  if (!j || j.code !== 0) throw new Error('tikwm @' + user + ': ' + ((j && j.msg) || ('HTTP ' + r.status)));
  return ((j.data && j.data.videos) || []).filter(v => !(Array.isArray(v.images) && v.images.length) && !(v.image_post_info)).map(v => ({ /* 22/12: CHỈ video (bỏ bài ảnh trượt) */ id: String(v.video_id || v.id || ''), link: 'https://www.tiktok.com/@' + user + '/video/' + (v.video_id || v.id), title: cap(v.title), cover: v.cover || v.origin_cover || null,
    postedAt: Number(v.create_time) > 0 ? Number(v.create_time) * 1000 : 0, n: num(v.play_count), like: num(v.digg_count), cmt: num(v.comment_count), share: num(v.share_count)})).filter(v => v.id && v.postedAt >= since);
}

async function tick() {
  if (busy || !store || store.get('system/viewsOn') !== true) return; busy = true; st.runs++; st.lastAt = Date.now();
  try {
    const now = Date.now(), since = Math.max(now - DAYS * 86400000, Date.parse(FROM + 'T00:00:00+07:00'));
    const users = Object.entries(obj(store.get('users'))).map(([id, u]) => Object.assign({}, u, {id: (u && u.id) || id})).filter(u => (u.role === 'mkt' || u.role === 'mkt_manager') && !u.loginBlocked && u.active !== false);
    const posts = Object.values(obj(store.get('mktPosts')));
    const have = new Set(posts.map(p => linkKey(p.link)).filter(Boolean));
    const nm = x => String(x || '').normalize('NFC').trim().toLowerCase(); const fbNames = new Set(fbgraph.pageNames().map(nm));
    let channels = 0, found = 0; const errs = [], detail = [], chanUp = {};
    for (const u of users) {
      const sug = obj(store.get('mktPostSuggest/' + u.id)), up = {};
      const add = (it, ch, src) => { const k = linkKey(it.link); if (!k || have.has(k)) return; const fk = fbKey(k); if (sug[fk]) return; have.add(k);
        up[`mktPostSuggest/${u.id}/${fk}`] = {link: it.link, ch, src, title: it.title || null, cover: it.cover || null, postedAt: it.postedAt, date: vnDate(it.postedAt), n: it.n == null ? null : it.n, at: now}; found++; };
      // ⏸ 22/12 10:45: TẠM KHÔNG quét TikTok (tikwm chặn máy chủ đọc danh sách video → lỗi 403; gọi nhiều dễ bị chặn luôn phần đọc số liệu từng video). Bật lại: ghi system/ttScanOn = true
      if (store.get('system/ttScanOn') !== false) for (const tt of ttChannelsOf(u, posts)) { /* 22/12 11:1x: bật lại — lấy qua trang nhúng TikTok (tắt: system/ttScanOn = false) */ channels++; try { const L = await tiktokRecent(tt, since); L.forEach(v => add(v, 'tiktok', '@' + tt)); if (L.chan) { const ck = fbKey('tt_' + tt); if (chanUp[ck]) chanUp[ck].owners.push(u.id); else { const pf = await tiktokProfile(tt), old = obj(store.get('mktChannels/' + ck)); chanUp[ck] = Object.assign(L.chan, pf && pf.videos != null ? {videos: pf.videos, videosAt: now} : (old.videos != null ? {videos: old.videos, videosAt: old.videosAt || null} : {}), {owners: [u.id], at: now}); /* chưa lấy lại được → giữ số cũ */ } } detail.push('@' + tt + ':' + L.length); } catch (e) { errs.push(String(e.message).slice(0, 100)); detail.push('@' + tt + ':lỗi'); } await sleep(1500); }
      for (const s of fbPagesOf(u, posts, fbgraph.pageNames())) { /* 23/12: Trang phụ trách + Trang tự học từ bài đã báo cáo + gán tay */ channels++;
        try { const r = await fbgraph.recentOf(s, since); if (r) r.items.forEach(v => add(v, 'facebook', r.page)); if (r && fbgraph.pageStats) { const ck = fbKey('fb_' + nm(s)); if (!chanUp[ck]) { const ps = await fbgraph.pageStats(s).catch(() => null); if (ps) chanUp[ck] = Object.assign(ps, {owners: [u.id], at: now}); } else chanUp[ck].owners.push(u.id); } detail.push('FB ' + s + ':' + (r ? r.items.length : 'không thấy Page')); } catch (e) { errs.push('FB ' + s + ': ' + String(e.message).slice(0, 80)); detail.push('FB ' + s + ':lỗi'); } }
      // dọn gợi ý cũ hơn 7 ngày
      Object.entries(sug).forEach(([k, v]) => { const ts = Number(obj(v).postedAt) || Number(obj(v).at) || 0; if (ts && now - ts > 7 * 86400000) up[`mktPostSuggest/${u.id}/${k}`] = null; });
      if (Object.keys(up).length) store.update('/', up, 'chscan');
    }
    if (Object.keys(chanUp).length) store.update('/', Object.fromEntries(Object.entries(chanUp).map(([k, v]) => ['mktChannels/' + k, v])), 'chscan'); /* 📊 22/12 */
    st.channels = channels; st.found += found; st.detail = detail.slice(0, 40); st.lastErr = errs.length ? errs.slice(0, 3).join(' | ') : null;
    store.update('/', {sysChScan: Object.assign({}, st, {at: Date.now()})}, 'chscan');
  } catch (e) { st.lastErr = String(e && e.message || e).slice(0, 200); }
  finally { busy = false; }
}

module.exports = {
  init(s) { store = s; if (timer) clearInterval(timer); timer = setInterval(() => { tick().catch(() => {}); }, 30 * MIN); if (timer.unref) timer.unref(); setTimeout(() => tick().catch(() => {}), 3 * MIN); },
  tick, status: () => Object.assign({}, st),
  _test: {fbPagesOf, ttTime, tiktokEmbed, tiktokProfile, linkKey, ttChannelsOf, vnDate, fbKey, _setStore: s => { store = s; }}
};
