// ⏰ 13/12: TỰ TÍNH CHUYÊN CẦN trên VPS (trước đây chỉ chạy trong app trên máy Quản lý chung / Quản lý data → máy mở app bản cũ tính theo luật cũ,
//   không ai mở app thì không tính). Viết lại SÁT theo index.html: attSplit, attCalc, attPts, attApply (các hàm cùng tên).
// Chế độ: attAuto/mode = 'off' | 'shadow' (chỉ TÍNH + ghi nhật ký attAutoLog, không đổi dữ liệu) | 'on' (làm thật — app thôi tự tính)
// Mỗi 10 phút 1 lần (giống attAutoTick của app). Dùng chung khoá attAutoLock với app → không tính trùng.
'use strict';
let store = null;
const C = require('./core');
const G = p => C.toVal(store.get(p));
const obj = v => (v && typeof v === 'object') ? v : {};
const VN = 7 * 3600e3;
const vnNow = () => { const t = new Date(Date.now() + VN); return {d: t.toISOString().slice(0, 10), h: t.getUTCHours()}; };
const st = {mode: 'off', runs: 0, lastRun: 0, lastApplied: 0, lastErr: null, log: []};
function note(msg) { const s = new Date(Date.now() + VN).toISOString().slice(11, 19) + ' ' + msg; st.log.push(s); if (st.log.length > 80) st.log.shift(); console.log('[attauto]', msg); }

// ---------- hằng số / hàm giống app ----------
const ATT_VIP_STREAK = 6, ATT_FROM = '2026-12-01', ATT_ROLES = ['staff', 'team_manager', 'mkt', 'mkt_manager', 'general_manager'];
const ATT_DUTY_EARLY = 15, ATT_ZLINK_FROM = '2026-12-05';
/* 🗓️ 30/12 (anh Thiện): XIN NGHỈ — đơn leaveReq/{id} = {uid, date, part:'full'|'am'|'pm', status}. Nghỉ ĐÃ DUYỆT: không công nhưng KHÔNG trừ lượt, không đứt chuỗi.
   Nghỉ KHÔNG được duyệt (không có đơn / bị từ chối): −3 lượt quay chuyên cần (1 lần / ngày). Áp từ LEAVE_FROM. */
const LEAVE_FROM = '2027-01-01', LEAVE_PEN = 3;
const ATT_NOON = 12 * 60 + 30, ATT_PM_END = 16 * 60, ATT_DUP_MIN = 60, ATT_AO_FROM = 11 * 60, ATT_PO_FROM = 16 * 60 + 30; // 14/12: từ 11:00 / 16:30 luôn là RA
const LUCKY_DEFAULT_ATT = {enabled: false, inTime: '08:00', outNoon: '11:30', inNoon: '13:30', outTime: '17:00', grace: 0, maxNeg: 3};
const ATT_VKEY = {am: 'am', ao: 'amOut', pm: 'pm', po: 'pmOut'}, ATT_ORD = {am: 0, duty: 0.5, ao: 1, pm: 2, po: 3};
function attMin(t) { const a = String(t).split(':'); return Number(a[0]) * 60 + Number(a[1]); }
function attSplit(list) { const P = Array.from(new Set(list.filter(Boolean))).sort((x, y) => attMin(x) - attMin(y)), mn = P.map(attMin);
  let amI = mn.findIndex(x => x < ATT_NOON); const pmI = mn.findIndex(x => x >= ATT_NOON && x < ATT_PM_END);
  if (amI >= 0 && mn.filter(x => x < ATT_NOON).length === 1 && mn[amI] >= 10 * 60) amI = -1;
  const am = amI >= 0 ? P[amI] : null, pm = pmI >= 0 ? P[pmI] : null;
  const amOut = (() => { for (let i = mn.length - 1; i >= 0; i--) if (mn[i] < ATT_NOON && i !== amI && !(amI >= 0 && mn[i] - mn[amI] < ATT_DUP_MIN && mn[i] < ATT_AO_FROM)) return P[i]; return null; })();
  const pmOut = (() => { for (let i = mn.length - 1; i >= 0; i--) if (mn[i] >= ATT_NOON && i !== pmI && !(pmI >= 0 && mn[i] - mn[pmI] < ATT_DUP_MIN && mn[i] < ATT_PO_FROM)) return P[i]; return null; })();
  return {am, amOut, pm, pmOut}; }
