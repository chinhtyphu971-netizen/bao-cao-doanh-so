// 🤖 7/12: "MÁY QUẢN LÝ ẢO" — chạy ngay trên VPS, không cần ai mở app Quản lý:
//   · 7:35  tự CHỌN team nhận data (xoay vòng 2 team nghỉ / ngày làm việc) — giống autoRotationEnsure() trong app
//   · đầu ngày: tính PHẠT thiếu báo cáo hôm qua (dataPenalty) + cộng vào nợ (penaltyDebt) — giống penaltyEnsure / penaltyApplyDebt
//   · từ 8:00: tự CHIA DATA chờ (chia đều theo lượt, hạn mức 50, data thưởng vòng quay, cắt lượt phạt, data tràn) — giống runDistribution()
// Viết lại SÁT từng dòng theo index.html (các hàm cùng tên). Dùng chung khoá system/distributionLock với app → không chia trùng.
// Chế độ: autoMgr/mode = 'off' | 'shadow' (chỉ TÍNH + ghi nhật ký autoMgrLog, không đổi dữ liệu) | 'on' (làm thật)
'use strict';
let store = null;
const C = require('./core');
// ⚠️ kho VPS lưu mảng dạng {0:..,1:..} → đọc qua toVal để ra mảng giống Firebase/app (8/12: thiếu bước này → xoay team sai thứ tự)
const G = p => C.toVal(store.get(p));
const st = {mode: 'off', runs: 0, lastRun: 0, lastAssigned: 0, lastErr: null, log: []};
const DAILY_LEAD_CAP = 50, EXTRA_LEAD_CAP = 100 /* 28/12: mốc 2 — data dư sau 50 */, DIST_START_MIN = 8 * 60, ROT_PICK_MIN = 7 * 60 + 35, ROT_OFF_PER_DAY = 2, PENALTY_SKIPS = 5, PENALTY_FROM = '2026-11-26';
const VN = 7 * 3600e3;
const vnNow = () => { const t = new Date(Date.now() + VN); return {d: t.toISOString().slice(0, 10), m: t.getUTCHours() * 60 + t.getUTCMinutes()}; };
const dayShift = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 86400e3).toISOString().slice(0, 10);
const vnMidnight = d => Date.parse(d + 'T00:00:00Z') - VN; // 00:00 giờ VN của ngày d (ms)
const obj = v => (v && typeof v === 'object') ? v : {};
const cp = v => JSON.parse(JSON.stringify(obj(v))); // bản sao — không sửa thẳng cây dữ liệu của store
const list = node => Object.entries(obj(store.get(node))).map(([id, v]) => { const o = Object.assign({id}, obj(v)); if (node !== 'leads') return C.toVal(o) || o; if (o.recalledFrom && typeof o.recalledFrom === 'object') o.recalledFrom = C.toVal(o.recalledFrom); return o; });
function note(msg) { const s = new Date(Date.now() + VN).toISOString().slice(11, 19) + ' ' + msg; st.log.push(s); if (st.log.length > 80) st.log.shift(); console.log('[automgr]', msg); }

// ---------- dữ liệu dùng chung (giống state.* của app) ----------
function snap(today) {
  const users = list('users'), branches = list('branches');
  /* ⚡ 26/12: danh sách khách (44k) chỉ chép ra khi THẬT SỰ cần chia — trước đây mỗi 15 giây chép cả 44k khách (1,2–2,5 giây/lần, ~5–7 giây CPU mỗi phút, cả ban đêm) → máy chủ đứng (sysLagLog: automgr.js:213) */
  let L = null;
  return {today, users, branches, get leads() { return L || (L = list('leads')); }, set leads(v) { L = v; },
    checkins: obj(G('checkins/' + today)), confirms: obj(G('managerConfirms/' + today)),
    rotation: G('dailyRotation/' + today) || null, prio: obj(G('autoMgr/prio/' + today)), perks: cp(G('luckyPerks/' + today)),
    penaltyToday: G('dataPenalty/' + today) || null, skips: cp(G('dataSkips/' + today)),
    debt: cp(G('penaltyDebt')), debtApplied: !!G('penaltyDebtApplied/' + today)};
}
const isLeadEligibleRole = u => (u.role === 'staff' || u.role === 'team_manager') && u.active !== false;
const userInactive = u => !!(u && (u.loginBlocked || u.active === false));
const normalizePhone = p => String(p || '').replace(/\D/g, '').replace(/^0+/, '');
function leadPhone(l) { if (l.raw) { const k = Object.keys(l.raw).find(k => /s[oố]\s*đi[eệ]n\s*tho[aạ]i/i.test(k) || /phone/i.test(k) || /sdt/i.test(k)); if (k) return l.raw[k] || '—'; } return l.phone || '—'; }

