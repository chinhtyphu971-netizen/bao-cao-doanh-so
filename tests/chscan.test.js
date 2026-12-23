// 📥 22/12: gợi ý bài mới trên kênh phụ trách của MKT (giả lập tikwm + Facebook)
const S = require('../vps/channelscan.js'), F = require('../vps/fbgraph.js'), mockStore = require('./mockstore');
module.exports = async function (t) {
  const now = Date.now(), H = 3600000;
  const st = mockStore({system: {viewsOn: true, ttScanOn: true}, users: {
      u1: {name: 'Thu Huyền', role: 'mkt', assignedSources: {0: 'Bình Xưởng Sỉ 1x', 1: 'Trùm Sỉ Ba Vì'}},
      u2: {name: 'Đạt', role: 'mkt', ttChannels: ['@thaoxuongsi']},
      u3: {name: 'Nghỉ', role: 'mkt', loginBlocked: true, ttChannels: ['x']} },
    mktPosts: {a: {uid: 'u1', date: '2026-12-21', link: 'https://www.tiktok.com/@binhxuongsi1.x/video/7000000000000000001?x=1'}}});
  S._test._setStore(st);
  { const pages = ['Xưởng May Bảo Ngọc', 'Cường Sỉ Đồ Nữ', 'Bình Xưởng Sỉ 1x', 'Xưởng Chốt Xuyên Đêm'];
    const u = {id: 'u9', assignedSources: {0: 'cường sỉ đồ  nữ', 1: 'XM Bảo Ngọc'}, fbPages: ['xuong may bao ngoc']};
    const posts = [{uid: 'u9', views: {ch: 'facebook', page: 'Xưởng Chốt Xuyên Đêm'}}, {uid: 'khác', views: {ch: 'facebook', page: 'Bình Xưởng Sỉ 1x'}}];
    const L = S._test.fbPagesOf(u, posts, pages).sort();
    t.eq(L, ['Cường Sỉ Đồ Nữ', 'Xưởng Chốt Xuyên Đêm', 'Xưởng May Bảo Ngọc'], 'Trang FB gợi ý: khớp tên lệch dấu/hoa thường, gán tay fbPages, tự học từ bài FB đã báo cáo (không lấy Trang của người khác)'); }

  // trang nhúng TikTok (cách chính): danh sách video + lượt xem; giờ đăng suy ra từ mã video
  { const mkId = ms => ((BigInt(Math.floor(ms / 1000)) << 32n) + 12345n).toString();
    const idNew = mkId(Date.now() - 2 * 3600000), idOld = mkId(Date.now() - 20 * 86400000);
    const state = {source: {data: {'/embed/@abc': {userInfo: {uniqueId: 'abc', nickname: 'Kênh ABC', followerCount: 8767, heartCount: 53600}, videoList: [{id: idOld, desc: 'ghim cũ', playCount: 999, authorUniqueId: 'abc'}, {id: idNew, desc: 'Video mới nhúng #sỉ', originCoverUrl: 'https://c/x.jpg', playCount: 321, authorUniqueId: 'abc'}, {id: mkId(Date.now() - 3600000), desc: 'riêng tư', privateItem: true}]}}}};
    const real = global.fetch; global.fetch = async () => ({ok: true, status: 200, text: async () => '<html><script id="__FRONTITY_CONNECT_STATE__" type="application/json">' + JSON.stringify(state) + '</script></html>'});
    try { const L = await S._test.tiktokEmbed('abc', Date.now() - 3 * 86400000);
      t.ok(L.length === 1 && L[0].title === 'Video mới nhúng #sỉ' && L[0].n === 321 && Math.abs(L[0].postedAt - (Date.now() - 2 * 3600000)) < 2000 && L[0].link === 'https://www.tiktok.com/@abc/video/' + idNew, 'TikTok qua trang nhúng: lấy video mới (bỏ video ghim cũ, video riêng tư), giờ đăng từ mã video');
    { const real2 = global.fetch; global.fetch = async () => ({ok: true, status: 200, text: async () => '<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">' + JSON.stringify({__DEFAULT_SCOPE__: {'webapp.user-detail': {userInfo: {stats: {videoCount: 300, followerCount: 15700, heartCount: 196600}}}}}) + '</script>'});
      try { const pf = await S._test.tiktokProfile('xyz'); t.ok(pf && pf.videos === 300 && pf.followers === 15700, 'số liệu kênh TikTok: tổng số video cả kênh (trang hồ sơ)'); } finally { global.fetch = real2; } }
      t.ok(L.chan && L.chan.key === '@abc' && L.chan.name === 'Kênh ABC' && L.chan.followers === 8767 && L.chan.hearts === 53600 && L.chan.recent.length === 2, 'số liệu kênh TikTok: người theo dõi, tổng thích, video gần nhất (cả video cũ)');
    } finally { global.fetch = real; } }

  t.eq(S._test.ttChannelsOf({id: 'u1'}, Object.values(st.get('mktPosts'))), ['binhxuongsi1.x'], 'chưa nhập kênh TikTok → tự học từ link bạn từng dán');
  const realFetch = global.fetch, calls = [];
  global.fetch = async (u, o) => { const url = String(u) + (o && o.body ? '?' + o.body : ''); calls.push(url);
    const J = o => ({ok: true, status: 200, json: async () => o});
    if (/tikwm\.com\/api\/user\/posts/.test(url)) { const who = new URLSearchParams(url.split('?').slice(1).join('&')).get('unique_id');
      return J({code: 0, data: {videos: [
        {video_id: '7000000000000000001', title: 'đã có trong bảng', create_time: Math.floor((now - 2 * H) / 1000), play_count: 5},
        {video_id: who === 'thaoxuongsi' ? '7000000000000000009' : '7000000000000000002', title: 'Video mới #sile', cover: 'https://c/1.jpg', create_time: Math.floor((now - 3 * H) / 1000), play_count: 120},
        {video_id: '7000000000000000004', title: 'ảnh trượt', images: ['a.jpg'], create_time: Math.floor((now - 1 * H) / 1000), play_count: 3},
        {video_id: '7000000000000000003', title: 'cũ quá', create_time: Math.floor((now - 10 * 86400000) / 1000), play_count: 9}]}}); }
    if (/graph\.facebook\.com\/v21\.0\/P1\/video_reels/.test(url)) return J({data: [{id: '555666777888', description: 'Reel mới #sỉ', picture: 'https://p/r.jpg', created_time: new Date(now - 2 * H).toISOString(), permalink_url: '/reel/555666777888/'}]});
    if (/graph\.facebook\.com/.test(url)) return J({data: []});
    return {ok: false, status: 404, json: async () => ({})}; };
  F._test._set([{id: 'P1', name: 'Bình Xưởng Sỉ 1x', token: 'T'}], []); // Page FB đã kết nối, trùng Nguồn phụ trách của Thu Huyền
  try {
    await S.tick();
    const s1 = st.get('mktPostSuggest/u1') || {}, s2 = st.get('mktPostSuggest/u2') || {};
    const v1 = Object.values(s1).filter(x => x.ch === 'tiktok'), v2 = Object.values(s2), f1 = Object.values(s1).filter(x => x.ch === 'facebook');
    t.ok(f1.length === 1 && f1[0].link === 'https://www.facebook.com/reel/555666777888/' && f1[0].title === 'Reel mới #sỉ' && f1[0].src === 'Bình Xưởng Sỉ 1x', 'Facebook: reels mới trên Page trùng Nguồn phụ trách → gợi ý');
    t.ok(v1.length === 1 && /7000000000000000002/.test(v1[0].link) && v1[0].title === 'Video mới #sile' && v1[0].n === 120 && v1[0].ch === 'tiktok', 'gợi ý đúng video MỚI của kênh, bỏ video đã có trong bảng, video quá cũ và bài ẢNH trượt');
    t.ok(v2.length === 1 && /@thaoxuongsi\/video\/7000000000000000009/.test(v2[0].link), 'kênh TikTok anh nhập tay trong Sửa tài khoản được dùng');
    t.ok(!st.get('mktPostSuggest/u3') && !calls.some(c => /unique_id=x\b|unique_id=x&/.test(c)), 'bạn đã nghỉ việc → không quét');
    const k = Object.keys(s1)[0]; st.set(`mktPostSuggest/u1/${k}`, {dismissed: true}); await S.tick();
    t.ok(st.get(`mktPostSuggest/u1/${k}/dismissed`) === true && Object.keys(st.get('mktPostSuggest/u1')).length === 2, 'bài đã bỏ qua → không gợi ý lại');
    st.set('system/viewsOn', false); const n = calls.length; await S.tick(); t.ok(calls.length === n, 'tắt lấy số liệu (system/viewsOn) → không quét kênh');
  } finally { global.fetch = realFetch; }
};
