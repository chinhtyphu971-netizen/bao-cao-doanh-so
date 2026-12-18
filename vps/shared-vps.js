// Bản thay api/_shared.js khi chạy trên VPS (cùng tên hàm xuất ra)
'use strict';
const admin = require('./admin-shim');
const db = () => admin.database();
const CARRIER = {SPX:'SPX (Shopee Express)', JNT:'J&T Express', VIETTELPOST:'Viettel Post', GHTK:'GHTK', GHN:'GHN', BESTINC:'Best Express', VNPOST:'VNPost', NINJAVAN:'Ninja Van'};
function carrierName(code){ const c = String(code||'').trim().toUpperCase(); return CARRIER[c] || (code ? String(code) : null); }
module.exports = {admin, db, carrierName, onVps: true};
