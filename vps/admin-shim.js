// Thay 'firebase-admin' cho các hàm /api/* khi chạy trên VPS: database() gọi thẳng kho dữ liệu, auth() dùng vé của máy chủ
'use strict';
const F = require('./fbclient');
let _db = null, _verify = null, _sign = null;
const admin = {
  _init(store, verify, sign) { _db = new F.Database(F.directTransport(store), 'https://vps'); _verify = verify; _sign = sign; },
  apps: [1],
  initializeApp() { return admin; },
  credential: {cert: () => ({})},
  database: Object.assign(() => _db, {ServerValue: F.ServerValue}),
  auth: () => ({
    verifyIdToken: async t => { const a = _verify(t); if (!a) { const e = new Error('invalid token'); e.code = 'auth/invalid-id-token'; throw e; } return {uid: a.uid, r: a.r}; },
    createCustomToken: async (uid, claims) => _sign(uid, (claims && claims.r) || 'staff')
  })
};
module.exports = admin;
