// Dùng chung cho các hàm máy chủ (Vercel Serverless) — kết nối Firebase bằng tài khoản dịch vụ (admin)
const admin = require('firebase-admin');
function db(){
  if(!admin.apps.length){
    admin.initializeApp({
      credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)),
      databaseURL: process.env.FIREBASE_DB_URL
    });
  }
  const d = admin.database(); meterInstall(d); return d;
}
// 📊 ĐO DUNG LƯỢNG MÁY CHỦ ĐỌC từ Firebase: mỗi lần .once() → cộng cỡ JSON vào usageBytes/{ngày VN}/server/{nhánh}
// (app trên máy đã tự đo phần của mình ở usageBytes/{ngày}/{vai trò}/… — phần này để biết máy chủ tốn bao nhiêu)
let meterOn = false;
function meterInstall(d){
  if(meterOn) return; meterOn = true;
  try{
    let P = Object.getPrototypeOf(d.ref('x').orderByKey()); while(P && !Object.prototype.hasOwnProperty.call(P, 'once')) P = Object.getPrototypeOf(P);
    if(!P) return; const orig = P.once;
    P.once = function(ev, ...rest){
      const p = orig.call(this, ev, ...rest);
      try{
        const path = String(this.ref ? this.ref.toString() : this.toString()).replace(/^https?:\/\/[^/]+\/?/, ''), node = (decodeURIComponent(path).split('/')[0] || '(root)').replace(/[.#$\[\]]/g, '_');
        if(node !== 'usageBytes' && p && p.then) p.then(snap=>{ try{ const v = snap && snap.val(); const n = v == null ? 0 : (typeof v === 'object' ? JSON.stringify(v).length : String(v).length); if(!n) return;
          const day = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
          d.ref('usageBytes/' + day + '/server/' + node).set(admin.database.ServerValue.increment(n)).catch(()=>{}); }catch(e){} }).catch(()=>{});
      }catch(e){}
      return p;
    };
  }catch(e){}
}
// Mã hãng của Abit → tên hãng trong app
const CARRIER = {SPX:'SPX (Shopee Express)', JNT:'J&T Express', VIETTELPOST:'Viettel Post', GHTK:'GHTK', GHN:'GHN', BESTINC:'Best Express', VNPOST:'VNPost', NINJAVAN:'Ninja Van'};
function carrierName(code){ const c = String(code||'').trim().toUpperCase(); return CARRIER[c] || (code ? String(code) : null); }
module.exports = {admin, db, carrierName};
