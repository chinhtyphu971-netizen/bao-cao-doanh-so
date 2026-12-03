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
async function run(name, req, res, body) {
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
module.exports = {run};
