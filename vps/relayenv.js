// 🔀 18/12: VPS tự lấy cấu hình Abit (ABIT_*) từ Vercel → tự đẩy đơn sang Abit & nhận webhook trên VPS (không đi vòng Firebase)
// Xác thực bằng vé Firebase của tài khoản máy "vps-relay" (chỉ VPS có khoá dịch vụ mới tạo được). Lưu file DATA_DIR/relay-env.json (chỉ root đọc)
// để khởi động lại không phải chờ. Thử lại mỗi 2 phút đến khi được, sau đó 6 giờ/lần (đổi cấu hình trên Vercel → tự cập nhật).
'use strict';
const fs = require('fs'), path = require('path');
const VERCEL = 'https://bao-cao-doanh-so.vercel.app';
const st = {ok: false, at: 0, from: null, keys: [], err: null, tries: 0};
let file = null, getToken = null, timer = null; const readyCbs = [];

function apply(env) { const keys = []; Object.entries(env || {}).forEach(([k, v]) => { if (/^ABIT_[A-Z_]+$/.test(k) && v != null) { process.env[k] = String(v); keys.push(k); } }); st.keys = keys.sort(); }
function ready() { return !!(process.env.ABIT_CREATE_URL && process.env.ABIT_WEBHOOK_KEY); }
async function fetchOnce() {
  st.tries++;
  const tok = await getToken('vps-relay');
  const r = await fetch(VERCEL + '/api/relay-env', {headers: {Authorization: 'Bearer ' + tok}, signal: AbortSignal.timeout(15000)});
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (!r.ok || !j.ok) throw new Error('relay-env ' + r.status + ' ' + (j.error || ''));
  const was = ready(); apply(j.env); st.ok = ready(); st.at = Date.now(); st.from = 'vercel'; st.err = st.ok ? null : 'Vercel thiếu ABIT_CREATE_URL / ABIT_WEBHOOK_KEY';
  try { fs.writeFileSync(file + '.tmp', JSON.stringify({at: st.at, env: j.env}), {mode: 0o600}); fs.renameSync(file + '.tmp', file); } catch (e) {}
  if (st.ok && !was) readyCbs.forEach(f => { try { f(); } catch (e) {} });
}
function loop() {
  if (timer) clearTimeout(timer);
  fetchOnce().catch(e => { st.err = String(e && e.message || e).slice(0, 200); })
    .finally(() => { timer = setTimeout(loop, st.ok ? 6 * 3600000 : 120000); });
}
module.exports = {
  init(dataDir, tokenFn) {
    file = path.join(dataDir, 'relay-env.json'); getToken = tokenFn;
    try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); apply(j.env); st.ok = ready(); st.at = j.at || 0; st.from = 'file'; } catch (e) {}
    timer = setTimeout(loop, 5000); // chờ kết nối Firebase (tạo vé) xong
  },
  ready, onReady(f) { readyCbs.push(f); }, status: () => Object.assign({}, st, {ready: ready()})
};
