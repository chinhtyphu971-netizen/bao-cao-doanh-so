// 🔗 21/12: bài Facebook trên Page đã kết nối → lấy tiêu đề / ảnh / lượt xem qua Graph API (giả lập Facebook)
const path = require('path'), fs = require('fs'), os = require('os');
const F = require('../vps/fbgraph.js'), mockStore = require('./mockstore');
module.exports = async function (t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fbg-')), st = mockStore({});
  F.init(dir, st);
  const realFetch = global.fetch; const seen = [];
  global.fetch = async (u) => { const url = new URL(String(u)); const p = url.pathname.replace('/v21.0/', ''); seen.push(p);
    const J = o => ({ok: true, status: 200, json: async () => o, headers: {get: () => null}});
    if (p === 'me') return J({id: 'u1', name: 'Phùng Thành Đạt'});
    if (p === 'me/accounts' && global.__fbNewPage) return J({data: [{id: '107085958561425', name: 'Kho Sỉ Trend Nữ', access_token: 'PT1'}, {id: '222333444555', name: 'Page Mới Tạo', access_token: 'PT2'}]});
    if (p === 'me/accounts') return url.searchParams.get('access_token') === 'U'.repeat(50) ? J({data: [{id: '107085958561425', name: 'Kho Sỉ Trend Nữ', access_token: 'PT1'}]}) : {ok: false, status: 400, json: async () => ({error: {message: 'Invalid OAuth access token'}})};
    if (p === '107085958561425/published_posts') return J({data: [{id: '107085958561425_1228550069852141', permalink_url: 'https://www.facebook.com/1228387243201757/posts/pfbid0abcXYZ'}]});
    if (p === '107085958561425/videos') return J({data: [{id: '998877665544332', permalink_url: 'https://www.facebook.com/reel/998877665544332/'}]});
    if (p === '107085958561425/video_reels') return J({data: []});
    if (p === '107085958561425_1228550069852141') return J({message: 'Áo phao sỉ #xuongsi', full_picture: 'https://scontent.x/a.jpg', shares: {count: 2}, reactions: {summary: {total_count: 15}}, comments: {summary: {total_count: 4}}});
    if (p === '107085958561425_1228550069852141/insights') return J({data: [{name: 'post_media_view', values: [{value: 321}]}]});
    if (p === '998877665544332') return J({description: 'Reel mới #hot', picture: 'https://scontent.x/r.jpg', likes: {summary: {total_count: 7}}, comments: {summary: {total_count: 1}}});
    if (p === '998877665544332/video_insights') return url.searchParams.get('metric') === 'total_video_views' ? {ok: false, status: 400, json: async () => ({error: {message: 'bad metric'}})} : J({data: [{values: [{value: 1500}]}]});
    return {ok: false, status: 404, json: async () => ({error: {message: 'no ' + p}})}; };
  try {
    let e = null; try { await F.connect('ngắn'); } catch (x) { e = x.message; } t.ok(/không đúng dạng/.test(e), 'mã sai dạng → báo lỗi dễ hiểu');
    F._test._set([{id: '111', name: 'Page cũ', token: 'OLD'}], []);
    const r = await F.connect('U'.repeat(50));
    t.eq(r.pages.map(p => p.name), ['Page cũ', 'Kho Sỉ Trend Nữ'], 'kết nối thêm tài khoản FB khác → GỘP Page, không mất Page đã kết nối');
    F._test._set(r.pages.filter(p => p.id !== '111').map(p => ({id: p.id, name: p.name, token: 'PT1'})), []);
    t.ok(!JSON.stringify(st.get('sysFb') || {}).includes('PT1') && JSON.parse(fs.readFileSync(path.join(dir, 'fb-pages.json'), 'utf8')).pages.some(p => p.token === 'PT1'), 'mã Trang chỉ lưu file riêng trên VPS, không ghi vào dữ liệu app');
    await F.refreshCache();
    const a = await F.fetchPost('https://www.facebook.com/1228387243201757/posts/pfbid0abcXYZ?mibextid=x');
    t.ok(a && a.n === 321 && a.like === 15 && a.cmt === 4 && a.caption === 'Áo phao sỉ #xuongsi' && a.cover === 'https://scontent.x/a.jpg', 'link bài (pfbid) → tiêu đề + ảnh + lượt xem + tương tác');
    const b = await F.fetchPost('https://www.facebook.com/reel/998877665544332');
    global.__fbNewPage = true; const sy = await F.syncPages(); delete global.__fbNewPage;
    t.ok(sy.added.join() === 'Page Mới Tạo' && F._test._users().length === 1 && st.get('sysFb/pages').some(p => p.name === 'Page Mới Tạo') && !JSON.stringify(st.get('sysFb')).includes('PT2'), 'mỗi ngày tự kiểm tra: Đạt tạo Page mới → tự thêm vào (mã vẫn không ghi vào dữ liệu app)');
    t.ok(b && b.n === 1500 && b.caption === 'Reel mới #hot' && b.like === 7, 'link Reels → lượt xem (thử chỉ số khác khi chỉ số đầu lỗi)');
    t.ok(await F.fetchPost('https://www.facebook.com/someone/posts/5555555555555') === null, 'bài không thuộc Page đã kết nối → bỏ qua (để cách cũ thử)');
  } finally { global.fetch = realFetch; }
};
