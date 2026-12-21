// 👁 21/12: TỰ LẤY LƯỢT XEM của link bài đăng MKT (bảng chấm bài đăng mktPosts) — cập nhật mãi, bài càng cũ lấy càng thưa:
//   0–3 ngày: mỗi giờ · 3–14 ngày: 6 giờ · 14–60 ngày: 1 ngày · >60 ngày: 1 tuần
// TikTok: đọc lượt xem / thích / bình luận / chia sẻ từ trang video công khai (không cần đăng nhập).
// Facebook: thử đọc nếu trang công khai có số — không được thì bỏ qua (Facebook hay chặn).
// Ghi: mktPosts/{id}/views = {n, like, cmt, share, at, prevN, prevAt, ch} · lịch sử mktPostViews/{id}/{YYMMDDHH} = n
// Lấy CHẬM (mỗi link cách nhau vài giây, mỗi lượt tối đa 8 link) — bị chặn liên tục thì tạm nghỉ 30 phút.
'use strict';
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

async function get(url) {
  const r = await fetch(url, {redirect: 'follow', signal: AbortSignal.timeout(20000), headers: {'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'}});
  const html = await r.text(); return {status: r.status, url: r.url || url, html};
}
// TikTok: JSON trong thẻ __UNIVERSAL_DATA_FOR_REHYDRATION__ (itemStruct.stats) — dự phòng: tìm "playCount"
function parseTikTok(html) {
  const m = html.match(/<script[^>]*id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
  if (m) { try { const j = JSON.parse(m[1]); const it = obj(obj(obj(obj(j.__DEFAULT_SCOPE__)['webapp.video-detail']).itemInfo).itemStruct);
    const s = Object.assign({}, obj(it.stats), obj(it.statsV2)); const n = num(s.playCount);
    if (n != null) return {n, like: num(s.diggCount), cmt: num(s.commentCount), share: num(s.shareCount)}; } catch (e) {} }
  const g = k => { const x = html.match(new RegExp('"' + k + '":"?(\\d+)')); return x ? Number(x[1]) : null; };
  const n = g('playCount'); return n == null ? null : {n, like: g('diggCount'), cmt: g('commentCount'), share: g('shareCount')};
}
function parseFacebook(html) {
  const g = re => { const x = html.match(re); return x ? num(x[1]) : null; };
  const n = g(/"video_view_count":(\d+)/) ?? g(/"play_count":(\d+)/) ?? g(/"view_count":(\d+)/);
  return n == null ? null : {n, like: g(/"reaction_count":\{"count":(\d+)/), cmt: g(/"comment_count":\{"total_count":(\d+)/), share: g(/"share_count":\{"count":(\d+)/)};
}
async function fetchStats(link) {
  const ch = chanOf(link); if (!ch) return {err: 'Không phải link TikTok / Facebook'};
  const r = await get(normUrl(link));
  if (r.status >= 400) return {err: 'HTTP ' + r.status, block: r.status === 403 || r.status === 429};
  const v = ch === 'tiktok' ? parseTikTok(r.html) : parseFacebook(r.html);
  if (!v) return {err: ch === 'tiktok' ? (/captcha|verify/i.test(r.html.slice(0, 20000)) ? 'TikTok bắt xác minh' : 'Không thấy lượt xem (video riêng tư / đã xoá?)') : 'Facebook không cho xem số', block: ch === 'tiktok' && /captcha|verify/i.test(r.html.slice(0, 20000))};
  return Object.assign({ch}, v);
}

function duePosts(now) {
  const all = obj(store.get('mktPosts')), out = [];
  for (const [id, p] of Object.entries(all)) {
    if (!p || !p.link || !chanOf(p.link)) continue;
    const v = obj(p.views), born = Number(p.at) || Date.parse((p.date || '') + 'T12:00:00+07:00') || now;
    let wait = intervalFor(now - born); if (v.err && !v.n) wait = Math.max(wait, chanOf(p.link) === 'facebook' ? D : 3 * H); // lỗi / FB không có số → thử thưa hơn
    if (v.link && v.link !== p.link) wait = 0; // vừa sửa link → lấy lại ngay
    const last = Number(v.at || v.errAt) || 0;
    if (now - last >= wait) out.push({id, p, last});
  }
  return out.sort((a, b) => a.last - b.last);
}

async function tick() {
  if (busy || !store) return; const now = Date.now(); if (now < st.pausedUntil) return;
  busy = true; st.runs++; st.lastAt = now;
  try {
    const due = duePosts(now).slice(0, 8);
    for (const {id, p} of due) {
      let r; try { r = await fetchStats(p.link); } catch (e) { r = {err: String(e && e.message || e).slice(0, 120)}; }
      const cur = obj(obj(store.get('mktPosts/' + id)).views), t = Date.now(), up = {};
      if (r && r.n != null) {
        const v = {n: r.n, like: r.like, cmt: r.cmt, share: r.share, at: t, ch: r.ch, link: p.link, prevN: cur.n != null && cur.link === p.link ? cur.n : null, prevAt: cur.n != null && cur.link === p.link ? cur.at : null};
        up['mktPosts/' + id + '/views'] = v; up[`mktPostViews/${id}/${hourKey(t)}`] = r.n; st.ok++; st.streak = 0;
      } else {
        up['mktPosts/' + id + '/views'] = Object.assign({}, cur, {err: r.err, errAt: t, link: cur.link || p.link}); st.fail++; st.lastErr = r.err;
        if (r.block) { st.streak++; if (st.streak >= 3) { st.pausedUntil = t + 30 * 60000; st.streak = 0; } }
      }
      if (store.get('mktPosts/' + id)) store.update('/', up, 'views'); // bài đã bị xoá thì thôi
      if (Date.now() < st.pausedUntil) break;
      await sleep(3000 + Math.floor(Math.random() * 3000));
    }
    store.update('/', {sysViews: Object.assign({}, st, {at: Date.now()})}, 'views');
  } catch (e) { st.lastErr = String(e && e.message || e).slice(0, 200); }
  finally { busy = false; }
}

module.exports = {
  init(s) { store = s; if (timer) clearInterval(timer); timer = setInterval(() => { tick().catch(() => {}); }, 120000); setTimeout(() => tick().catch(() => {}), 20000); },
  tick, status: () => Object.assign({}, st), _test: {parseTikTok, parseFacebook, intervalFor, chanOf, hourKey, duePosts, _setStore: x => { store = x; }}
};
