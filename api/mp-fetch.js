// POST /api/mp-fetch {id} — 21/12: bạn MKT vừa dán link vào bảng bài đăng → lấy NGAY tiêu đề / thumbnail / lượt xem / giờ đăng
// (không chờ vòng tự động). Chỉ chủ bài hoặc quản lý gọi được. Chỉ chạy trên VPS.
const {admin, db, onVps} = require('./_shared');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!onVps) return res.status(404).json({error: 'Chỉ chạy trên máy chủ riêng (VPS).'});
  if (req.method !== 'POST') return res.status(405).json({error: 'Chỉ nhận POST'});
  try {
    const m = String(req.headers.authorization || '').match(/^Bearer (.+)$/); if (!m) return res.status(401).json({error: 'Chưa đăng nhập.'});
    const D = db(); let dec; try { dec = await admin.auth().verifyIdToken(m[1]); } catch (e) { return res.status(401).json({error: 'Phiên đăng nhập hết hạn.'}); }
    let body = req.body || {}; if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
    const id = String(body.id || ''); if (!/^[\w-]{3,80}$/.test(id)) return res.status(400).json({error: 'Thiếu mã bài'});
    const [u, p] = await Promise.all([D.ref('users/' + dec.uid).once('value').then(s => s.val()), D.ref('mktPosts/' + id).once('value').then(s => s.val())]);
    if (!p) return res.status(404).json({error: 'Không thấy bài'});
    if (!u || (p.uid !== dec.uid && !['general_manager', 'mkt_manager'].includes(u.role))) return res.status(403).json({error: 'Không được phép'});
    const r = await require('../vps/viewscrape').fetchNow(id);
    return res.json(Object.assign({ok: true}, r));
  } catch (e) { return res.status(500).json({error: String(e && e.message || e).slice(0, 200)}); }
};
