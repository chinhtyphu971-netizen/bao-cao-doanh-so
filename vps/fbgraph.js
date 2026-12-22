// 🔗 21/12: Lấy tiêu đề / thumbnail / lượt xem bài FACEBOOK qua API chính thức (Graph API) của app "thao xuong si CRM".
// Anh Thiện dán "mã người dùng dài hạn" (Graph API Explorer → Gia hạn) vào app báo cáo (chỉ quản lý chung) → VPS đổi ra
// "mã Trang" (không hết hạn) cho từng Page anh quản trị, lưu file DATA_DIR/fb-pages.json (chỉ root đọc) — KHÔNG lưu mã vào dữ liệu app.
// Khớp link bài MKT dán vào bảng với bài / video / reels của các Page đó (theo số ID hoặc mã pfbid trong link).
// Bài không thuộc Page nào đã kết nối → trả null để viewscrape thử cách cũ (đọc trang công khai).
'use strict';
const fs = require('fs'), path = require('path');
const G = 'https://graph.facebook.com/v21.0/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
let file = null, store = null, pages = [], users = [], connectedAt = 0, lastErr = null, syncAt = 0, timer = null; // users: mã người dùng (dài hạn) để mỗi ngày tự tìm Page MỚI
const cache = {at: 0, items: [], busy: null}; const miss = new Map(); // miss: link không khớp → lần tải lại gần nhất // items: {keys:Set, id, kind:'post'|'video', token, page}
const obj = v => (v && typeof v === 'object' ? v : {});
const num = x => { const n = Number(x); return Number.isFinite(n) ? n : null; };

async function gget(p, token, params) {
  const u = new URL(G + p); Object.entries(params || {}).forEach(([k, v]) => u.searchParams.set(k, v)); u.searchParams.set('access_token', token);
  const r = await fetch(u, {signal: AbortSignal.timeout(20000)}); let j = {}; try { j = await r.json(); } catch (e) {}
  if (!r.ok || j.error) { const e = new Error((j.error && j.error.message) || ('HTTP ' + r.status)); e.code = j.error && j.error.code; throw e; }
  return j;
}
function publish() { if (store) store.update('/', {sysFb: {pages: pages.map(p => ({id: p.id, name: p.name})), at: connectedAt || null, syncAt: syncAt || null, users: users.map(u => u.name || 'Tài khoản FB'), err: lastErr, items: cache.items.length, cacheAt: cache.at || null}}, 'fbgraph'); }
function save() { try { fs.writeFileSync(file + '.tmp', JSON.stringify({at: connectedAt, syncAt, pages, users}), {mode: 0o600}); fs.renameSync(file + '.tmp', file); } catch (e) { lastErr = 'Không lưu được: ' + e.message; } }

// Anh dán mã người dùng → lấy mã Trang của mọi Page anh quản trị
async function connect(userToken) {
  userToken = String(userToken || '').trim(); if (!/^[A-Za-z0-9]{40,}$/.test(userToken)) throw new Error('Mã không đúng dạng — chép nguyên mã từ Facebook (dãy chữ số dài, không dấu cách).');
  const out = await accountsOf(userToken);
  if (!out.length) throw new Error('Mã này không quản trị Page nào (hoặc thiếu quyền pages_show_list).');
  let me = {}; try { me = await gget('me', userToken, {fields: 'id,name'}); } catch (e) {}
  users = users.filter(u => u.id !== (me.id || '?') && u.token !== userToken).concat([{id: me.id || null, name: me.name || null, token: userToken}]);
  const keep = pages.filter(p => !out.some(x => x.id === p.id)); pages = keep.concat(out); connectedAt = Date.now(); syncAt = connectedAt; /* GỘP với Page đã kết nối trước */ lastErr = null; cache.at = 0; save(); publish();
  refreshCache().catch(() => {});
  return {pages: pages.map(p => ({id: p.id, name: p.name})), added: out.map(p => p.name)};
}
async function accountsOf(userToken) {
  const out = []; let after = null, guard = 0;
  do { const j = await gget('me/accounts', userToken, Object.assign({fields: 'id,name,access_token', limit: '100'}, after ? {after} : {}));
    (j.data || []).forEach(p => { if (p && p.id && p.access_token) out.push({id: String(p.id), name: p.name || p.id, token: p.access_token}); });
    after = j.paging && j.paging.next && j.paging.cursors && j.paging.cursors.after; } while (after && ++guard < 10);
  return out;
}
// 🔁 mỗi ngày: dùng mã người dùng đã lưu tìm Page MỚI (vd Đạt tạo thêm Page, đã cấp "tất cả Trang hiện tại và trong tương lai") → tự thêm; mã Trang đổi thì cập nhật
async function syncPages() {
  if (!users.length) return {added: []}; const added = [], errs = [];
  for (const u of users) { try { (await accountsOf(u.token)).forEach(p => { const i = pages.findIndex(x => x.id === p.id); if (i < 0) { pages.push(p); added.push(p.name); } else pages[i] = Object.assign({}, pages[i], p); }); u.err = null; }
    catch (e) { u.err = String(e.message || e).slice(0, 160); errs.push((u.name || 'tài khoản FB') + ': ' + u.err); } }
  syncAt = Date.now(); if (added.length) cache.at = 0; lastErr = errs.length ? 'Tự kiểm tra Page mới lỗi — ' + errs.join(' | ').slice(0, 250) : null; save(); publish();
  return {added};
}