const dow = d => new Date(d + 'T00:00:00Z').getUTCDay();
const dayShift = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 86400e3).toISOString().slice(0, 10);
function attWeekKey(d) { return dayShift(d, -((dow(d) + 6) % 7)); }
function attTeamKey(u) { return u ? (u.branchId ? 'b:' + u.branchId : (u.mktBranchId ? 'm:' + u.mktBranchId : '')) : ''; }
function attOutLim(c) { return {ao: attMin(c.outNoon || '11:30'), po: attMin(c.outTime || '17:00')}; }
function attPickPass(pool, d, ses) { if (!pool) return null; const e = Object.entries(pool).find(([k, p]) => p && p.use === d && !p.used && !p._take && (!p.ses || !ses || p.ses === ses)); if (!e) return null; e[1]._take = 1; return e[0]; }
/* ⏰ 26/12: ĐI MUỘN hoặc VỀ SỚM QUÁ 10 PHÚT (so giờ ca, từ 27/12) → trừ 3 lượt thay vì 2 */
const ATT_LATE_BIG_MIN = 10, ATT_LATE_BIG_PEN = 3, ATT_LATE_BIG_FROM = '2026-12-27';
function attPen(r, c) { if (r.s === 'early' && r.d >= ATT_LATE_BIG_FROM && Number(r.early) > ATT_LATE_BIG_MIN) return ATT_LATE_BIG_PEN; /* 26/12: về sớm quá 10 phút cũng −3 */ if (r.s === 'late' && r.d >= ATT_LATE_BIG_FROM && (r.ses === 'am' || r.ses === 'pm')) { const t = r.v && r.v[r.ses]; c = c || Object.assign({}, LUCKY_DEFAULT_ATT, obj(G('luckyCfgAtt'))); const base = attMin(r.ses === 'am' ? (c.inTime || '07:30') : (c.inNoon || '13:00')); if (t && attMin(t) - base > ATT_LATE_BIG_MIN) return ATT_LATE_BIG_PEN; } return 2; }
function attPts(r, c) { const isIn = r.ses === 'am' || r.ses === 'pm'; if (r.s === 'absent' && r.d >= LEAVE_FROM) return -LEAVE_PEN; return r.s === 'ok' ? (isIn ? 1 : 0) : (['off', 'skip', 'pass', 'absent', 'leave'].includes(r.s) ? 0 : -attPen(r, c)); }

// ---------- 📅 Chủ nhật nghỉ chung (goalSundayMode / goalOffSundays của app) ----------
function shiftMonth(m, k) { let [y, mo] = m.split('-').map(Number); mo += k; while (mo > 12) { mo -= 12; y++; } while (mo < 1) { mo += 12; y--; } return `${y}-${String(mo).padStart(2, '0')}`; }
function sundaysOf(m) { const [y, mo] = m.split('-').map(Number), n = new Date(Date.UTC(y, mo, 0)).getUTCDate(), out = []; for (let d = 1; d <= n; d++) { const ds = `${m}-${String(d).padStart(2, '0')}`; if (dow(ds) === 0) out.push(ds); } return out; }
function sundayMode(cfg, m) { const ok = c => c && (c.mode === '13' || c.mode === '24'); if (ok(cfg[m])) return cfg[m].mode;
  for (let i = 1; i <= 36; i++) { const pc = cfg[shiftMonth(m, -i)]; if (ok(pc)) return (i % 2 === 0) ? pc.mode : (pc.mode === '13' ? '24' : '13'); }
  const [y, mo] = m.split('-').map(Number); return ((y * 12 + mo) % 2 === 0) ? '13' : '24'; }
