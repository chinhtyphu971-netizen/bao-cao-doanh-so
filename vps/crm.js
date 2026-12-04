// 🔌 CỔNG RIÊNG CHO CRM ZALO (đọc thẳng từ VPS → không tốn phí tải xuống của Firebase)
// Khoá riêng (header X-CRM-Key), KHÁC khoá quản trị. Xem / đổi khoá: /admin/crm-key (GET xem, POST đổi khoá mới).
// Bước 1: CHỈ ĐỌC 3 nhánh users / leads / selfLeads (CRM vẫn ghi Firebase như cũ — VPS tự nhận về).
//   GET /crm/db/users                                  → toàn bộ tài khoản (đã bỏ pin)
//   GET /crm/db/users/<id>                             → 1 tài khoản
//   GET /crm/db/leads?orderBy="assignedTo"&equalTo="<uid>"   → khách của 1 sale (giống REST Firebase)
//   GET /crm/db/selfLeads?orderBy="userId"&equalTo="<uid>"   → data tự tìm của 1 sale
//   GET /crm/db/leads/<id>  ·  /crm/db/selfLeads/<id>        → 1 dòng
//   GET /crm/status                                    → kiểm tra cổng (giờ máy chủ, số lần gọi)
// Kết quả giống REST Firebase: object {id: dòng} (không có gì → null).
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const C = require('./core');

const READ_NODES = new Set(['users', 'leads', 'selfLeads']);
const FILTER_FIELDS = {leads: new Set(['assignedTo', 'userId', 'createdBy', 'status', '_u']), selfLeads: new Set(['userId', 'assignedTo', 'status']), users: new Set(['role', 'branchId', 'mktBranchId'])};
const HIDE_USER = new Set(['pin']); // mã PIN không bao giờ gửi ra ngoài
const MAX_LIST = 20000; // đọc cả nhánh leads / selfLeads mà không lọc → từ chối (tránh vô tình kéo cả kho)

let store = null, keyFile = null, KEY = '';
const st = {reqs: 0, bad: 0, lastAt: 0, lastPath: '', since: Date.now(), byPath: {}};

function init(s, dataDir) {
  store = s; keyFile = path.join(dataDir, 'crm-key.txt');
  try { KEY = fs.readFileSync(keyFile, 'utf8').trim(); } catch (e) {}
  if (!KEY) rotate();
}
function rotate() { KEY = crypto.randomBytes(24).toString('base64url'); fs.writeFileSync(keyFile, KEY, {mode: 0o600}); return KEY; }
function keyOk(req) { const k = String(req.headers['x-crm-key'] || ''); return !!KEY && k.length === KEY.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(KEY)); }
const unq = s => { s = String(s == null ? '' : s); try { const j = JSON.parse(s); return typeof j === 'string' || typeof j === 'number' || typeof j === 'boolean' ? j : s; } catch (e) { return s; } };
const cleanUser = u => { if (!u || typeof u !== 'object') return u; const o = {}; for (const k of Object.keys(u)) if (!HIDE_USER.has(k)) o[k] = u[k]; return o; };

function handle(req, res, sub, url, send) {
  if (!keyOk(req)) { st.bad++; return send(res, 401, {error: 'Sai khoá CRM'}); }
  st.reqs++; st.lastAt = Date.now();
  if (sub === 'status') return send(res, 200, {ok: true, now: Date.now(), reqs: st.reqs});
  if (req.method !== 'GET') return send(res, 405, {error: 'Bước 1 chỉ cho đọc'});
  if (!sub.startsWith('db/')) return send(res, 404, {error: 'Không có lệnh này'});
  const parts = C.splitPath(decodeURIComponent(sub.slice(3)).replace(/\.json$/, ''));
  const node = parts[0];
  if (!READ_NODES.has(node) || parts.length > 2 || parts.some(p => !C.validKey(p))) return send(res, 403, {error: 'Không được đọc nhánh này'});
  st.lastPath = node; st.byPath[node] = (st.byPath[node] || 0) + 1;
  if (parts.length === 2) { const v = store.get('/' + node + '/' + parts[1]); return send(res, 200, C.toVal(node === 'users' ? cleanUser(v) : v)); }
  const all = store.get('/' + node) || {};
  const by = url.searchParams.has('orderBy') ? unq(url.searchParams.get('orderBy')) : null;
  if (by == null) {
    if (node !== 'users') return send(res, 400, {error: 'Đọc ' + node + ' phải lọc: orderBy="' + [...FILTER_FIELDS[node]][0] + '"&equalTo="<mã>"'});
    const o = {}; for (const k of Object.keys(all)) o[k] = C.toVal(cleanUser(all[k])); return send(res, 200, o);
  }
  if (!FILTER_FIELDS[node].has(by)) return send(res, 400, {error: 'Chỉ lọc được theo: ' + [...FILTER_FIELDS[node]].join(', ')});
  const has = k => url.searchParams.has(k), get = k => unq(url.searchParams.get(k));
  const eq = has('equalTo') ? get('equalTo') : undefined, sa = has('startAt') ? get('startAt') : undefined, ea = has('endAt') ? get('endAt') : undefined;
  if (eq === undefined && sa === undefined && ea === undefined) return send(res, 400, {error: 'Thiếu equalTo / startAt / endAt'});
  const out = {}; let n = 0;
  for (const k of Object.keys(all)) {
    const row = all[k]; const v = row && typeof row === 'object' ? row[by] : undefined;
    if (eq !== undefined && v !== eq) continue;
    if (sa !== undefined && !(v != null && C.cmpVal(v, sa) >= 0)) continue;
    if (ea !== undefined && !(v != null && C.cmpVal(v, ea) <= 0)) continue;
    out[k] = C.toVal(node === 'users' ? cleanUser(row) : row); // mảng trả đúng dạng mảng như Firebase
    if (++n > MAX_LIST) return send(res, 400, {error: 'Kết quả quá lớn — lọc hẹp hơn'});
  }
  return send(res, 200, n ? out : null);
}
function status() { return Object.assign({}, st, {hasKey: !!KEY}); }
module.exports = {init, handle, rotate, status, key: () => KEY};
