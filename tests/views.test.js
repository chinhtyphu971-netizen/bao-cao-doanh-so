// 👁 21/12: tự lấy lượt xem link bài đăng MKT — đọc số TikTok, lịch lấy theo tuổi bài, ghi lịch sử theo giờ, bị chặn thì tạm nghỉ
const V = require('../vps/viewscrape.js'), T = V._test, mockStore = require('./mockstore');
module.exports = async function (t) {
  const html = n => `<html><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({__DEFAULT_SCOPE__: {'webapp.video-detail': {itemInfo: {itemStruct: {stats: {playCount: n, diggCount: 3, commentCount: 1, shareCount: 0}, statsV2: {playCount: String(n)}}}}}})}</script></html>`;
  t.eq(T.parseTikTok(html(183)), {n: 183, like: 3, cmt: 1, share: 0}, 'đọc đúng lượt xem / thích / bình luận / chia sẻ từ trang TikTok');
  t.eq(T.parseTikTok('<html>"playCount":42,"diggCount":5</html>').n, 42, 'dự phòng: tìm "playCount" trong trang');
  t.ok(T.parseTikTok('<html>captcha</html>') === null, 'trang không có số → không đoán bừa');
  t.eq(T.parseFacebook('..."video_view_count":1234,...').n, 1234, 'Facebook: đọc được nếu trang công khai có số');
  const H = 3600000, D = 24 * H;
  t.eq([T.intervalFor(H), T.intervalFor(5 * D), T.intervalFor(20 * D), T.intervalFor(90 * D)], [H, 6 * H, D, 7 * D], 'bài càng cũ lấy càng thưa: 1 giờ · 6 giờ · 1 ngày · 1 tuần');
  t.eq(T.hourKey(Date.UTC(2026, 11, 21, 4, 30)), '26122111', 'khoá giờ theo giờ Việt Nam (11h ngày 21/12)');
  const now = Date.UTC(2026, 11, 21, 5, 0);
  const st = mockStore({mktPosts: {
    a: {link: 'https://www.tiktok.com/@x/video/1', at: now - 2 * H, views: {n: 10, at: now - 2 * H, link: 'https://www.tiktok.com/@x/video/1'}}, // mới, 2 giờ chưa lấy → đến lượt
    b: {link: 'https://www.tiktok.com/@x/video/2', at: now - 10 * D, views: {n: 10, at: now - 2 * H, link: 'https://www.tiktok.com/@x/video/2'}}, // 10 ngày, mới lấy 2 giờ → chưa (6 giờ)
    c: {link: 'https://zalo.me/abc', at: now}, d: {at: now}}});
  T._setStore(st);
  t.eq(T.duePosts(now).map(x => x.id), ['a'], 'chỉ lấy bài đến lượt, bỏ link Zalo / bài chưa có link');
  // chạy thật 1 lượt với TikTok giả
  const realFetch = global.fetch, realNow = Date.now; let calls = 0;
  global.fetch = async url => { calls++; return {status: 200, url, text: async () => html(250)}; };
  const realSet = global.setTimeout; global.setTimeout = (f, ms) => realSet(f, 0);
  try {
    Date.now = () => now; await V.tick();
    const v = st.get('mktPosts/a/views');
    t.ok(v && v.n === 250 && v.prevN === 10 && v.like === 3, 'ghi lượt xem mới + giữ số lần trước để tính tăng/giờ');
    t.eq(st.get('mktPostViews/a/26122112'), 250, 'lưu lịch sử theo giờ');
    t.eq(calls, 1, 'không lấy bài chưa đến lượt');
    // bị TikTok bắt xác minh 3 lần liên tiếp → tạm nghỉ
    st.set('mktPosts', {x1: {link: 'https://www.tiktok.com/@x/video/9', at: now}, x2: {link: 'https://www.tiktok.com/@x/video/8', at: now}, x3: {link: 'https://www.tiktok.com/@x/video/7', at: now}, x4: {link: 'https://www.tiktok.com/@x/video/6', at: now}});
    global.fetch = async url => { calls++; return {status: 200, url, text: async () => '<html>Please verify captcha</html>'}; };
    calls = 0; await V.tick();
    t.ok(calls === 3 && V.status().pausedUntil > now && st.get('mktPosts/x1/views/err'), 'bị chặn 3 lần liên tiếp → tạm nghỉ 30 phút, ghi lỗi, không làm hỏng dữ liệu');
  } finally { global.fetch = realFetch; Date.now = realNow; global.setTimeout = realSet; }
};
