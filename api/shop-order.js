// POST /api/shop-order — web bán lẻ "Thảo Sỉ Lẻ" đẩy đơn sang app (12/12)
// Header X-Shop-Key = shopCfg/key (Quản lý chung đặt trong app). Body: {event: confirmed|updated|cancelled, code, sale:{id,name,slug}, customer_name, phone, address, note, sale_note, items:[{name, code, color, size, design, qty, price}], subtotal, ship, total}
// · confirmed → tạo HOÁ ĐƠN (chưa cọc) đứng tên Sale được ghép (shopCfg/saleMap) → Sale xác nhận cọc như hoá đơn thường → kho nhặt, đóng → Abit
// · updated   → sửa món / địa chỉ khi hoá đơn CHƯA cọc (đã cọc: chỉ ghi chú, Sale tự sửa)
// · cancelled → hoá đơn chưa cọc: đánh dấu huỷ từ web (shopCancelled) để Sale xoá; đã cọc: chỉ báo
// Gửi trùng 1 mã đơn → trả lại hoá đơn đã tạo (shopOrders/{code}), không tạo thêm.
const {admin, db} = require('./_shared');

const VN = 7 * 3600e3;
const vnDay = (t)=>new Date((t || Date.now()) + VN).toISOString().slice(0, 10);
const prefixOf = iso=>{ const p = iso.split('-'); return String(Number(p[2]) || 1).padStart(2, '0') + String(Number(p[1]) || 1); };
const num = v=>{ const n = Number(v); return isFinite(n) ? n : 0; };
const norm = s=>String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]/g, '');
const codeOf = it=>{ const c = String(it.code || '').trim() || (String(it.name || '').split('_').pop() || '').trim(); return c.toUpperCase(); };
const cleanPhone = p=>String(p || '').replace(/[^\d+]/g, '');

async function reserveNumber(D, iso){
  const ref = D.ref('system/invoiceCounterByDay/' + iso), prefix = prefixOf(iso);
  let seed = 0;
  const cur = (await ref.once('value')).val();
  if(cur == null){ // bộ đếm chưa có hôm nay → lấy số lớn nhất đã có (giống app)
    const s = (await D.ref('invoices').orderByChild('invoiceDate').equalTo(iso).once('value')).val() || {};
    Object.values(s).forEach(v=>{ const no = String((v && v.invoiceNumber) || ''); if(no.startsWith(prefix) && no.length >= prefix.length + 3) seed = Math.max(seed, parseInt(no.slice(prefix.length), 10) || 0); });
  }
  const r = await ref.transaction(c=>Math.max(Number(c) || 0, seed) + 1);
  if(!r.committed) throw new Error('Không lấy được số hoá đơn');
  return prefix + String(r.snapshot.val()).padStart(3, '0');
}

function buildGroups(items, products){
  const byCode = {}; Object.values(products || {}).forEach(p=>{ if(p && p.code) byCode[String(p.code).toUpperCase()] = p; });
  const groups = {}, unknown = [];
  (items || []).forEach(it=>{
    const code = codeOf(it), qty = Math.max(0, Math.round(num(it.qty))), price = Math.max(0, Math.round(num(it.price)));
    if(!code || !qty) return;
    const prod = byCode[code]; if(!prod) unknown.push(code);
    const k = code + '|' + price + '|' + String(it.design || '');
    const g = groups[k] || (groups[k] = {productCode: prod ? prod.code : code, productName: prod ? prod.name : String(it.name || code), unitPrice: price, priceText: String(price), colorLines: []});
    if(it.design) g.design = String(it.design);
    const line = {color: String(it.color || ''), qty}; if(it.size) line.size = String(it.size);
    const same = g.colorLines.find(l=>l.color === line.color && (l.size || '') === (line.size || '')); if(same) same.qty += qty; else g.colorLines.push(line);
  });
  return {groups: Object.values(groups), unknown: [...new Set(unknown)]};
}

