// POST /api/crm-usage?key=<mã CRM>  — CRM gửi số tin theo từng nick của 1 ngày (mỗi đêm cho ngày vừa qua; gửi lại cùng ngày = ghi đè)
// Body JSON: {"date":"2026-12-07","nicks":[{"nick":"Thà","crm":120,"phone":30,"pc":10}, ...]}
//   (chấp nhận thêm: "zalopc" / "zalo_pc" thay cho "pc"; "dienthoai" thay cho "phone"; hoặc "nicks" là đối tượng {tên nick: {crm, phone, pc}})
// GET  /api/crm-usage?key=...&date=YYYY-MM-DD → xem lại số đã nhận (để CRM tự kiểm tra)
// Mã key: Quản lý chung tạo trong app (Cài đặt → 📱 Điều kiện dùng CRM) — app chỉ lưu mã băm (crmCfg/keyHash), không lưu mã gốc
const crypto = require('crypto');
const {db} = require('./_shared');
const {nickKey} = require('./_crm-gate');
const {relay} = require('./_relay');
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const n = v => Math.max(0, Math.round(Number(v) || 0));
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CRM-Key');
  if(req.method === 'OPTIONS') return res.status(204).end();
  if(await relay(req, res, 'crm-usage')) return; // 18/12: chạy trên VPS (Firebase chỉ là bản sao lưu)
  try{
    const D = db(), q = req.query || {}, key = String(q.key || req.headers['x-crm-key'] || '');
    const hash = (await D.ref('crmCfg/keyHash').once('value')).val();
    if(!hash || !key || sha(key) !== hash) return res.status(403).json({ok: false, error: 'Sai mã key'});
    if(req.method === 'GET'){
      const date = String(q.date || ''); if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ok: false, error: 'Thiếu date=YYYY-MM-DD'});
      const db = String(process.env.FIREBASE_DB_URL || '').replace(/^https?:\/\//, '').split('/')[0], keyAt = (await D.ref('crmCfg/keyAt').once('value')).val(); // 🔎 7/12: để đối chiếu đúng kho dữ liệu với app
      return res.json({ok: true, date, db, keyAt, nicks: (await D.ref('crmDaily/' + date).once('value')).val() || {}});
    }
    if(req.method !== 'POST') return res.status(405).json({ok: false, error: 'Chỉ nhận POST'});
    let b = req.body; if(Buffer.isBuffer(b)) b = b.toString('utf8'); if(typeof b === 'string'){ try{ b = JSON.parse(b); }catch(e){ return res.status(400).json({ok: false, error: 'Body không phải JSON'}); } }
    const date = String((b && b.date) || ''); if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ok: false, error: 'Thiếu "date": "YYYY-MM-DD"'});
    let list = b.nicks; if(list && !Array.isArray(list) && typeof list === 'object') list = Object.entries(list).map(([nick, x]) => Object.assign({nick}, x));
    if(!Array.isArray(list) || !list.length) return res.status(400).json({ok: false, error: 'Thiếu "nicks": [{nick, crm, phone, pc}]'});
    const day = {};
    list.forEach(x => { if(!x || !x.nick) return; const k = nickKey(x.nick), o = day[k] || (day[k] = {name: String(x.nick).slice(0, 80), crm: 0, phone: 0, pc: 0, unk: 0});
      o.crm += n(x.crm); o.phone += n(x.phone != null ? x.phone : (x.dienthoai != null ? x.dienthoai : x.mobile)); o.pc += n(x.pc != null ? x.pc : (x.zalopc != null ? x.zalopc : x.zalo_pc)); o.unk += n(x.unknown != null ? x.unknown : x.unk); }); // unknown = tự gõ nhưng không rõ điện thoại hay Zalo PC → vẫn tính là KHÔNG qua CRM
    if(!Object.keys(day).length) return res.status(400).json({ok: false, error: 'Không có nick hợp lệ'});
    const now = Date.now(), old = new Date(Date.parse(date + 'T00:00:00Z') - 45 * 86400000).toISOString().slice(0, 10);
    await D.ref().update({['crmDaily/' + date]: day, ['crmDaily/' + old]: null, 'crmCfg/lastPush': {at: now, date, n: Object.keys(day).length}});
    console.log('[crm-usage] POST', date, Object.keys(day).length, 'nick'); return res.json({ok: true, date, nicks: Object.keys(day).length});
  }catch(e){ return res.status(500).json({ok: false, error: String(e && e.message || e)}); }
};
