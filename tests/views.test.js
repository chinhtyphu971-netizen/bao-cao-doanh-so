// 👁 21/12: tự lấy lượt xem link bài đăng MKT — đọc số TikTok, lịch lấy theo tuổi bài, ghi lịch sử theo giờ, bị chặn thì tạm nghỉ
const V = require('../vps/viewscrape.js'), T = V._test, mockStore = require('./mockstore');
module.exports = async function (t) {
  const html = n => `<html><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({__DEFAULT_SCOPE__: {'webapp.video-detail': {itemInfo: {itemStruct: {stats: {playCount: n, diggCount: 3, commentCount: 1, shareCount: 0}, statsV2: {playCount: String(n)}}}}}})}</script></html>`;
  t.eq(T.parseTikTok(html(183)), {n: 183, like: 3, cmt: 1, share: 0, cover: null, caption: null, postedAt: null, page: null}, 'đọc đúng lượt xem / thích / bình luận / chia sẻ từ trang TikTok');
  t.eq(T.parseTikTok('<html>"playCount":42,"diggCount":5</html>').n, 42, 'dự phòng: tìm "playCount" trong trang');
  t.ok(T.parseTikTok('<html>captcha</html>') === null, 'trang không có số → không đoán bừa');
  t.eq(T.parseFacebook('..."video_view_count":1234,...').n, 1234, 'Facebook: đọc được nếu trang công khai có số');
  const H = 3600000, D = 24 * H;
  t.eq([T.intervalFor(H), T.intervalFor(5 * D), T.intervalFor(20 * D), T.intervalFor(90 * D)], [H, 6 * H, D, 7 * D], 'bài càng cũ lấy càng thưa: 1 giờ · 6 giờ · 1 ngày · 1 tuần');
  t.eq(T.hourKey(Date.UTC(2026, 11, 21, 4, 30)), '26122111', 'khoá giờ theo giờ Việt Nam (11h ngày 21/12)');
  const now = Date.UTC(2026, 11, 21, 5, 0);
  const st = mockStore({system: {viewsOn: true}, mktPosts: {
    a: {link: 'https://www.tiktok.com/@x/video/1', at: now - 2 * H, views: {n: 10, at: now - 2 * H, link: 'https://www.tiktok.com/@x/video/1'}}, // mới, 2 giờ chưa lấy → đến lượt
    b: {link: 'https://www.tiktok.com/@x/video/2', at: now - 10 * D, views: {n: 10, at: now - 2 * H, link: 'https://www.tiktok.com/@x/video/2'}}, // 10 ngày, mới lấy 2 giờ → chưa (6 giờ)
    c: {link: 'https://zalo.me/abc', at: now}, d: {at: now}}});
  T._setStore(st);
  t.eq(T.duePosts(now).map(x => x.id), ['a'], 'chỉ lấy bài đến lượt, bỏ link Zalo / bài chưa có link');
  { /* 29/12: bài từng có số, lần thử gần nhất LỖI cách đây 1 phút → không được lấy lại ngay (trước đây lặp mãi, chiếm hết lượt) */
    const st2 = mockStore({system: {viewsOn: true}, mktPosts: {e: {link: 'https://www.tiktok.com/@x/video/5', at: now - 5 * D, views: {n: 7, at: now - 2 * D, err: 'lỗi', errAt: now - 60000, link: 'https://www.tiktok.com/@x/video/5'}}}});
    T._setStore(st2); t.eq(T.duePosts(now).map(x => x.id), [], 'lần thử gần nhất (kể cả lỗi) mới tính — không lặp lại bài vừa lỗi');
    T._setStore(st); }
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
    t.ok(calls === 9 && V.status().pausedUntil > now && st.get('mktPosts/x1/views/err'), 'bị chặn 3 bài liên tiếp (đã thử đủ 3 cách mỗi bài) → tạm nghỉ 30 phút, ghi lỗi, không làm hỏng dữ liệu');
    // trang TikTok giấu số nhưng tikwm có số → vẫn lấy được
    st.set('mktPosts', {y: {link: 'https://www.tiktok.com/@x/video/5', at: now}}); V._test.reset && V._test.reset();
    global.fetch = async url => ({status: 200, url, text: async () => /tikwm/.test(url) ? JSON.stringify({code: 0, data: {play_count: 777, digg_count: 9, comment_count: 2, share_count: 1}}) : '<html><title>TikTok</title></html>'});
    await V.tick(); const y = st.get('mktPosts/y/views');
    t.ok(y && y.n === 777 && y.src === 'tikwm' && y.like === 9, 'trang TikTok giấu số → lấy dự phòng qua tikwm');
    st.set('mktPosts', {z: {link: 'https://www.tiktok.com/@x/video/4', at: now}});
    global.fetch = async url => ({status: 200, url, text: async () => /tikwm/.test(url) ? JSON.stringify({code: 0, data: {play_count: 183, digg_count: 3}}) : html(0)});
    await V.tick(); t.eq(st.get('mktPosts/z/views/n'), 183, 'trang báo 0 lượt xem (số giả) → lấy số thật qua tikwm');
    // 21/12: tự điền tiêu đề + hashtag từ link
    const tw = (title) => async url => ({status: 200, url, text: async () => /tikwm/.test(url) ? JSON.stringify({code: 0, data: {play_count: 50, title, create_time: 1797840000}}) : html(0)});
    st.set('mktPosts', {e: {link: 'https://www.tiktok.com/@x/video/31', at: now}, f: {link: 'https://www.tiktok.com/@x/video/32', at: now, title: 'Bạn tự viết'}});
    global.fetch = tw('Thời điểm vàng bán chạy hàng #thoitrang #sile'); await V.tick();
    t.eq(st.get('mktPosts/e/title'), 'Thời điểm vàng bán chạy hàng #thoitrang #sile', 'ô Tiêu đề trống → tự điền tiêu đề + hashtag của bài');
    t.eq(st.get('mktPosts/f/title'), 'Bạn tự viết', 'bạn đã tự viết tiêu đề → không ghi đè');
    st.set('mktPosts/e/link', 'https://www.tiktok.com/@x/video/33'); global.fetch = tw('Bài khác #moi'); await V.tick();
    t.eq(st.get('mktPosts/e/title'), 'Bài khác #moi', 'đổi sang link khác → tiêu đề tự điền đổi theo; lấy ngay không chờ lượt 2 phút');
    t.eq(st.get('mktPosts/e/views/postedAt'), 1797840000000, 'lưu giờ đăng bài (TikTok) để hiện trong bảng');
    // 22/12: dán nhầm ngày báo cáo → tự chuyển sang đúng ngày đăng (lệch ≤ 2 ngày); bài cũ đăng lại (lệch xa) giữ nguyên
    const ct = Math.floor(Date.parse('2026-12-21T20:16:00Z') / 1000); /* = 03:16 22/12 giờ VN */
    st.set('mktPosts', {m1: {link: 'https://www.tiktok.com/@x/video/41', at: now, date: '2026-12-21'}, m2: {link: 'https://www.tiktok.com/@x/video/42', at: now, date: '2026-12-28'}});
    global.fetch = async url => ({status: 200, url, text: async () => /tikwm/.test(url) ? JSON.stringify({code: 0, data: {play_count: 10, create_time: ct}}) : html(0)}); await V.tick();
    t.ok(st.get('mktPosts/m1/date') === '2026-12-22' && st.get('mktPosts/m1/dateFrom') === '2026-12-21' && st.get('mktPosts/m2/date') === '2026-12-28', 'bài đăng 03:16 22/12 dán vào báo cáo 21/12 → tự chuyển sang 22/12; lệch xa (bài cũ) thì giữ nguyên');
    t.eq(T.fbCaption('<meta property="og:description" content="Sale s&#7889;c #xa">'), 'Sale sốc #xa', 'Facebook: đọc tiêu đề từ thẻ og (giải mã ký tự tiếng Việt)');
  } finally { global.fetch = realFetch; Date.now = realNow; global.setTimeout = realSet; }
};