// ---------- 🔁 xoay vòng team (autoRotationEnsure / rotSyncManual / rotEffective / rotPrevLoad) ----------
const rotTeams = S => S.branches.filter(b => !b.rotationOff).map(b => b.id);
function rotOrder(S, saved) { const ids = rotTeams(S), o = (saved && Array.isArray(saved.order) ? saved.order : []).filter(id => ids.includes(id)); ids.forEach(id => { if (!o.includes(id)) o.push(id); }); return o; }
function rotOffAt(o, next) { const n = o.length; if (n <= ROT_OFF_PER_DAY) return []; const r = []; for (let i = 0; i < ROT_OFF_PER_DAY; i++) r.push(o[((next || 0) + i) % n]); return r; }
function rotNextFromOff(o, off) { const n = o.length, idx = (off || []).map(id => o.indexOf(id)).filter(i => i >= 0); if (!n || !idx.length) return null; const tail = idx.find(i => !idx.includes((i + 1) % n)); return ((tail === undefined ? Math.max(...idx) : tail) + 1) % n; }
function rotPrevDay(today) { for (let k = 1; k <= 10; k++) { const d = dayShift(today, -k), v = G('dailyRotation/' + d); if (v && Array.isArray(v.branchIds) && v.branchIds.length) return {d, ids: v.branchIds}; } return null; }
function rotEffective(S, c) { c = c || {}; const o = rotOrder(S, c), p = rotPrevDay(S.today); if (p && p.d > (c.lastDate || '') && p.d < S.today) { const off = o.filter(id => !p.ids.includes(id)), nx = rotNextFromOff(o, off); if (nx !== null) return Object.assign({}, c, {order: o, next: nx, lastDate: p.d, lastOff: off, healed: true}); } return c; }
function rotationEnsure(S, m, apply) {
  const today = S.today, rot = S.rotation;
  if (rot && !rot.auto) { // Quản lý lưu tay team hôm nay → vẫn ghi lượt xoay (rotSyncManual)
    const cur = obj(G('dataRotAuto')); if (cur.lastDate === today) return null;
    const o = rotOrder(S, cur), n = o.length; if (!n) return null;
    const off = o.filter(id => !(rot.branchIds || []).includes(id)), idx = off.map(id => o.indexOf(id)).filter(i => i >= 0);
    const tail = idx.find(i => !idx.includes((i + 1) % n)), next = idx.length ? ((tail === undefined ? Math.max(...idx) : tail) + 1) % n : (Number(cur.next) || 0) % n;
    const v = {order: o, next, lastDate: today, lastOff: off, manual: true};
    if (apply) store.set('dataRotAuto', v, 'automgr');
    return {kind: 'manualSync', off};
  }
  if (rot || m < ROT_PICK_MIN || m >= DIST_START_MIN + 60 || !rotTeams(S).length) return null;
  if (require('./attauto')._test.attOffSun(obj(store.get('goalSettings/sundays')), today)) return null; // 📅 13/12: Chủ nhật nghỉ chung → KHÔNG xoay (có người ghé điểm danh cũng không mất lượt team)
  if (!S.users.some(u => isLeadEligibleRole(u) && !u.loginBlocked && (S.checkins[u.id] || S.confirms[u.id]))) return null; // 🏖️ ngày nghỉ: chưa ai điểm danh → không xoay
  const cur = rotEffective(S, obj(G('dataRotAuto'))); if (cur.lastDate === today) return null;
  const o = rotOrder(S, cur), next = (Number(cur.next) || 0) % Math.max(1, o.length), off = rotOffAt(o, next);
  const r = {branchIds: o.filter(id => !off.includes(id)), off, computedAt: Date.now(), setBy: '🔁 Tự xoay vòng', auto: true, by: 'vps'};
  if (apply) { store.set('dataRotAuto', {order: o, next: (next + ROT_OFF_PER_DAY) % Math.max(1, o.length), lastDate: today, lastOff: off}, 'automgr'); store.set('dailyRotation/' + today, r, 'automgr'); S.rotation = r; }
  return {kind: 'auto', on: r.branchIds, off};
}

