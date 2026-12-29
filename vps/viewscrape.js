// 👁 21/12: TỰ LẤY LƯỢT XEM của link bài đăng MKT (bảng chấm bài đăng mktPosts) — cập nhật mãi, bài càng cũ lấy càng thưa:
//   0–3 ngày: mỗi giờ · 3–14 ngày: 6 giờ · 14–60 ngày: 1 ngày · >60 ngày: 1 tuần
// TikTok: đọc lượt xem / thích / bình luận / chia sẻ từ trang video công khai (không cần đăng nhập).
// Facebook: thử đọc nếu trang công khai có số — không được thì bỏ qua (Facebook hay chặn).
// Ghi: mktPosts/{id}/views = {n, like, cmt, share, at, prevN, prevAt, ch} · lịch sử mktPostViews/{id}/{YYMMDDHH} = n
// Lấy CHẬM (mỗi link cách nhau vài giây, mỗi lượt tối đa 8 link) — bị chặn liên tục thì tạm nghỉ 30 phút.
'use strict';
const fbgraph = require('./fbgraph'); // 🔗 21/12: bài Facebook trên Page đã kết nối → lấy qua API chính thức
let store = null, busy = false, timer = null;
const st = {runs: 0, ok: 0, fail: 0, lastErr: null, lastAt: 0, pausedUntil: 0, streak: 0};
const H = 3600000, D = 24 * H;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const obj = v => (v && typeof v === 'object' ? v : {});