function attOffSun(cfg, d) { if (!d || dow(d) !== 0) return false; const m = d.slice(0, 7), s = sundaysOf(m); return (sundayMode(cfg, m) === '13' ? [0, 2, 4] : [1, 3]).map(i => s[i]).filter(Boolean).includes(d); }

// ---------- dữ liệu (attLoadPunch + attLoadMeta + state.users của app) ----------
function load() {
  const devOnlyFrom = store.get('attDevOnlyFrom') || null;
  const conf = Object.assign({}, LUCKY_DEFAULT_ATT, obj(G('luckyCfgAtt')));
  const P = obj(store.get('attPunch')), days = {};
  Object.keys(P).filter(d => d >= ATT_ZLINK_FROM).forEach(d => Object.entries(obj(P[d])).forEach(([pk, ts]) => { const id = pk.replace(/^p/, ''), L = Object.keys(obj(ts)).map(t => t.slice(1, 3) + ':' + t.slice(3, 5)); if (!L.length) return; (days[d] = days[d] || {})[id] = attSplit(L); }));
  if (devOnlyFrom) Object.keys(days).forEach(d => { if (d < devOnlyFrom) delete days[d]; });
  const AD = obj(store.get('attDays')), done = {}; Object.keys(AD).filter(d => d >= ATT_FROM).forEach(d => { done[d] = AD[d]; });
  const users = Object.entries(obj(store.get('users'))).map(([id, v]) => Object.assign({id}, obj(v)));
  return {devOnlyFrom, conf, days, map: obj(store.get('attMap')), done, duty: obj(store.get('attDuty')), passes: obj(store.get('earlyPasses')),
    coOff: obj(store.get('attCoOff')), sun: obj(store.get('goalSettings/sundays')), users, leave: leaveMap()};
}
function leaveMap() { const out = {}; Object.values(obj(store.get('leaveReq'))).forEach(r => { if (!r || r.status !== 'approved' || !r.uid || !r.date) return; const cur = (out[r.date] = out[r.date] || {})[r.uid]; out[r.date][r.uid] = (cur && cur !== r.part) || r.part === 'full' ? 'full' : r.part; }); return out; }
function leaveCovers(S, d, uid, ses) { const p = obj(S.leave)[d] && S.leave[d][uid]; if (!p) return false; return p === 'full' || (p === 'am' && (ses === 'am' || ses === 'ao')) || (p === 'pm' && (ses === 'pm' || ses === 'po')); }
function coOf(S, d) { return S.coOff[d] || (attOffSun(S.sun, d) ? {am: true, pm: true, why: 'Chủ nhật nghỉ chung', sun: true} : {}); }