// ---------- ✂️ phạt thiếu báo cáo (penaltyCompute / penaltyEnsure / penaltyApplyDebt) ----------
function penaltyCompute(S, day) {
  const dayEnd = vnMidnight(dayShift(day, 1)), branches = {}, passUsed = [];
  if (day < PENALTY_FROM) return {branches, passUsed};
  const rep = {}; Object.values(obj(store.get('reports'))).forEach(r => { if (r && r.date === day && r.userId) rep[r.userId] = rep[r.userId] || r; });
  const subTs = r => Number(r && (r.submittedAt || r.createdAt || r.updatedAt)) || 0;
  S.users.forEach(u => {
    if (!(u.role === 'staff' || u.role === 'team_manager') || !u.branchId) return;
    if (userInactive(u) || u.noReport) return;
    if (u.createdAt && Number(u.createdAt) >= dayEnd) return;
    const r = rep[u.id]; if (r && !(subTs(r) && subTs(r) >= vnMidnight(dayShift(r.date, 1)))) return;
    (branches[u.branchId] = branches[u.branchId] || {missing: []}).missing.push({id: u.id, name: u.name || ''});
  });
  const passes = obj(G('penaltyPasses')), left = {}; S.users.forEach(u => { const n = Number(passes[u.id]) || 0; if (n > 0) left[u.id] = n; });
  Object.entries(branches).forEach(([bid, b]) => {
    const holders = S.users.filter(u => u.branchId === bid && left[u.id] > 0 && (u.role === 'staff' || u.role === 'team_manager'));
    const lateIds = new Set(b.missing.map(x => x.id));
    b.missing = b.missing.filter(x => { let h = left[x.id] > 0 ? S.users.find(u => u.id === x.id) : null;
      if (!h) h = holders.find(u => left[u.id] > 0 && !lateIds.has(u.id)) || holders.find(u => left[u.id] > 0);
      if (!h) return true; left[h.id]--; passUsed.push({id: h.id, name: h.name || '', for: x.id, forName: x.name || ''}); return false; });
    if (!b.missing.length) delete branches[bid]; });
  return {branches, passUsed};
}
function penaltyEnsure(S, apply) {
  if (S.penaltyToday) return null; const y = dayShift(S.today, -1), {branches, passUsed} = penaltyCompute(S, y);
  const v = {for: y, at: Date.now(), by: '🤖 Máy chủ', branches, passUsed: passUsed.length ? passUsed : null};
  if (apply) { const up = {['dataPenalty/' + S.today]: v}; passUsed.forEach(x => { up['penaltyPasses/' + x.id] = Math.max(0, (Number(G('penaltyPasses/' + x.id)) || 0) - 1); }); store.update('/', up, 'automgr'); S.penaltyToday = v; }
  return {for: y, teams: Object.fromEntries(Object.entries(branches).map(([b, x]) => [b, x.missing.map(m => m.name)])), passUsed: passUsed.length};
}
const penaltyMembers = (S, bid) => S.users.filter(u => u.branchId === bid && isLeadEligibleRole(u) && !userInactive(u));
function penaltyApplyDebt(S, apply) {
  const p = S.penaltyToday; if (!p || !p.at || S.debtApplied) return null; let n = 0; const up = {['penaltyDebtApplied/' + S.today]: true};
  Object.entries(obj(p.branches)).forEach(([bid, v]) => { if (!v || !(v.missing || []).length) return; const per = PENALTY_SKIPS * v.missing.length;
    penaltyMembers(S, bid).forEach(u => { const add = Math.max(0, per - (Number(S.skips[u.id]) || 0)); if (!add) return; const c = obj(S.debt[u.id]), lf = Math.max(0, Number(c.left) || 0);
      const nv = {left: lf + add, since: lf > 0 && c.since ? c.since : p.for, last: p.for}; up['penaltyDebt/' + u.id] = nv; S.debt[u.id] = nv; n++; }); });
  if (apply) { store.update('/', up, 'automgr'); S.debtApplied = true; }
  return {people: n};
}
// sau khi cộng nợ: người còn bị cắt = nợ còn lại (penaltyPendingToday = 0)
const penaltySkipLeft = (S, u) => (!u || !isLeadEligibleRole(u)) ? 0 : (S.debtApplied ? Math.max(0, Number(obj(S.debt[u.id]).left) || 0) : 0);