module.exports = async (req, res)=>{
  if(req.method !== 'POST') return res.status(405).json({ok: false, error: 'Chỉ nhận POST'});
  try{
    const D = db();
    const cfg = (await D.ref('shopCfg').once('value')).val() || {};
    const key = String(req.headers['x-shop-key'] || '');
    if(!cfg.key || key !== String(cfg.key)) return res.status(401).json({ok: false, error: 'Sai khoá đẩy đơn'});
    const b = req.body || {};
    const code = String(b.code || '').trim();
    if(!/^[\w.-]{3,40}$/.test(code)) return res.status(400).json({ok: false, error: 'Thiếu mã đơn'});
    const ev = String(b.event || 'confirmed');
    const mapRef = D.ref('shopOrders/' + code.replace(/[.#$\[\]/]/g, '_'));
    const done = (await mapRef.once('value')).val();
    const now = Date.now();

    if(ev === 'cancelled' || ev === 'updated'){
      if(!done || !done.invoiceId) return res.json({ok: true, skipped: 'chưa có hoá đơn cho đơn này'});
      const inv = (await D.ref('invoices/' + done.invoiceId).once('value')).val();
      if(!inv) return res.json({ok: true, skipped: 'hoá đơn đã bị xoá', invoiceNumber: done.invoiceNumber});
      if(ev === 'cancelled'){
        await D.ref('invoices/' + done.invoiceId).update({shopCancelled: now, _u: admin.database.ServerValue.TIMESTAMP});
        await mapRef.update({cancelledAt: now});
        return res.json({ok: true, invoiceNumber: inv.invoiceNumber, note: inv.depositLink ? 'Hoá đơn đã cọc — Sale cần tự xử lý huỷ' : 'Đã báo huỷ cho Sale'});
      }
      if(inv.depositLink) { await D.ref('invoices/' + done.invoiceId).update({shopUpdatedAt: now, _u: admin.database.ServerValue.TIMESTAMP}); return res.json({ok: true, invoiceNumber: inv.invoiceNumber, note: 'Hoá đơn đã cọc — không tự sửa, Sale tự sửa'}); }
      const products = (await D.ref('products').once('value')).val();
      const {groups, unknown} = buildGroups(b.items, products);
      if(!groups.length) return res.status(400).json({ok: false, error: 'Đơn không có món'});
      const tq = groups.reduce((a, g)=>a + g.colorLines.reduce((s, l)=>s + l.qty, 0), 0), ta = groups.reduce((a, g)=>a + g.unitPrice * g.colorLines.reduce((s, l)=>s + l.qty, 0), 0);
      const up = {productGroups: groups, totalQty: tq, totalAmount: ta, finalAmount: ta, customerName: String(b.customer_name || inv.customerName || ''), shipName: String(b.customer_name || ''), shipAddress: String(b.address || ''), shopNote: String(b.note || ''), shopShip: num(b.ship), shopUpdatedAt: now, updatedAt: now, _u: admin.database.ServerValue.TIMESTAMP};
      const ph = cleanPhone(b.phone); if(ph){ up.customerPhone = ph; up.shipPhone = ph; }
      await D.ref('invoices/' + done.invoiceId).update(up);
      return res.json({ok: true, invoiceNumber: inv.invoiceNumber, unknownCodes: unknown});
    }

    // confirmed
    if(done && done.invoiceId) return res.json({ok: true, invoiceNumber: done.invoiceNumber, duplicate: true});
    const sale = b.sale || {}, map = cfg.saleMap || {};
    const saleUid = map[norm(sale.slug)] || map[norm(sale.name)] || map[String(sale.id || '')] || cfg.defaultSale || '';
    const u = saleUid ? (await D.ref('users/' + saleUid).once('value')).val() : null;
    if(!u) return res.status(422).json({ok: false, error: `Chưa ghép người bán "${sale.name || sale.slug || ''}" với tài khoản trong app`});
    const products = (await D.ref('products').once('value')).val();
    const {groups, unknown} = buildGroups(b.items, products);
    if(!groups.length) return res.status(400).json({ok: false, error: 'Đơn không có món'});
    const iso = vnDay(now), invoiceNumber = await reserveNumber(D, iso);
    const id = 'inv_shop_' + code.replace(/[^\w]/g, '').toLowerCase();
    const totalQty = groups.reduce((a, g)=>a + g.colorLines.reduce((s, l)=>s + l.qty, 0), 0);
    const totalAmount = groups.reduce((a, g)=>a + g.unitPrice * g.colorLines.reduce((s, l)=>s + l.qty, 0), 0);
    const ph = cleanPhone(b.phone);
    const inv = {id, invoiceNumber, invoiceDate: iso, customerName: String(b.customer_name || 'Khách web'), saleId: saleUid, saleName: u.name || '',
      productGroups: groups, totalQty, totalAmount, deposit: 0, finalAmount: totalAmount, createdAt: now, updatedAt: now, ownOldCustomer: false,
      leadSource: String(cfg.source || 'Web bán lẻ'), shipName: String(b.customer_name || ''), shipAddress: String(b.address || ''),
      shopCode: code, shopNote: [b.note, b.sale_note].filter(Boolean).join(' · '), shopShip: num(b.ship), shopTotal: num(b.total), _u: admin.database.ServerValue.TIMESTAMP};
    if(ph){ inv.customerPhone = ph; inv.shipPhone = ph; }
    if(u.branchId) inv.teamId = u.branchId;
    const items = []; groups.forEach(g=>g.colorLines.forEach(l=>items.push({code: String(g.productCode).toUpperCase(), name: g.productName, design: g.design || '', color: l.color, qty: l.qty})));
    await D.ref().update({
      ['invoices/' + id]: inv,
      ['invoiceItems/' + id]: {id, invoiceNumber, saleName: inv.saleName, invoiceDate: iso, createdAt: now, deposited: false, oldCustomer: false, depositAt: null, items, updatedAt: now},
      ['shopOrders/' + code.replace(/[.#$\[\]/]/g, '_')]: {invoiceId: id, invoiceNumber, saleId: saleUid, at: now}
    });
    return res.json({ok: true, invoiceNumber, invoiceId: id, unknownCodes: unknown});
  }catch(e){
    console.error('shop-order', e);
    return res.status(500).json({ok: false, error: String(e && e.message || e)});
  }
};