// ---------- attCalc (sát từng dòng app) ----------
function attCalc(S, today, hh) {
  const c = S.conf, g = Number(c.grace) || 0, lim = {am: attMin(c.inTime || '07:30') + g, pm: attMin(c.inNoon || '13:00') + g}, olim = attOutLim(c);
  const rows = [], pools = {};
  Object.keys(S.days).sort().forEach(d => {
    if (d < ATT_FROM || d > today) return;
    const day = S.days[d]; if (!Object.values(day).some(v => v.am || v.amOut || v.pm || v.pmOut)) return;
    const past = d < today, vals = Object.values(day), pmN = vals.filter(v => v.pm).length, pmOutN = vals.filter(v => v.pmOut).length;
    const dayEnd = (past || hh >= 19) && pmOutN >= Math.max(1, Math.ceil(pmN * 0.3));
    Object.entries(day).forEach(([mid, v]) => { const uid = S.map[mid], u = uid && uid !== '-' && S.users.find(x => x.id === uid);
      if (!u || !ATT_ROLES.includes(u.role)) return;
      const prev = obj(S.done[d] && S.done[d][u.id]), off = !(v.am || v.amOut || v.pm || v.pmOut), co = coOf(S, d);
      const stf = ses => { const t = v[ses]; return !t ? (v[ses === 'am' ? 'amOut' : 'pmOut'] ? 'miss' : 'absent') : (attMin(t) <= lim[ses] ? 'ok' : 'late'); };
      if (co.sun) { // 📅 Chủ nhật nghỉ chung: có chấm → −2 (1 lần/ngày) · không ai được công / cộng lượt
        if (prev.amS) { ['am', 'ao', 'pm', 'po'].forEach(ses => { if (prev[ses + 'S']) rows.push({d, ses, mid, u, v, s: prev[ses + 'S'], done: true}); }); return; }
        if (!off) rows.push({d, ses: 'am', mid, u, v, s: 'offpunch', done: false}); return; }
      const pool = pools[u.id] || (pools[u.id] = JSON.parse(JSON.stringify(obj(S.passes[u.id]))));
      const outSt = (ses, key, inKey) => { if (off) return {s: 'off'}; if (!v[inKey] && !v[key]) return {s: 'skip'};
        if (!v[key]) return {s: 'miss'}; const early = olim[ses] - attMin(v[key]); if (early <= 0) return {s: 'ok'};
        const pk = attPickPass(pool, d, ses); return pk ? (Number(pool[pk].min) >= early ? {s: 'pass', early, pass: pk} : {s: 'early', early, pass: pk}) : {s: 'early', early}; };
      let amS = prev.amS || null, amNew = false;
      const aftStarted = !!(v.pm || v.pmOut);
      if (!amS) { if (co.am) amS = 'off'; else if (v.am) amS = stf('am'); else if (past || aftStarted) amS = off ? 'off' : stf('am'); amNew = !!amS; }
      const duty = !!(v.am && S.duty[attWeekKey(d)] && S.duty[attWeekKey(d)] === attTeamKey(u) && attMin(v.am) <= attMin(c.inTime || '07:30') - ATT_DUTY_EARLY);
      if (amNew && amS === 'absent' && leaveCovers(S, d, u.id, 'am')) amS = 'leave';
      if (amS) rows.push({d, ses: 'am', mid, u, v, s: amS, duty, done: !amNew});
      // 🧹 21/12: Quản lý chọn team trực nhật SAU khi buổi sáng đã tính → vẫn cộng bù +1 cho người vào ≤ 07:15 (chỉ HÔM NAY, 1 lần — dutyD đánh dấu)
      if (amS && !amNew && duty && !prev.dutyD && d === today) rows.push({d, ses: 'duty', mid, u, v, s: 'duty', duty: true, done: false});
      if (!amS) return;
      if (prev.aoS) rows.push({d, ses: 'ao', mid, u, v, s: prev.aoS, done: true});
      else if (co.am) rows.push({d, ses: 'ao', mid, u, v, s: 'off', done: false});
      else if (past || aftStarted) { const o = outSt('ao', 'amOut', 'am'); if (['miss', 'early'].includes(o.s) && leaveCovers(S, d, u.id, 'ao')) { o.s = 'leave'; delete o.pass; } rows.push(Object.assign({d, ses: 'ao', mid, u, v, done: false}, o)); }
      if (prev.pmS) rows.push({d, ses: 'pm', mid, u, v, s: prev.pmS, done: true});
      else if (co.pm && (v.pm || past || hh >= 14)) rows.push({d, ses: 'pm', mid, u, v, s: 'off', done: false});
      else if (v.pm || past) { let s0 = off ? 'off' : stf('pm'); if (s0 === 'absent' && leaveCovers(S, d, u.id, 'pm')) s0 = 'leave'; rows.push({d, ses: 'pm', mid, u, v, s: s0, done: false}); }
      if (prev.poS) rows.push({d, ses: 'po', mid, u, v, s: prev.poS, done: true});
      else if (co.pm && (past || hh >= 19)) rows.push({d, ses: 'po', mid, u, v, s: 'off', done: false});
      else if (dayEnd) { const o = outSt('po', 'pmOut', 'pm'); if (['miss', 'early'].includes(o.s) && leaveCovers(S, d, u.id, 'po')) { o.s = 'leave'; delete o.pass; } rows.push(Object.assign({d, ses: 'po', mid, u, v, done: false}, o)); } });
  });
  return rows;
}

