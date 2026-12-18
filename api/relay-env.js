// GET /api/relay-env — CHỈ cho máy chủ riêng (VPS) lấy cấu hình Abit đang cài trên Vercel (18/12)
// để VPS tự đẩy đơn sang Abit & nhận webhook — không cần đi vòng qua Vercel + Firebase nữa.
// Xác thực: vé Firebase (ID token) của tài khoản máy "vps-relay" — chỉ VPS (có khoá dịch vụ Firebase) mới tạo được vé này.
const {admin, db, onVps} = require('./_shared');
const KEYS = ['ABIT_CREATE_URL', 'ABIT_STORE_ID', 'ABIT_STATUS', 'ABIT_TOTAL_MINUS_DEPOSIT', 'ABIT_WEBHOOK_KEY'];
module.exports = async (req, res) => {
  if (onVps) return res.status(404).json({error: 'Không có API này'});
  res.setHeader('Cache-Control', 'no-store');
  try {
    db(); // khởi tạo firebase-admin
    const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!tok) return res.status(401).json({error: 'Thiếu vé'});
    const d = await admin.auth().verifyIdToken(tok);
    if (!d || d.uid !== 'vps-relay') return res.status(403).json({error: 'Không được phép'});
    const env = {}; KEYS.forEach(k => { if (process.env[k] != null) env[k] = String(process.env[k]); });
    return res.json({ok: true, env});
  } catch (e) { return res.status(403).json({error: 'Vé không hợp lệ'}); }
};
