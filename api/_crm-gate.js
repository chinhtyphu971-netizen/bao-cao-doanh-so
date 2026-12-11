// 📱 7/12: ĐIỀU KIỆN DÙNG CRM ĐỂ ĐƯỢC QUAY CHUYÊN CẦN — logic DÙNG CHUNG cho máy chủ (lucky-spin) và app (index.html có bản giống hệt)
// Dữ liệu: crmDaily/{YYYY-MM-DD}/{nick} = {crm, phone, pc}  (CRM gửi mỗi đêm cho ngày vừa qua, qua /api/crm-usage)
//          crmNickMap/{nick} = uid (của ai) | '-' (nick chung / không tính)
//          crmCfg/gate = {mode: 'off' | 'show' | 'block', min: 50, minMsgs: 30}
// Cách tính: hôm nay được quay hay không dựa vào % dùng CRM của NGÀY LÀM VIỆC GẦN NHẤT TRƯỚC HÔM NAY có ≥ minMsgs tin
//   % = tổng tin CRM ÷ (CRM + điện thoại + Zalo PC) của MỌI nick thuộc người đó (cộng dồn rồi mới chia)
//   Không khoá khi: chưa có số, số liệu cũ (CRM chưa gửi số của hôm qua), không có ngày nào đủ tin trong 7 ngày
const AVG_DAYS = 3; // số ngày làm việc lấy trung bình
const CRM_ROLES = ['staff', 'team_manager']; // chỉ Sale (MKT, quản lý chung không xét)
function nickKey(s){ return String(s || '').trim().toLowerCase().replace(/[.#$\[\]\/]/g, '_').slice(0, 80) || '_'; }
function prevDay(d){ const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); }
function crmEval(daily, map, cfg, uid, today){
  cfg = cfg || {}; const mode = cfg.mode || 'show', min = Number(cfg.min) || 50, minMsgs = Number(cfg.minMsgs) || 30;
  const out = {mode, min, minMsgs, pct: null, n: 0, crm: 0, date: null, stale: false, block: false};
  if(mode === 'off') return out;
  const dates = Object.keys(daily || {}).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d < today).sort();
  if(!dates.length){ out.stale = true; return out; }
  out.stale = dates[dates.length - 1] < prevDay(today); // đêm qua CRM chưa gửi số
  const nicks = Object.keys(map || {}).filter(k => map[k] === uid);
  // 📊 11/12: TRUNG BÌNH 3 ngày làm việc gần nhất (mỗi ngày ≥ minMsgs tin, tìm trong 10 ngày) — trung bình % của từng ngày (mỗi ngày nặng như nhau)
  let crm = 0, tot = 0, sumPct = 0; out.days = [];
  for(let i = dates.length - 1, lim = 0; i >= 0 && lim < 10 && out.days.length < AVG_DAYS; i--, lim++){
    const day = daily[dates[i]] || {}; let c1 = 0, t1 = 0;
    nicks.forEach(k => { const x = day[k]; if(!x) return; const c = Number(x.crm) || 0; c1 += c; t1 += c + (Number(x.phone) || 0) + (Number(x.pc) || 0) + (Number(x.unk) || 0); });
    if(t1 < minMsgs) continue;
    out.days.push(dates[i]); crm += c1; tot += t1; sumPct += c1 * 100 / t1;
  }
  if(out.days.length){ out.pct = Math.round(sumPct / out.days.length); /* TB % từng ngày */ out.n = tot; out.crm = crm; out.date = out.days[0]; }
  out.block = mode === 'block' && !out.stale && out.pct != null && out.pct < min;
  return out;
}
async function crmCheck(D, uid, role, today){
  if(!CRM_ROLES.includes(role)) return null;
  const cfg = (await D.ref('crmCfg/gate').once('value')).val() || {};
  if((cfg.mode || 'show') !== 'block') return null;
  const [daily, map] = await Promise.all([D.ref('crmDaily').orderByKey().limitToLast(12).once('value'), D.ref('crmNickMap').once('value')]);
  return crmEval(daily.val() || {}, map.val() || {}, cfg, uid, today);
}
module.exports = {CRM_ROLES, nickKey, prevDay, crmEval, crmCheck};