// ---------- attApply (sát app) ----------
function attApply(S, todo, apply) {
  const c = S.conf, maxNeg = Number(c.maxNeg) || 0, now = Date.now(), byU = {}, out = [];
  todo.forEach(r => { (byU[r.u.id] = byU[r.u.id] || []).push(r); });
  for (const [uid, L0] of Object.entries(byU)) {
    const L = L0.sort((a, b) => a.d.localeCompare(b.d) || ATT_ORD[a.ses] - ATT_ORD[b.ses]); if (!L.length) continue;
    const uu = S.users.find(x => x.id === uid) || {}, toSale = uu.role !== 'general_manager';
    const cur = Object.assign({}, obj(store.get('attBal/' + uid))); let left = Number(cur.left) || 0, streak = Number(cur.streak) || 0, vip = Number(cur.vip) || 0, gained = 0;
    const left0 = left;
    L.forEach(r => { if (r.ses === 'duty') { left += 1; return; } // chỉ cộng bù trực nhật, không đổi chuỗi
      if (r.s === 'absent') { streak = 0; if (r.d >= LEAVE_FROM && !r.absPaid) { left = Math.max(-maxNeg, left - LEAVE_PEN); r.absPaid = true; } return; } if (['off', 'skip', 'pass', 'leave'].includes(r.s)) return; if (r.duty) left += 1;
      if (r.s === 'ok') { if (r.ses === 'am' || r.ses === 'pm') { left += 1; streak += 1; if (streak >= ATT_VIP_STREAK) { gained += 1; streak = 0; } } }
      else { left = Math.max(-maxNeg, left - attPen(r, c)); streak = 0; } });
    cur.left = left; cur.streak = streak; cur.vip = vip; /* 28/12 (anh Thiện): TẮT HẲN vòng VIP chuyên cần — Quản lý chung không cộng lượt VIP chuyên cần nữa; Sale/MKT vẫn vào vòng VIP của bộ phận mình (luckyBonus) */
    const up = {}; up['attBal/' + uid] = cur;
    if (gained && toSale) up[`luckyBonus/${uid}/left`] = (Number(store.get(`luckyBonus/${uid}/left`)) || 0) + gained;
    L.forEach(r => { const k = `attDays/${r.d}/${uid}/`; if (r.ses === 'duty') { up[k + 'dutyD'] = 1; up[k + 'dutyAt'] = now; return; } up[k + r.ses] = r.v[ATT_VKEY[r.ses]] || null; up[k + r.ses + 'S'] = r.s; up[k + r.ses + 'D'] = attPts(r, c); if (r.duty) up[k + 'dutyD'] = 1; if (r.early) up[k + r.ses + 'E'] = r.early;
      if (r.pass) { up[`earlyPasses/${uid}/${r.pass}/used`] = r.d; up[`earlyPasses/${uid}/${r.pass}/usedAt`] = now; } up[k + 'mid'] = r.mid; up[k + 'at'] = now; up[k + 'by'] = '🤖 VPS'; });
    if (apply) store.update('/', up, 'attauto');
    out.push({u: uu.name || uid, rows: L.map(r => `${r.d.slice(5)} ${r.ses}:${r.s}${r.duty ? '+trực' : ''}`).join(' '), left: `${left0}→${left}`, gained: gained || undefined});
  }
  return out;
}