function intervalFor(ageMs) { return ageMs < 3 * D ? H : ageMs < 14 * D ? 6 * H : ageMs < 60 * D ? D : 7 * D; }
function chanOf(url) { const u = String(url || '').toLowerCase(); return /tiktok\.com/.test(u) ? 'tiktok' : (/facebook\.com|fb\.watch|fb\.com|fb\.me/.test(u) ? 'facebook' : null); }
function normUrl(u) { u = String(u || '').trim(); if (!u) return ''; return /^https?:\/\//i.test(u) ? u : 'https://' + u; }
function hourKey(t) { const d = new Date(t + 7 * H); return d.toISOString().slice(2, 13).replace(/[-T]/g, ''); } // YYMMDDHH giờ VN
function num(x) { const n = Number(String(x == null ? '' : x).replace(/[^\d]/g, '')); return Number.isFinite(n) ? n : null; }

const UA_M = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
async function get(url, ua) {
  const r = await fetch(url, {redirect: 'follow', signal: AbortSignal.timeout(20000), headers: {'User-Agent': ua || UA, 'Accept': 'text/html,application/xhtml+xml,application/json', 'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'}});
  const html = await r.text(); return {status: r.status, url: r.url || url, html};
}
const dbg = r => `HTTP ${r.status} · ${r.html.length} ký tự · ${((r.html.match(/<title>([^<]{0,60})/) || [])[1] || '').trim()}`;
// TikTok dự phòng 2: dịch vụ công khai tikwm (đọc số của video công khai) — dùng khi TikTok giấu số với máy chủ
async function tikwm(link) {
  const r = await get('https://www.tikwm.com/api/?hd=0&url=' + encodeURIComponent(link));
  let j = null; try { j = JSON.parse(r.html); } catch (e) {}
  const d = j && j.code === 0 && j.data; if (!d || d.play_count == null) return {err: 'tikwm: ' + ((j && j.msg) || dbg(r))};
  return {n: num(d.play_count), like: num(d.digg_count), cmt: num(d.comment_count), share: num(d.share_count), cover: d.cover || d.origin_cover || null, caption: cap(d.title), postedAt: Number(d.create_time) > 0 ? Number(d.create_time) * 1000 : null, src: 'tikwm', page: obj(d.author).unique_id ? '@' + obj(d.author).unique_id : null};
}
// TikTok: JSON trong thẻ __UNIVERSAL_DATA_FOR_REHYDRATION__ (itemStruct.stats) — dự phòng: tìm "playCount"
function parseTikTok(html) {
  const m = html.match(/<script[^>]*id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
  if (m) { try { const j = JSON.parse(m[1]); const it = obj(obj(obj(obj(j.__DEFAULT_SCOPE__)['webapp.video-detail']).itemInfo).itemStruct);
    const s = Object.assign({}, obj(it.stats), obj(it.statsV2)); const n = num(s.playCount), vd = obj(it.video);
    if (n != null) return {n, like: num(s.diggCount), cmt: num(s.commentCount), share: num(s.shareCount), cover: vd.cover || vd.originCover || null, caption: cap(it.desc), postedAt: Number(it.createTime) > 0 ? Number(it.createTime) * 1000 : null, page: obj(it.author).uniqueId ? '@' + obj(it.author).uniqueId : null}; } catch (e) {} }
  const g = k => { const x = html.match(new RegExp('"' + k + '":"?(\\d+)')); return x ? Number(x[1]) : null; };
  const n = g('playCount'); return n == null ? null : {n, like: g('diggCount'), cmt: g('commentCount'), share: g('shareCount')};
}
function parseFacebook(html) {
  const g = re => { const x = html.match(re); return x ? num(x[1]) : null; };
  const n = g(/"video_view_count":(\d+)/) ?? g(/"play_count":(\d+)/) ?? g(/"view_count":(\d+)/);
  return n == null ? null : {n, like: g(/"reaction_count":\{"count":(\d+)/), cmt: g(/"comment_count":\{"total_count":(\d+)/), share: g(/"share_count":\{"count":(\d+)/), caption: fbCaption(html)};
}
// 21/12: lấy tiêu đề + hashtag (caption) của bài để tự điền ô Tiêu đề
function unesc(x) { return String(x).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([\da-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); }
function cap(x) { const t = unesc(String(x == null ? '' : x)).replace(/\s+/g, ' ').trim(); return t ? t.slice(0, 300) : null; }
function fbCaption(html) {
  const m = html.match(/"message":\{"text":"((?:[^"\\]|\\.){1,2000})"/); if (m) { try { return cap(JSON.parse('"' + m[1] + '"')); } catch (e) {} }
  const o = html.match(/<meta[^>]+property="og:(?:description|title)"[^>]+content="([^"]{1,1000})"/); return o ? cap(o[1]) : null;
}
async function fetchStats(link) {
  const ch = chanOf(link); if (!ch) return {err: 'Không phải link TikTok / Facebook'};
  const url = normUrl(link);
  let fbErr = null;
  if (ch === 'facebook') { try { const g = await fbgraph.fetchPost(url); if (g) return g.n != null ? g : Object.assign({err: 'Facebook chưa trả lượt xem (bài ' + (g.page || 'Page') + ')'}, g); } catch (e) { fbErr = 'Facebook API: ' + String(e && e.message || e).slice(0, 120); }
    const r = await get(url); const v = r.status < 400 && parseFacebook(r.html); return v ? Object.assign({ch, src: 'page'}, v) : {err: (fbErr ? fbErr + ' · ' : '') + 'Facebook không cho xem số (' + dbg(r) + ')' + (fbErr ? '' : ' — bài không thuộc Page đã kết nối')}; }
  // TikTok: 1) trang video (máy tính) → 2) trang video (điện thoại) → 3) tikwm
  const tries = []; let block = false, zero = null; // trang trả 0 lượt xem thường là số giả (TikTok ẩn số) → thử cách khác trước, cùng lắm mới nhận 0
  for (const ua of [UA, UA_M]) { try { const r = await get(url, ua); const v = r.status < 400 && parseTikTok(r.html); if (v && v.n > 0) return Object.assign({ch, src: ua === UA ? 'page' : 'mobile'}, v); if (v) { zero = zero || Object.assign({ch, src: ua === UA ? 'page' : 'mobile'}, v); tries.push('trang báo 0'); continue; }
    if (r.status === 403 || r.status === 429 || /captcha|verify/i.test(r.html.slice(0, 20000))) block = true; tries.push(dbg(r)); } catch (e) { tries.push(String(e && e.message || e).slice(0, 60)); } await sleep(1500); }
  try { const v = await tikwm(url); if (v.n != null) return Object.assign({ch}, v); tries.push(v.err); } catch (e) { tries.push('tikwm: ' + String(e && e.message || e).slice(0, 60)); }
  if (zero) return zero;
  return {err: 'Chưa lấy được lượt xem — ' + tries.join(' | ').slice(0, 300), block};
}

function duePosts(now, onlyNew) {
  const all = obj(store.get('mktPosts')), out = [];
  for (const [id, p] of Object.entries(all)) {
    if (!p || !p.link || !chanOf(p.link)) continue;
    const v = obj(p.views), born = Number(p.at) || Date.parse((p.date || '') + 'T12:00:00+07:00') || now;
    let wait = intervalFor(now - born); if (v.err && !v.n) wait = Math.max(wait, chanOf(p.link) === 'facebook' && !fbgraph.connectedAt() ? D : 3 * H); // FB đã kết nối Page → bài mới đăng chưa có trong danh sách thì 3 giờ thử lại // lỗi / FB không có số → thử thưa hơn
    const fresh = (v.link && v.link !== p.link) || (!v.at && !v.errAt) || (chanOf(p.link) === 'facebook' && fbgraph.connectedAt() > Math.max(Number(v.at) || 0, Number(v.errAt) || 0)); if (fresh) wait = 0; // vừa kết nối Page Facebook → lấy lại ngay bài FB // link mới dán / vừa sửa → lấy ngay
    if (onlyNew && !fresh) continue;
    const last = Math.max(Number(v.at) || 0, Number(v.errAt) || 0); /* 29/12: lấy lần thử GẦN NHẤT (cả lỗi) — trước dùng v.at cũ → bài FB lỗi nhưng từng có số bị coi là "chưa thử", lặp mãi mỗi vòng, chiếm hết 8 chỗ → các bài khác (TikTok) không được cập nhật */
    if (now - last >= wait) out.push({id, p, last});
  }
  return out.sort((a, b) => a.last - b.last);
}

// lấy + ghi 1 bài (dùng chung cho vòng tự động và "lấy ngay" khi bạn MKT vừa dán link)
const inflight = new Set();
async function processOne(id, p) {
  if (inflight.has(id)) return null; inflight.add(id);
  try {
    let r; try { r = await fetchStats(p.link); } catch (e) { r = {err: String(e && e.message || e).slice(0, 120)}; }
    const cur = obj(obj(store.get('mktPosts/' + id)).views), t = Date.now(), up = {};
    const p2 = obj(store.get('mktPosts/' + id)), c = r && r.caption;
    if (p2.link !== p.link) return null; // vừa đổi link trong lúc lấy → bỏ, lượt sau lấy link mới
    if (c && (!String(p2.title || '').trim() || (p2.titleAuto && p2.title === p2.titleAuto && c !== p2.title))) { up['mktPosts/' + id + '/title'] = c; up['mktPosts/' + id + '/titleAuto'] = c; } // ô Tiêu đề trống (hoặc đang là tiêu đề tự điền của link cũ) → tự điền
    if (r && r.n != null) {
      const v = {n: r.n, like: r.like, cmt: r.cmt, share: r.share, at: t, ch: r.ch, src: r.src || null, link: p.link, page: r.page || (cur.link === p.link ? cur.page : null) || null, /* 22/12: tên kênh (Trang FB / @TikTok) cho trang Thống kê kênh */ cover: r.cover || (cur.link === p.link ? cur.cover : null) || null, caption: c || (cur.link === p.link ? cur.caption : null) || null, postedAt: r.postedAt || (cur.link === p.link ? cur.postedAt : null) || null, coverAt: r.cover ? t : (cur.coverAt || null), prevN: cur.n != null && cur.link === p.link ? cur.n : null, prevAt: cur.n != null && cur.link === p.link ? cur.at : null};
      up['mktPosts/' + id + '/views'] = v; up[`mktPostViews/${id}/${hourKey(t)}`] = r.n; st.ok++; st.streak = 0;
      { /* 📅 22/12: bài dán vào NHẦM NGÀY báo cáo (giờ đăng thật khác ngày) → tự chuyển sang đúng ngày đăng — chỉ khi lệch ≤ 2 ngày (bài cũ đăng lại thì giữ nguyên) */
        const pd = v.postedAt ? new Date(Number(v.postedAt) + 7 * H).toISOString().slice(0, 10) : null, cd = String(p2.date || '');
        if (pd && cd && pd !== cd && pd >= '2026-12-20' && Math.abs(Date.parse(pd) - Date.parse(cd)) <= 2 * 86400000 && !p2.dateKeep) { up['mktPosts/' + id + '/date'] = pd; up['mktPosts/' + id + '/dateFrom'] = cd; up['mktPosts/' + id + '/dateMovedAt'] = t; } }
    } else {
      /* FB: có ảnh nhưng chưa có lượt xem → vẫn hiện ảnh */
      up['mktPosts/' + id + '/views'] = Object.assign({}, cur, {err: r.err, errAt: t, link: cur.link || p.link}, r.cover ? {cover: r.cover, coverAt: t, link: p.link} : {}, r.postedAt ? {postedAt: r.postedAt} : {});
      st.fail++; st.lastErr = r.err;
      if (r.block) { st.streak++; if (st.streak >= 3) { st.pausedUntil = t + 30 * 60000; st.streak = 0; } }
    }
    if (store.get('mktPosts/' + id)) store.update('/', up, 'views'); // bài đã bị xoá thì thôi
    return r;
  } finally { inflight.delete(id); }
}
// ⚡ 21/12: bạn MKT vừa dán link → app gọi /api/mp-fetch → lấy NGAY bài đó (không chờ vòng 30 giây / hàng đợi)
// ⏸ 22/12 08:41: TẠM TẮT lấy số liệu link (anh Thiện yêu cầu khi máy chủ quá tải) — bật lại: ghi system/viewsOn = true (không cần khởi động lại)
const viewsOn = () => !!(store && store.get('system/viewsOn') === true);
async function fetchNow(id) { if (!store) return {err: 'chưa sẵn sàng'}; if (!viewsOn()) return {ok: false, err: 'Tạm tắt lấy số liệu'}; const p = obj(store.get('mktPosts/' + id)); if (!p.link || !chanOf(p.link)) return {err: 'Không phải link TikTok / Facebook'};
  const r = await processOne(id, p); return r ? {ok: r.n != null, err: r.err || null} : {ok: false, err: 'đang lấy'}; }
async function tick() {
  if (busy || !store || !viewsOn()) return; const now = Date.now(); if (now < st.pausedUntil) return;
  const full = now - (st.lastFull || 0) >= 115000; // 2 phút/lượt đầy đủ; giữa các lượt cứ 30s xem có link MỚI dán thì lấy ngay (để tự điền tiêu đề)
  const due = duePosts(now, !full).slice(0, 8); if (!full && !due.length) return;
  busy = true; st.runs++; st.lastAt = now; if (full) st.lastFull = now;
  try {
    for (const {id, p} of due) {
      const r = await processOne(id, p); if (!r) continue;
      if (Date.now() < st.pausedUntil) break;
      await sleep(3000 + Math.floor(Math.random() * 3000));
    }
    store.update('/', {sysViews: Object.assign({}, st, {at: Date.now()})}, 'views');
  } catch (e) { st.lastErr = String(e && e.message || e).slice(0, 200); }
  finally { busy = false; }
}

module.exports = {
  init(s) { store = s; if (timer) clearInterval(timer); timer = setInterval(() => { tick().catch(() => {}); }, 30000); setTimeout(() => tick().catch(() => {}), 20000); },
  tick, fetchNow, status: () => Object.assign({}, st), _test: {fbCaption, cap, parseTikTok, parseFacebook, intervalFor, chanOf, hourKey, duePosts, _setStore: x => { store = x; }, reset: () => { st.pausedUntil = 0; st.streak = 0; }}
};