function keysOf(...xs) { const k = new Set(); xs.forEach(x => { const s = String(x || ''); (s.match(/\d{8,}/g) || []).forEach(n => k.add(n)); (s.match(/pfbid\w+/g) || []).forEach(n => k.add(n)); }); return k; }
async function listAll(p, token, fields, max) { const out = []; let after = null, guard = 0;
  do { const j = await gget(p, token, Object.assign({fields, limit: '100'}, after ? {after} : {})); (j.data || []).forEach(x => out.push(x));
    after = j.paging && j.paging.next && j.paging.cursors && j.paging.cursors.after; } while (after && out.length < max && ++guard < 5);
  return out; }
// Danh sách bài / video / reels gần đây của từng Page (làm mới 15 phút/lần) để khớp link
async function refreshCache() {
  if (cache.busy) return cache.busy;
  cache.busy = (async () => { const items = [], errs = []; const t0 = Date.now();
    const one = async pg => { // mỗi Page 3 lần gọi (100 bài · 100 video · 100 reels gần nhất) — chạy song song 6 Page một lúc để nhanh
      try { const j = await gget(pg.id + '/published_posts', pg.token, {fields: 'id,permalink_url,attachments{target{id},url}', limit: '100'}); (j.data || []).forEach(x => {
          const att = obj(obj(x.attachments).data && x.attachments.data[0]); items.push({id: x.id, kind: 'post', token: pg.token, page: pg.name, keys: keysOf(x.id, String(x.id).split('_')[1], x.permalink_url, obj(att.target).id, att.url)}); }); } catch (e) { errs.push(pg.name + ': ' + e.message); }
      for (const ep of ['videos', 'video_reels']) { try { const j = await gget(pg.id + '/' + ep, pg.token, {fields: 'id,permalink_url', limit: '100'}); (j.data || []).forEach(x => items.push({id: x.id, kind: 'video', token: pg.token, page: pg.name, keys: keysOf(x.id, x.permalink_url)})); } catch (e) {} } };
    const q = pages.slice(); await Promise.all(Array.from({length: 6}, async () => { while (q.length) await one(q.shift()); }));
    cache.items = items; cache.at = Date.now(); cache.ms = cache.at - t0; lastErr = errs.length && !items.length ? errs.join(' | ').slice(0, 300) : null; publish(); })().finally(() => { cache.busy = null; });
  return cache.busy;
}
// link rút gọn (facebook.com/share/…, fb.watch) → thử lấy link thật qua chuyển hướng
// link rút gọn (facebook.com/share/r/…, fb.watch) → tìm link thật. 22/12: thử nhiều cách — (1) chuyển hướng với trình duyệt thường,
// (2) giả "trình xem trước link" của Facebook/Zalo (Facebook trả trang có og:url = link thật), (3) đọc mọi số ID trong trang trả về
const UAS = [UA, 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'];
async function expand(link) { const all = [link];
  for (const ua of UAS) {
    let u = link;
    for (let i = 0; i < 4; i++) { try { const r = await fetch(u, {redirect: 'manual', headers: {'User-Agent': ua, 'Accept-Language': 'vi-VN,vi;q=0.9'}, signal: AbortSignal.timeout(10000)}); const loc = r.headers.get('location');
        if (loc) { u = new URL(loc, u).href; all.push(decodeURIComponent(u)); continue; }
        if (r.status === 200) { const h = (await r.text()).slice(0, 400000); const og = h.match(/<meta[^>]+property="og:url"[^>]+content="([^"]+)"/) || h.match(/"canonical"[^>]*href="([^"]+)"/); if (og) all.push(decodeURIComponent(og[1].replace(/&amp;/g, '&')));
          (h.match(/(?:reel|videos|posts|story_fbid=|video_id"?:"?)[\/=]?(\d{10,})/g) || []).slice(0, 5).forEach(x => all.push(x)); }
        break; } catch (e) { break; } }
    if (all.length > 1 && keysOf(all.slice(1).join(' ')).size) break;
  }
  return all.join(' '); }
async function insight(p, token, metrics) { for (const m of metrics) { try { const j = await gget(p, token, {metric: m}); const v = obj(obj(j.data && j.data[0]).values && j.data[0].values[0]).value; const n = typeof v === 'object' ? Object.values(obj(v)).reduce((a, b) => a + (Number(b) || 0), 0) : num(v); if (n != null) return n; } catch (e) {} } return null; }
const cap = x => { const t = String(x == null ? '' : x).replace(/\s+/g, ' ').trim(); return t ? t.slice(0, 300) : null; }; // 1 dòng, tối đa 300 ký tự
const cnt = x => num(obj(obj(x).summary).total_count);

// Trả {n, like, cmt, share, cover, caption, src:'fbapi', ch} · null = không phải bài của Page đã kết nối
async function fetchPost(link) {
  if (!pages.length) return null;
  // 21/12: tiết kiệm hạn mức Facebook (app dùng chung với FB-CRM): CHỈ tải lại danh sách bài khi có link chưa khớp, tối đa 2 giờ/lần
  if (!cache.at) await refreshCache().catch(() => {});
  let keys = keysOf(link); if (/\/share\/|fb\.watch|\/l\.php/i.test(link) || !keys.size) keys = keysOf(await expand(link));
  const find = () => cache.items.find(x => [...keys].some(k => x.keys.has(k)));
  // link chưa có trong danh sách (thường là bài VỪA đăng) → tải lại danh sách, tối đa 10 phút/lần; cùng 1 link không khớp thì 2 giờ mới thử tải lại
  let it = find(); const mk = [...keys].sort().join('|');
  if (!it && Date.now() - cache.at > 10 * 60000 && Date.now() - (miss.get(mk) || 0) > 2 * 3600000) { miss.set(mk, Date.now()); await refreshCache().catch(() => {}); it = find(); }
  if (!it) return null;
  if (it.kind === 'video') {
    const v = await gget(it.id, it.token, {fields: 'description,title,picture,created_time,thumbnails{uri,is_preferred},likes.summary(true).limit(0),comments.summary(true).limit(0)'});
    const th = (obj(v.thumbnails).data || []); const cover = (th.find(t => t.is_preferred) || th[th.length - 1] || {}).uri || v.picture || null;
    const n = await insight(it.id + '/video_insights', it.token, ['total_video_views', 'fb_reels_total_plays', 'blue_reels_play_count']);
    return {ch: 'facebook', src: 'fbapi', n, like: cnt(v.likes), cmt: cnt(v.comments), share: null, cover, caption: cap(v.description || v.title), postedAt: Date.parse(v.created_time) || null, page: it.page};
  }
  const p = await gget(it.id, it.token, {fields: 'message,full_picture,created_time,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)'});
  const n = await insight(it.id + '/insights', it.token, ['post_media_view', 'post_impressions_unique', 'post_impressions']);
  return {ch: 'facebook', src: 'fbapi', n, like: cnt(p.reactions), cmt: cnt(p.comments), share: num(obj(p.shares).count) || 0, cover: p.full_picture || null, caption: cap(p.message), postedAt: Date.parse(p.created_time) || null, page: it.page};
}

// 📥 22/12: bài MỚI của 1 Page (bài viết + reels + video) từ sau mốc `since` — để gợi ý bài cho MKT phụ trách Page đó
async function recentOf(pageName, since) {
  const nm = x => String(x || '').normalize('NFC').trim().toLowerCase(); const pg = pages.find(p => nm(p.name) === nm(pageName)); if (!pg) return null;
  const out = [], seen = new Set(); const S = Math.floor(since / 1000);
  const push = (id, link, text, pic, ct, kind) => { const t = Date.parse(ct) || 0; if (!id || !link || t < since || seen.has(id)) return; seen.add(id); out.push({id: String(id), link, title: cap(text), cover: pic || null, postedAt: t, kind}); };
  // 22/12: CHỈ lấy VIDEO (reels + video), không lấy bài viết ảnh/chữ
  for (const ep of ['video_reels', 'videos']) { try { const j = await gget(pg.id + '/' + ep, pg.token, {fields: 'id,description,title,picture,created_time,permalink_url', since: String(S), limit: '50'});
    (j.data || []).forEach(x => push(x.id, x.permalink_url ? (/^https?:/.test(x.permalink_url) ? x.permalink_url : 'https://www.facebook.com' + x.permalink_url) : null, x.description || x.title, x.picture, x.created_time, 'video')); } catch (e) {} }
  return {page: pg.name, items: out};
}
function pageNames() { return pages.map(p => p.name); }
// 📊 22/12: số liệu KÊNH Facebook cho trang Thống kê kênh — người theo dõi + số video/reels (đếm trong bộ nhớ đệm, tối đa ~100 mỗi loại) · gọi 1 lần / Page / 6 giờ
const pstCache = new Map();
async function pageStats(pageName) {
  const nm = x => String(x || '').normalize('NFC').trim().toLowerCase(); const pg = pages.find(p => nm(p.name) === nm(pageName)); if (!pg) return null;
  const c = pstCache.get(pg.id); if (c && Date.now() - c.at < 6 * 3600000) return Object.assign({}, c.v);
  let f = {}; try { f = await gget(pg.id, pg.token, {fields: 'followers_count,fan_count,name'}); } catch (e) {}
  const vids = cache.items.filter(x => x.page === pg.name && x.kind === 'video').length;
  const v = {plat: 'facebook', key: pg.name, name: f.name || pg.name, followers: Number(f.followers_count || f.fan_count) || null, videos: vids || null, videosCap: vids >= 100};
  pstCache.set(pg.id, {at: Date.now(), v}); return Object.assign({}, v);
}
module.exports = { pageStats,
  init(dataDir, s) { store = s; file = path.join(dataDir, 'fb-pages.json');
    try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); pages = Array.isArray(j.pages) ? j.pages : []; users = Array.isArray(j.users) ? j.users : []; connectedAt = j.at || 0; syncAt = j.syncAt || 0; } catch (e) {}
    setTimeout(publish, 3000); setTimeout(() => { if (pages.length && store.get('system/viewsOn') === true) refreshCache().catch(() => {}); }, 20000); // ⚡ tải sẵn danh sách bài khi khởi động → bài FB đầu tiên khỏi phải chờ
    if (timer) clearInterval(timer); timer = setInterval(() => { if (store.get('system/viewsOn') === true && users.length && Date.now() - syncAt >= 24 * 3600000) syncPages().catch(() => {}); }, 3600000); if (timer.unref) timer.unref(); },
  connect, syncPages, fetchPost, recentOf, pageNames, refreshCache, connectedAt: () => connectedAt, status: () => ({pages: pages.map(p => p.name), at: connectedAt, err: lastErr, items: cache.items.length}),
  _test: {keysOf, _users: () => users, _set: (p, items) => { pages = p; cache.items = items; cache.at = Date.now(); }}
};