// ---------- 🔥 15/12: TỰ TRAO lượt "chuỗi 10 ngày làm liên tiếp đủ công" (trước: Quản lý bấm nút) ----------
// Ngày làm chung = ngày (từ STREAK_FROM tới HÔM QUA) có ≥ nửa số người đi làm tháng đó có bản ghi (ngày công ty nghỉ không làm đứt chuỗi).
// Ngày đủ công = có attDays và không buổi nào muộn / quên chấm / về sớm / nghỉ. Cứ đủ 10 ngày → +1 lượt (Sale/MKT: luckyBonus, Quản lý chung: attBal.vip).
// Đã trao ghi ở attStreak/{uid}.n (dùng chung với nút cũ → không trao trùng) · báo người nhận: users/{uid}/streakNotice.
const STREAK_DAYS = 10, STREAK_SPINS = 1, STREAK_FROM = '2026-12-01';
function streakAward(S, today, apply) {
  const AD = obj(store.get('attDays')), days = Object.keys(AD).filter(d => d >= STREAK_FROM && d < today).sort();
  const byMon = {}; days.forEach(d => { const m = d.slice(0, 7); Object.keys(obj(AD[d])).forEach(uid => { (byMon[m] = byMon[m] || new Set()).add(uid); }); });
  const gDays = days.filter(d => Object.keys(obj(AD[d])).length >= ((byMon[d.slice(0, 7)] || new Set()).size) / 2);
  const bad = new Set(['late', 'miss', 'early', 'absent']), done = obj(store.get('attStreak')), out = [], now = Date.now();
  S.users.filter(u => ATT_ROLES.includes(u.role) && !u.loginBlocked).forEach(u => {
    let run = 0, n = 0; gDays.forEach(d => { const r = obj(AD[d])[u.id]; const ok = !!r && !['am', 'ao', 'pm', 'po'].some(k => bad.has(r[k + 'S']));
      if (ok) { run++; if (run >= STREAK_DAYS) { n++; run = 0; } } else run = 0; });
    const got = Number(obj(done[u.id]).n) || 0; if (n <= got) return;
    const add = (n - got) * STREAK_SPINS, gm = u.role === 'general_manager', up = {};
    if (gm) return; /* 28/12: tắt VIP chuyên cần — Quản lý chung không có vòng bộ phận → không trao */
    up[`luckyBonus/${u.id}/left`] = (Number(store.get(`luckyBonus/${u.id}/left`)) || 0) + add;
    up[`attStreak/${u.id}`] = {n, at: now, by: '🤖 VPS', to: gm ? 'attvip' : 'saleBonus', why: `Tổng ${n} chuỗi ${STREAK_DAYS} ngày liên tiếp đủ công (từ ${STREAK_FROM.slice(8)}/${STREAK_FROM.slice(5, 7)}/${STREAK_FROM.slice(0, 4)}) — tự trao`};
    up[`users/${u.id}/streakNotice`] = {at: now, add, n, days: STREAK_DAYS};
    if (apply) store.update('/', up, 'attauto-streak');
    out.push({u: u.name || u.id, n, add});
  });
  return out;
}

