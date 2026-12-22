// 📥 22/12: gợi ý bài mới trên kênh phụ trách của MKT (giả lập tikwm + Facebook)
const S = require('../vps/channelscan.js'), F = require('../vps/fbgraph.js'), mockStore = require('./mockstore');
module.exports = async function (t) {
  const now = Date.now(), H = 3600000;
  const st = mockStore({system: {viewsOn: true}, users: {
      u1: {name: 'Thu Huyền', role: 'mkt', assignedSources: ['Bình Xưởng Sỉ 1x', 'Trùm Sỉ Ba Vì']},
      u2: {name: 'Đạt', role: 'mkt', ttChannels: ['@thaoxuongsi']},
      u3: {name: 'Nghỉ', role: 'mkt', loginBlocked: true, ttChannels: ['x']} },
    mktPosts: {a: {uid: 'u1', date: '2026-12-21', link: 'https://www.tiktok.com/@binhxuongsi1.x/video/7000000000000000001?x=1'}}});
  S._test._setStore(st);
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
    return {ok: false, status: 404, json: async () => ({})}; };
  F._test._set([], []); // chưa có Page FB nào
  try {
    await S.tick();
    const s1 = st.get('mktPostSuggest/u1') || {}, s2 = st.get('mktPostSuggest/u2') || {};
    const v1 = Object.values(s1), v2 = Object.values(s2);
    t.ok(v1.length === 1 && /7000000000000000002/.test(v1[0].link) && v1[0].title === 'Video mới #sile' && v1[0].n === 120 && v1[0].ch === 'tiktok', 'gợi ý đúng video MỚI của kênh, bỏ video đã có trong bảng, video quá cũ và bài ẢNH trượt');
    t.ok(v2.length === 1 && /@thaoxuongsi\/video\/7000000000000000009/.test(v2[0].link), 'kênh TikTok anh nhập tay trong Sửa tài khoản được dùng');
    t.ok(!st.get('mktPostSuggest/u3') && !calls.some(c => /unique_id=x\b|unique_id=x&/.test(c)), 'bạn đã nghỉ việc → không quét');
    const k = Object.keys(s1)[0]; st.set(`mktPostSuggest/u1/${k}`, {dismissed: true}); await S.tick();
    t.ok(st.get(`mktPostSuggest/u1/${k}/dismissed`) === true && Object.keys(st.get('mktPostSuggest/u1')).length === 1, 'bài đã bỏ qua → không gợi ý lại');
    st.set('system/viewsOn', false); const n = calls.length; await S.tick(); t.ok(calls.length === n, 'tắt lấy số liệu (system/viewsOn) → không quét kênh');
  } finally { global.fetch = realFetch; }
};
