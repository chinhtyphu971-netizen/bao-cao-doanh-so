'use strict';
// 🎂 25/12: SINH NHẬT NHÂN VIÊN — staffInfo/{uid}.birthday = 'YYYY-MM-DD' (bạn đó tự điền ở "👤 Thông tin của tôi")
//   Đúng ngày sinh nhật (giờ VN, từ 07:00) → tặng 1 lượt quay chuyên cần (attBal/{uid}/left +1), ghi luckyGrantLog, đánh dấu staffBdayGiven/{năm}/{uid} (mỗi năm 1 lần)
//   staffInfo chỉ chính bạn đó + người trong costViewers đọc được (máy chủ chặn), không chép lên Firebase.
let store = null, timer = null;
const obj = v => (v && typeof v === 'object' ? v : {});
const vnNow = () => new Date(Date.now() + 7 * 3600000);
function tick(now) {
  if (!store) return 0;
  const t = now || vnNow(), y = t.getUTCFullYear(), md = String(t.getUTCMonth() + 1).padStart(2, '0') + '-' + String(t.getUTCDate()).padStart(2, '0');
  if (t.getUTCHours() < 7) return 0;
  const info = obj(store.get('staffInfo')), users = obj(store.get('users')), up = {}; let n = 0;
  for (const [uid, v] of Object.entries(info)) {
    const b = String(obj(v).birthday || ''); if (b.slice(5, 10) !== md) continue;
    const u = obj(users[uid]); if (u.loginBlocked || u.active === false) continue;
    if (store.get(`staffBdayGiven/${y}/${uid}`)) continue;
    const left = Number(store.get(`attBal/${uid}/left`)) || 0;
    up[`attBal/${uid}/left`] = left + 1;
    up[`staffBdayGiven/${y}/${uid}`] = Date.now();
    up[`luckyGrantLog/bday_${y}_${uid}`] = {uid, name: u.name || '', pool: 'att', n: 1, at: Date.now(), by: '🤖 VPS', why: '🎂 Quà sinh nhật ' + md.split('-').reverse().join('/')};
    n++;
  }
  if (n) store.update('/', up, 'staffbday');
  return n;
}
module.exports = {
  init(s) { store = s; if (timer) clearInterval(timer); timer = setInterval(() => { try { tick(); } catch (e) { console.error('staffbday', e.message); } }, 10 * 60000); if (timer.unref) timer.unref(); setTimeout(() => { try { tick(); } catch (e) {} }, 30000); },
  _test: {tick, _set: s => { store = s; }}
};