// ---------- 🗓️ 30/12: NGHỈ CẢ NGÀY không chấm công ----------
// Ngày làm việc đã qua mà người đang đi làm (có chấm trong 14 ngày trước đó) KHÔNG chấm lần nào: có đơn nghỉ CẢ NGÀY đã duyệt → ghi 'leave' (không trừ);
// không có / bị từ chối → −3 lượt chuyên cần + đứt chuỗi (ghi attDays/{d}/{uid}/absS='absent3'). Duyệt bù sau → trả lại +3. Bỏ qua Chủ nhật / ngày nghỉ chung,
// Quản lý chung, tài khoản bị khoá, và ngày máy chấm công gần như không ai chấm (< 30% người đang đi làm — máy hỏng / mất điện).
function absentDays(S, today, apply) {
  if (today <= LEAVE_FROM) return []; const AD = obj(store.get('attDays')), out = [], now = Date.now(), c = S.conf, maxNeg = Number(c.maxNeg) || 0;
  const uidOfMid = S.map, punched = d => { const set = new Set(); Object.keys(obj(S.days[d])).forEach(mid => { const u = uidOfMid[mid]; if (u && u !== '-') set.add(u); }); return set; };
  const mapped = new Set(Object.values(obj(uidOfMid)).filter(x => x && x !== '-'));
  const pool = S.users.filter(u => ATT_ROLES.includes(u.role) && u.role !== 'general_manager' && !u.loginBlocked && mapped.has(u.id));
  for (let d = LEAVE_FROM; d < today; d = dayShift(d, 1)) {
    const co = coOf(S, d); if (co.sun || (co.am && co.pm)) continue;
    const P = punched(d), recent = new Set(); for (let i = 1; i <= 14; i++) punched(dayShift(d, -i)).forEach(x => recent.add(x));
    const active = pool.filter(u => recent.has(u.id) || P.has(u.id)); if (!active.length || P.size < Math.ceil(active.length * 0.3)) continue;
    active.forEach(u => { if (P.has(u.id)) return; const prev = obj(obj(AD[d])[u.id]), full = obj(S.leave)[d] && S.leave[d][u.id] === 'full', k = `attDays/${d}/${u.id}/`;
      if (prev.absS === 'leave' || (prev.absS === 'absent3' && !full)) return; const up = {};
      const bal = Object.assign({}, obj(store.get('attBal/' + u.id)));
      if (full) { up[k + 'absS'] = 'leave'; up[k + 'absAt'] = now; if (prev.absS === 'absent3') { bal.left = (Number(bal.left) || 0) + LEAVE_PEN; up['attBal/' + u.id] = bal; up[k + 'absRefund'] = LEAVE_PEN; } }
      else { bal.left = Math.max(-maxNeg, (Number(bal.left) || 0) - LEAVE_PEN); bal.streak = 0; up['attBal/' + u.id] = bal; up[k + 'absS'] = 'absent3'; up[k + 'absD'] = -LEAVE_PEN; up[k + 'absAt'] = now; up[k + 'by'] = '🤖 VPS'; }
      if (apply) store.update('/', up, 'attauto-absent'); out.push({d, u: u.name || u.id, s: full ? (prev.absS === 'absent3' ? 'refund' : 'leave') : 'absent3'}); });
  }
  return out;
}

// ---------- 🏆 18/12: THƯỞNG TEAM ĐÚNG GIỜ CẢ TUẦN ----------
// Tuần (thứ 2 → CN) mà cả team KHÔNG AI đi muộn, quên chấm hay về sớm (buổi nào cũng tính) → mỗi người trong team +1 lượt quay VIP (luckyBonus.left — vòng VIP Sale / VIP MKT).
// Chỉ tính người có đi làm trong tuần đó (có bản ghi chấm công) · không tính Quản lý chung · team = Chi nhánh (Sale) hoặc nhóm MKT.
// Trao vào đầu tuần sau (từ thứ 2) · đã trao ghi attTeamWeek/{thứ 2}/{team} → không trao trùng · báo người nhận: users/{uid}/teamWeekNotice.
const TEAM_WEEK_FROM = '2026-12-21'; // tuần đầu tiên xét: 21–27/12 (tuần 14–20/12 team nào cũng đã có người muộn trước khi có luật)
function teamWeekAward(S, today, apply) {
  const wk = dayShift(attWeekKey(today), -7); if (wk < TEAM_WEEK_FROM) return [];
  const days = [0, 1, 2, 3, 4, 5, 6].map(i => dayShift(wk, i)), AD = obj(store.get('attDays')), done = obj(store.get(`attTeamWeek/${wk}`)), out = [], now = Date.now();
  const teams = {};
  S.users.filter(u => ATT_ROLES.includes(u.role) && u.role !== 'general_manager' && !u.loginBlocked).forEach(u => { const k = attTeamKey(u); if (!k) return;
    const rows = days.map(d => obj(AD[d])[u.id]).filter(Boolean); if (!rows.length) return; // không đi làm tuần đó → không tính
    const worked = rows.some(r => ['am', 'pm'].some(x => r[x + 'S'] && !['off', 'skip', 'absent'].includes(r[x + 'S']))); if (!worked) return;
    const late = rows.reduce((a, r) => a + ['am', 'ao', 'pm', 'po'].filter(x => ['late', 'miss', 'early'].includes(r[x + 'S'])).length, 0); // muộn / quên chấm / về sớm
    (teams[k] = teams[k] || []).push({u, late}); });
  Object.entries(teams).forEach(([k, L]) => { const key = k.replace(':', '_'); if (done[key]) return;
    const ok = L.every(x => !x.late), up = {};
    up[`attTeamWeek/${wk}/${key}`] = {ok, at: now, members: L.map(x => x.u.id), late: L.filter(x => x.late).map(x => x.u.id)};
    if (ok) L.forEach(({u}) => { up[`luckyBonus/${u.id}/left`] = (Number(store.get(`luckyBonus/${u.id}/left`)) || 0) + 1; up[`users/${u.id}/teamWeekNotice`] = {at: now, week: wk, n: L.length}; });
    if (apply) store.update('/', up, 'attauto-teamweek');
    out.push({team: k, ok, n: L.length, late: L.filter(x => x.late).map(x => x.u.name || x.u.id)}); });
  return out;
}