// ---------- 📦 chia data (runDistribution) ----------
function distribute(S, apply) {
  const today = S.today, now0 = Date.now(), lastDataAtSafe = u => { const v = Number(u && u.lastDataAt) || 0; return v > Date.now() + 60000 ? 0 : v; };
  const unassigned = S.leads.filter(l => !l.assignedTo).sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || String(a.id).localeCompare(String(b.id)));
  if (!unassigned.length) return {n: 0};
  const rotation = S.rotation;
  const prioLeft = u => { const p = S.perks[u.id]; return p ? Math.max(0, (Number(p.priorityData) || 0) - (Number(p.prioUsed) || 0)) : 0; };
  const prioOk = u => prioLeft(u) > 0 && isLeadEligibleRole(u) && !u.loginBlocked && u.active !== false && (S.checkins[u.id] || S.confirms[u.id]);
  const prioAvail = () => Object.keys(S.perks).length > 0 && S.users.some(prioOk);
  if (!rotation && !prioAvail()) return {n: 0, why: 'chưa có team hôm nay'};
  const up = {}, out = [];
  // fixFutureLastDataAt
  S.users.forEach(u => { if (Number(u.lastDataAt) > now0 + 60000) { u.lastDataAt = 0; up['users/' + u.id + '/lastDataAt'] = 0; } });
  // đếm đã nhận hôm nay + chỉ mục SĐT → ai từng nhận (priorAssigneesForPhone)
  const recv = {}, byPhone = {};
  S.leads.forEach(l => { if (l.assignedTo && l.distributedDate === today && !l.luckyPrio && !l.handedFrom && !l.recareDirect) recv[l.assignedTo] = (recv[l.assignedTo] || 0) + 1;
    if (l.assignedTo) { const pn = normalizePhone(leadPhone(l)); if (pn) (byPhone[pn] = byPhone[pn] || new Set()).add(l.assignedTo); } });
  const countOf = id => recv[id] || 0, eligible = u => !!S.confirms[u.id];
  const buildLeadPool = ids => S.users.filter(u => isLeadEligibleRole(u) && !u.loginBlocked && ids.includes(u.branchId) && eligible(u) && countOf(u.id) < DAILY_LEAD_CAP).sort((a, b) => lastDataAtSafe(a) - lastDataAtSafe(b));
  const buildAdminPool = () => S.users.filter(u => (u.role === 'general_manager' || u.role === 'data_manager') && u.active !== false && !u.loginBlocked && eligible(u) && countOf(u.id) < DAILY_LEAD_CAP);
  const rotIds = rotation ? (rotation.branchIds || []) : [];
  let pool = rotation ? buildLeadPool(rotIds).concat(buildAdminPool()) : [];
  const otherIds = rotation ? S.branches.map(b => b.id).filter(id => !rotIds.includes(id)) : [];
  let overflowPool = null, cleanPool = null; // cleanPool: người đi làm của team KHÔNG bị phạt (không được chia hôm nay)
  const sortPool = arr => arr.sort((a, b) => lastDataAtSafe(a) - lastDataAtSafe(b));
  sortPool(pool);
  let spillMerged = false, extraPool = null, extra2Pool = null, extra3Pool = null;
  const sortExtra = arr => arr.sort((a, b) => countOf(a.id) - countOf(b.id) || lastDataAtSafe(a) - lastDataAtSafe(b));
  const spillCheck = () => { if (spillMerged || !rotation) return;
    const conf = S.users.filter(u => isLeadEligibleRole(u) && !u.loginBlocked && rotIds.includes(u.branchId) && eligible(u));
    const capped = conf.filter(u => countOf(u.id) >= DAILY_LEAD_CAP).length;
    if (!conf.length || capped * 2 < conf.length) return;
    spillMerged = true; if (overflowPool === null) overflowPool = buildLeadPool(otherIds);
    pool = pool.concat(overflowPool.filter(p => !pool.includes(p))); overflowPool = pool; sortPool(pool); };
  spillCheck();
  /* 28/12 (anh Thiện): ƯU TIÊN theo ngày — autoMgr/prio/{ngày} = {uids:[...], cap:100}: những người này (đã được xác nhận nhận data) nhận TRƯỚC mọi người, ai ít hơn trước, tới đủ cap;
     đủ rồi thì về chia chung như thường (và được tính vào lượt chia đều toàn bộ khi mọi người đã đủ 100). */
  const prioIds = Array.isArray(obj(S.prio).uids) ? S.prio.uids.map(String) : [], prioCap = Number(obj(S.prio).cap) || 0;
  const prioPool = prioIds.length && prioCap ? S.users.filter(u => prioIds.includes(u.id) && !u.loginBlocked && u.active !== false && eligible(u) && countOf(u.id) < prioCap) : [];
  sortExtra(prioPool);
  let tick = 0; const stamp = () => now0 + (tick++); // mỗi lượt 1 mốc giờ khác nhau (giữ đúng thứ tự hàng chờ)
  for (const lead of unassigned) {
    spillCheck();
    if (pool.length === 0) { if (overflowPool === null) { overflowPool = buildLeadPool(otherIds); sortPool(overflowPool); } pool = overflowPool; }
    /* 24/12: mọi người (mọi team) đã đủ 50 → data dư chia ĐỀU tiếp cho người đã điểm danh của team được chia hôm nay (vượt 50, ai ít hơn nhận trước) */
    /* 28/12 (anh Thiện): data dư sau 50 → 2 team được nhận chia tiếp tới 100/người; khi 2 team đó đều đủ 100 → mới chia sang các team còn lại (người đã được xác nhận nhận data) tới 100;
       ai cũng đủ 100 → chia đều cho tất cả (ai ít hơn nhận trước). */
    const extraOf = ids => S.users.filter(u => isLeadEligibleRole(u) && !u.loginBlocked && ids.includes(u.branchId) && eligible(u));
    if (pool.length === 0 && rotation) { if (extraPool === null) { extraPool = extraOf(rotIds).filter(u => countOf(u.id) < EXTRA_LEAD_CAP); sortExtra(extraPool); } pool = extraPool; }
    if (pool.length === 0 && rotation) { if (extra2Pool === null) { extra2Pool = extraOf(otherIds).filter(u => countOf(u.id) < EXTRA_LEAD_CAP); sortExtra(extra2Pool); } pool = extra2Pool; }
    if (pool.length === 0 && rotation) { if (extra3Pool === null) { extra3Pool = extraOf(rotIds.concat(otherIds)).concat(S.users.filter(u => prioIds.includes(u.id) && !u.loginBlocked && u.active !== false && eligible(u) && !rotIds.concat(otherIds).includes(u.branchId))); sortExtra(extra3Pool); } pool = extra3Pool; }
    if (pool.length === 0 && !prioAvail() && !prioPool.length) break;
    const pn = normalizePhone(leadPhone(lead)), prior = new Set(Array.isArray(lead.recalledFrom) ? lead.recalledFrom : []); if (pn && byPhone[pn]) byPhone[pn].forEach(id => prior.add(id));
    for (let j = prioPool.length - 1; j >= 0; j--) if (countOf(prioPool[j].id) >= prioCap) prioPool.splice(j, 1); sortExtra(prioPool);
    let usePrio = prioPool.some(p => !prior.has(p.id)), cur = usePrio ? prioPool : pool;
    let personIndex = cur.findIndex(p => !prior.has(p.id));
    let person = cur[personIndex], src = cur, isPrio = false;
    /* 28/12 (anh Thiện): TUYỆT ĐỐI không chia trùng — cả hàng chờ đều từng nhận số này → tìm bạn khác đã được xác nhận nhận data hôm nay mà CHƯA từng nhận (ai ít data hơn trước);
       không còn ai → số này để chờ (không chia trùng). */
    if (personIndex === -1) { const alt = S.users.filter(u => isLeadEligibleRole(u) && !u.loginBlocked && eligible(u) && !prior.has(u.id)).sort((a, b) => countOf(a.id) - countOf(b.id) || lastDataAtSafe(a) - lastDataAtSafe(b))[0];
      person = alt; src = []; if (alt) out.push({noDupAlt: alt.name}); }
    if (Object.keys(S.perks).length) { const lp = S.users.filter(prioOk).find(p => !prior.has(p.id));
      if (lp) { person = lp; src = pool; isPrio = true; const p = S.perks[lp.id] = Object.assign({}, S.perks[lp.id]); p.prioUsed = (Number(p.prioUsed) || 0) + 1; up[`luckyPerks/${today}/${lp.id}/prioUsed`] = p.prioUsed; } }
    if (!person) continue;
    if (!isPrio && src !== prioPool && penaltySkipLeft(S, person) > 0) {
      const pick = arr => arr.find(p => penaltySkipLeft(S, p) === 0 && !prior.has(p.id)) || arr.find(p => penaltySkipLeft(S, p) === 0);
      let alt = pick(pool), altSrc = pool;
      // 14/12: CẢ 2 team được chia đều đang bị phạt (không còn ai sạch nợ) → đẩy lượt sang team KHÔNG bị phạt (team đó không ai nợ, người đã đi làm)
      if (!alt) { if (cleanPool === null) { const okIds = otherIds.filter(bid => { const M = penaltyMembers(S, bid); return M.length && M.every(m => penaltySkipLeft(S, m) === 0); }); cleanPool = buildLeadPool(okIds); sortPool(cleanPool); }
        const c = pick(cleanPool); if (c) { alt = c; altSrc = cleanPool; } }
      // 12/12: không chuyển sang team không được chia (trừ trường hợp 14/12 ở trên: team đó KHÔNG bị phạt)
      if (!alt) { const myLeft = penaltySkipLeft(S, person); let best = null;
        [[pool, pool]].forEach(([arr, from]) => arr.forEach(p => { if (p === person) return; const l = penaltySkipLeft(S, p), pr = prior.has(p.id);
          if (l < myLeft && (!best || l < best.l || (l === best.l && best.pr && !pr))) best = {p, l, pr, from}; }));
        if (best) { alt = best.p; altSrc = best.from; } }
      if (alt) { // penaltyRecordSkip(person) — đã cộng nợ → trừ nợ 1 + ghi dataSkips
        const n = (Number(S.skips[person.id]) || 0) + 1; S.skips[person.id] = n; up[`dataSkips/${today}/${person.id}`] = n;
        const d = S.debt[person.id] = Object.assign({}, S.debt[person.id]); d.left = Math.max(0, (Number(d.left) || 0) - 1); up[`penaltyDebt/${person.id}/left`] = d.left;
        person.lastDataAt = stamp(); up['users/' + person.id + '/lastDataAt'] = person.lastDataAt; sortPool(pool);
        out.push({skip: person.name}); person = alt; src = altSrc; personIndex = src.indexOf(alt); }
    }
    const at = stamp();
    up['leads/' + lead.id + '/assignedTo'] = person.id; up['leads/' + lead.id + '/assignedToName'] = person.name || ''; up['leads/' + lead.id + '/assignedAt'] = at;
    up['leads/' + lead.id + '/distributedDate'] = today; if (pn) up['leads/' + lead.id + '/phoneNorm'] = pn; if (isPrio) up['leads/' + lead.id + '/luckyPrio'] = true;
    up['leads/' + lead.id + '/_u'] = at; up['leads/' + lead.id + '/distBy'] = 'vps';
    lead.assignedTo = person.id; if (pn) (byPhone[pn] = byPhone[pn] || new Set()).add(person.id);
    out.push({lead: lead.id, to: person.name, prio: isPrio || undefined});
    if (isPrio) continue;
    recv[person.id] = countOf(person.id) + 1; person.lastDataAt = at; up['users/' + person.id + '/lastDataAt'] = at;
    personIndex = src.indexOf(person); if (personIndex >= 0) src.splice(personIndex, 1);
    if (src === prioPool) { if (recv[person.id] < prioCap) { src.push(person); sortExtra(src); } }
    else if (src === extraPool || src === extra2Pool) { if (recv[person.id] < EXTRA_LEAD_CAP) { src.push(person); sortExtra(src); } }
    else if (src === extra3Pool) { src.push(person); sortExtra(src); } else if (recv[person.id] < DAILY_LEAD_CAP) { src.push(person); sortPool(src); }
  }
  const n = out.filter(x => x.lead).length;
  if (apply && Object.keys(up).length) store.update('/', up, 'automgr');
  return {n, out};
}

