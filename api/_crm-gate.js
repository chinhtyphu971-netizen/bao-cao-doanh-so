// 📱 7/12: ĐIỀU KIỆN DÙNG CRM ĐỂ ĐƯỢC QUAY CHUYÊN CẦN — logic DÙNG CHUNG cho máy chủ (lucky-spin) và app (index.html có bản giống hệt)
// Dữ liệu: crmDaily/{YYYY-MM-DD}/{nick} = {crm, phone, pc}  (CRM gửi mỗi đêm cho ngày vừa qua, qua /api/crm-usage)
//          crmNickMap/{nick} = uid (của ai) | '-' (nick chung / không tính)
//          crmCfg/gate = {mode: 'off' | 'show' | 'block', min: 50, minMsgs: 30}
// Cách tính: hôm nay được quay hay không dựa vào % dùng CRM của NGÀY LÀM VIỆC GẦN NHẤT TRƯỚC HÔM NAY có ≥ minMsgs tin
//   % = tổng tin CRM ÷ (CRM + điện thoại + Zalo PC) của MỌI nick thuộc người đó (cộng dồn rồi mới chia)
//   Không khoá khi: chưa có số, số liệu cũ (CRM chưa gửi số của hôm qua), không có ngày nào đủ tin trong 7 ngày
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
  for(let i = dates.length - 1, lim = 0; i >= 0 && lim < 7; i--, lim++){
    const day = daily[dates[i]] || {}; let crm = 0, tot = 0;
    nicks.forEach(k => { const x = day[k]; if(!x) return; const c = Number(x.crm) || 0; crm += c; tot += c + (Number(x.phone) || 0) + (Number(x.pc) || 0) + (Number(x.unk) || 0); });
    if(tot >= minMsgs){ out.pct = Math.round(crm * 100 / tot); out.n = tot; out.crm = crm; out.date = dates[i]; break; }
  }
  out.block = mode === 'block' && !out.stale && out.pct != null && out.pct < min;
  return out;
}
async function crmCheck(D, uid, role, today){
  if(!CRM_ROLES.includes(role)) return null;
  const cfg = (await D.ref('crmCfg/gate').once('value')).val() || {};
  if((cfg.mode || 'show') !== 'block') return null;
  const [daily, map] = await Promise.all([D.ref('crmDaily').orderByKey().limitToLast(8).once('value'), D.ref('crmNickMap').once('value')]);
  return crmEval(daily.val() || {}, map.val() || {}, cfg, uid, today);
}
module.exports = {CRM_ROLES, nickKey, prevDay, crmEval, crmCheck};