// ---------- vòng chạy ----------
let lastKey = '';
function tick(force) {
  try {
    const cfg = obj(store.get('attAuto')), mode = cfg.mode === 'on' || cfg.mode === 'shadow' ? cfg.mode : 'off'; st.mode = mode; if (mode === 'off') return null;
    const {d: today, h} = vnNow(), apply = mode === 'on';
    const S = load(); if (!S.devOnlyFrom || today < S.devOnlyFrom || !S.conf.enabled) return null;
    if (apply) { const lk = obj(store.get('attAutoLock')); if (!force && lk.at && Date.now() - Number(lk.at) < 180000 && lk.by !== '🤖 VPS') return null; store.set('attAutoLock', {at: Date.now(), by: '🤖 VPS'}, 'attauto'); }
    try { const tw = teamWeekAward(S, today, apply); if (tw.length) { note(`${apply ? 'TRAO' : 'THỬ'} team tuần: ${JSON.stringify(tw)}`); store.set(`attAutoLog/${today}/w${Date.now()}`, {mode, teamWeek: tw}, 'attauto'); } } catch (e) { st.lastErr = 'teamweek: ' + String(e).slice(0, 200); }
    try { const sk = streakAward(S, today, apply); if (sk.length) { note(`${apply ? 'TRAO' : 'THỬ TRAO'} chuỗi: ${JSON.stringify(sk)}`); store.set(`attAutoLog/${today}/s${Date.now()}`, {mode, streak: sk}, 'attauto'); } } catch (e) { st.lastErr = 'streak: ' + String(e).slice(0, 200); }
    try { const ab = absentDays(S, today, apply); if (ab.length) { note(`${apply ? 'LÀM' : 'THỬ'} nghỉ không chấm: ${JSON.stringify(ab).slice(0, 300)}`); store.set(`attAutoLog/${today}/a${Date.now()}`, {mode, absent: ab}, 'attauto'); } } catch (e) { st.lastErr = String(e && e.stack || e).slice(0, 400); }
    const todo = attCalc(S, today, h).filter(r => !r.done);
    const out = todo.length ? attApply(S, todo, apply) : [];
    st.runs++; st.lastRun = Date.now(); if (apply) st.lastApplied += out.length;
    const key = JSON.stringify(out);
    if (out.length && (apply || key !== lastKey)) { lastKey = key; note(`${apply ? 'LÀM' : 'THỬ'} ${key.slice(0, 300)}`);
      store.set(`attAutoLog/${today}/${Date.now()}`, {mode, n: out.length, list: out.slice(0, 200)}, 'attauto'); }
    return out;
  } catch (e) { st.lastErr = String(e && e.stack || e).slice(0, 400); console.error('[attauto]', e); return null; }
}
function init(s) { store = s; setInterval(tick, 10 * 60000).unref(); setTimeout(tick, 60000).unref(); }
const status = () => Object.assign({}, st, {log: st.log.slice(-20)});
module.exports = {init, status, tick, _test: {attCalc, attApply, load, absentDays, leaveMap, attSplit, attOffSun, attWeekKey, streakAward, teamWeekAward, _setStore: x => { store = x; }}};
