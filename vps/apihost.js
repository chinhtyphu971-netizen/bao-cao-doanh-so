// Chạy các hàm /api/*.js (viết cho Vercel) ngay trên VPS: thay require('./_shared') & 'firebase-admin', bọc req/res kiểu Vercel
'use strict';
const Module = require('module'), path = require('path'), fs = require('fs');
const SHARED = path.join(__dirname, 'shared-vps.js'), ADMIN = path.join(__dirname, 'admin-shim.js');
const API_DIR = process.env.API_DIR || path.join(__dirname, '..', 'api');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, parent, ...rest) {
  if (parent && parent.filename && parent.filename.startsWith(API_DIR)) { if (req === './_shared' || req === './_shared.js') return SHARED; if (req === 'firebase-admin') return ADMIN; }
  return origResolve.call(this, req, parent, ...rest);
};
const cache = {};
function handlerOf(name) {
  if (!/^[\w-]+$/.test(name) || name.startsWith('_')) return null;
  const f = path.join(API_DIR, name + '.js'); if (!fs.existsSync(f)) return null;
  if (!cache[name]) cache[name] = require(f);
  return cache[name];
}
const NEED_ENV = new Set(['abit-webhook']); // 18/12: cần khoá Abit (lấy từ Vercel qua relayenv) — chưa có thì báo 503 để Vercel cất hàng chờ, không từ chối nhầm
async function run(name, req, res, body) {
  if (NEED_ENV.has(name) && !process.env.ABIT_WEBHOOK_KEY) { res.statusCode = 503; res.setHeader('Content-Type', 'application/json'); return res.end('{"error":"VPS chưa có cấu hình Abit"}'); }
  const h = handlerOf(name); if (!h) { res.statusCode = 404; res.setHeader('Content-Type', 'application/json'); return res.end('{"error":"Không có API này"}'); }
  const url = new URL(req.url, 'http://x');
  req.query = Object.fromEntries(url.searchParams.entries());
  const ct = String(req.headers['content-type'] || '');
  req.body = body && body.length ? (ct.includes('json') ? (() => { try { return JSON.parse(body.toString('utf8')); } catch (e) { return body.toString('utf8'); } })() : body.toString('utf8')) : {};
  res.status = code => { res.statusCode = code; return res; };
  res.json = obj => { if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(obj)); return res; };
  res.send = b => { if (Buffer.isBuffer(b) || typeof b === 'string') res.end(b); else res.json(b); return res; };
  try { await h(req, res); } catch (e) { console.error('api', name, e); if (!res.headersSent) { res.statusCode = 500; res.end(JSON.stringify({error: String(e && e.message || e)})); } }
}
// chạy 1 yêu cầu đã cất trong hàng chờ (relayQueue) — không có kết nối HTTP thật → giả req/res, trả {status, body}
async function runStored(it) {
  const headers = {}; Object.entries(it.headers || {}).forEach(([k, v]) => { headers[String(k).toLowerCase()] = String(v); });
  headers['x-relay-queued'] = '1';
  const req = {method: it.method || 'POST', url: '/api/' + it.name + (it.q || ''), headers};
  const out = {status: 200, body: '', headers: {}};
  const res = {statusCode: 200, headersSent: false, setHeader(k, v) { out.headers[String(k).toLowerCase()] = v; }, getHeader(k) { return out.headers[String(k).toLowerCase()]; },
    end(b) { this.headersSent = true; out.status = this.statusCode; out.body = b == null ? '' : String(b); }};
  await run(it.name, req, res, it.body == null ? null : Buffer.from(String(it.body), 'utf8'));
  return out;
}
module.exports = {run, runStored};
