// POST /api/fb-connect {token} — 21/12: QUẢN LÝ CHUNG dán "mã người dùng" Facebook (app "thao xuong si CRM") → VPS đổi ra mã Trang,
// lưu file riêng trên VPS (không lưu vào dữ liệu app) để tự lấy tiêu đề / thumbnail / lượt xem bài Facebook trong bảng chấm bài đăng MKT.
// GET → trạng thái (tên các Page đã kết nối). Chỉ chạy trên VPS.
const {admin, db, onVps} = require('./_shared');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!onVps) return res.status(404).json({error: 'Chỉ chạy trên máy chủ riêng (VPS).'});
  try {
    const m = String(req.headers.authorization || '').match(/^Bearer (.+)$/); if (!m) return res.status(401).json({error: 'Chưa đăng nhập.'});
    const D = db(); let dec; try { dec = await admin.auth().verifyIdToken(m[1]); } catch (e) { return res.status(401).json({error: 'Phiên đăng nhập hết hạn — tải lại app.'}); }
    const u = (await D.ref('users/' + dec.uid).once('value')).val();
    if (!u || u.role !== 'general_manager') return res.status(403).json({error: 'Chỉ quản lý chung được kết nối Facebook.'});
    const fbgraph = require('../vps/fbgraph');
    if (req.method === 'GET') return res.json(Object.assign({ok: true}, fbgraph.status()));
    let body = req.body || {}; if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
    const r = await fbgraph.connect(body.token);
    return res.json(Object.assign({ok: true}, r));
  } catch (e) { return res.status(400).json({error: String(e && e.message || e).slice(0, 300)}); }
};
