// 🔀 18/12: CHUYỂN TIẾP sang máy chủ riêng (VPS) — để Firebase chỉ còn là bản sao lưu (không tốn lượt tải về)
// Abit (webhook), CRM (crm-usage), web Thảo Sỉ Lẻ (shop-order) vẫn gọi link Vercel như cũ → hàm Vercel chuyển nguyên yêu cầu sang VPS,
// VPS chạy đúng hàm đó trên kho của VPS rồi trả kết quả về.
// VPS đang khởi động lại (~10–20 giây) → thử lại vài lần; vẫn không được → cất yêu cầu vào Firebase relayQueue
// (ghi lên Firebase không tốn phí) — VPS lên lại sẽ tự lấy ra chạy bù, không mất đơn / trạng thái nào.
// Tắt chuyển tiếp: biến môi trường VPS_RELAY=0 trên Vercel (quay về ghi thẳng Firebase như trước).
const VPS = (process.env.VPS_API_BASE || 'https://14-225-27-58.sslip.io').replace(/\/+$/, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SKIP_H = new Set(['host', 'connection', 'content-length', 'transfer-encoding', 'accept-encoding', 'forwarded', 'x-real-ip']);

function rawBody(req) {
  const b = req.body;
  if (b == null) return '';
  if (Buffer.isBuffer(b)) return b.toString('utf8');
  if (typeof b === 'string') return b;
  const ct = String((req.headers || {})['content-type'] || '');
  if (/x-www-form-urlencoded/i.test(ct) && typeof b === 'object' && !Array.isArray(b)) { // Vercel đã tách form → ráp lại đúng dạng form
    const p = new URLSearchParams(); Object.entries(b).forEach(([k, v]) => [].concat(v).forEach(x => p.append(k, typeof x === 'object' ? JSON.stringify(x) : String(x)))); return p.toString();
  }
  return JSON.stringify(b);
}

// trả true = đã trả lời (bên gọi dừng lại); false = cứ chạy như cũ trên Firebase
async function relay(req, res, name, opts) {
  opts = opts || {};
  try { if (require('./_shared').onVps) return false; } catch (e) {} // đang chạy TRÊN VPS → chạy thẳng
  if (String(process.env.VPS_RELAY || '1') === '0') return false;
  if (req.method === 'OPTIONS') return false;
  const q = req.url && req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  const headers = {};
  for (const [k, v] of Object.entries(req.headers || {})) { const lk = k.toLowerCase(); if (SKIP_H.has(lk) || lk.startsWith('x-vercel-') || lk.startsWith('x-forwarded-')) continue; headers[lk] = Array.isArray(v) ? v.join(', ') : String(v); }
  headers['x-relay-from'] = 'vercel';
  const ip = String((req.headers || {})['x-forwarded-for'] || '').split(',')[0].trim(); if (ip) headers['x-relay-ip'] = ip;
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : rawBody(req);
  if (body !== undefined && !headers['content-type']) headers['content-type'] = 'application/json';
  const deadline = Date.now() + 12000, waits = [0, 1500, 2500]; let lastErr = ''; // tổng ≤ ~12 giây
  for (const w of waits) {
    if (w) await sleep(w);
    const left = deadline - Date.now(); if (left < 1500) break;
    try {
      const r = await fetch(VPS + '/api/' + name + q, {method: req.method, headers, body, signal: AbortSignal.timeout(Math.min(opts.timeout || 8000, left))});
      if ([502, 503, 504].includes(r.status)) { lastErr = 'VPS ' + r.status; continue; } // máy chủ đang khởi động lại
      const buf = Buffer.from(await r.arrayBuffer());
      res.statusCode = r.status;
      res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json; charset=utf-8');
      res.setHeader('X-Relay', 'vps');
      res.end(buf);
      return true;
    } catch (e) { lastErr = String(e && e.message || e); }
  }
  // VPS không trả lời → cất vào hàng chờ trên Firebase, VPS lên lại sẽ chạy bù
  try {
    const {db, admin} = require('./_shared');
    const ref = db().ref('relayQueue').push();
    await ref.set({name, method: req.method, q, headers, body: body === undefined ? null : body, at: admin.database.ServerValue.TIMESTAMP, err: lastErr.slice(0, 200)});
    console.log('[relay] VPS không trả lời → cất hàng chờ', name, ref.key, lastErr);
    res.statusCode = 202; res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(Object.assign({ok: true, queued: true, id: ref.key}, opts.queuedReply || {})));
    return true;
  } catch (e) {
    console.error('[relay] không cất được hàng chờ', name, e);
    return false; // đường cuối: chạy như cũ trên Firebase
  }
}
module.exports = {relay, VPS};