// ---------- vòng chạy ----------
let lastLogKey = '';
function tick() {
  try {
    const cfg = obj(G('autoMgr')), mode = cfg.mode === 'on' || cfg.mode === 'shadow' ? cfg.mode : 'off'; st.mode = mode; if (mode === 'off') return;
    const {d: today, m} = vnNow(), apply = mode === 'on', S = snap(today), log = {};
    const pe = penaltyEnsure(S, apply); if (pe) log.penalty = pe;
    const pd = penaltyApplyDebt(S, apply); if (pd) log.debt = pd;
    const ro = rotationEnsure(S, m, apply); if (ro) log.rotation = ro;
    // chạy thử: tính trước lúc 7:59 (app chia ngay 8:00:0x nên nếu đợi 8:00 máy không còn data chờ để so)
    if (m >= DIST_START_MIN - (apply ? 0 : 1)) {
      // 🔒 10/12: khoá chung với app + chờ thêm nếu vừa có máy khác chia (ghi của máy đó có thể chưa về hết) → không chia trùng
      const lock = Number(G('system/distributionLock')) || 0;
      /* ⚡ 26/12: quét thẳng cây dữ liệu (không chép) — vài ms thay vì 1–2 giây */
      const raw = obj(store.get('leads')); let unassigned = false, lastOther = 0;
      for (const k in raw) { const l = raw[k]; if (!l || typeof l !== 'object') continue; if (!l.assignedTo) unassigned = true; else if (l.assignedAt && l.distBy !== 'vps') { const a = Number(l.assignedAt); if (a > lastOther) lastOther = a; } }
      if (Math.abs(Date.now() - lock) >= 8000 && Date.now() - lastOther >= 12000) {
        if (unassigned) { if (apply) store.set('system/distributionLock', Date.now(), 'automgr');
          const r = distribute(S, apply); if (r.n || r.why) log.dist = {n: r.n, why: r.why, list: (r.out || []).slice(0, 400)}; st.lastAssigned = r.n; }
      }
    }
    st.runs++; st.lastRun = Date.now();
    const key = JSON.stringify(log);
    if (Object.keys(log).length && key !== lastLogKey) { lastLogKey = key; note(`${apply ? 'LÀM' : 'THỬ'} ${JSON.stringify(log).slice(0, 300)}`);
      store.set(`autoMgrLog/${today}/${Date.now()}`, Object.assign({mode}, log), 'automgr'); }
  } catch (e) { st.lastErr = String(e && e.stack || e).slice(0, 400); console.error('[automgr]', e); }
}
function init(s) { store = s; setInterval(tick, 15000).unref(); setTimeout(tick, 20000).unref(); }
const status = () => Object.assign({}, st, {log: st.log.slice(-20)});
module.exports = {init, status, tick, _test: {distribute, rotationEnsure, penaltyCompute, snap: d => snap(d), _setStore: x => { store = x; }}};
