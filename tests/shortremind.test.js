// Nhắc Sale trả lời đơn kho báo thiếu: quá 15 phút nhắc Sale · quá 30 phút báo trưởng team · đã trả lời / ngoài giờ / HĐ đã xoá thì thôi
const R = require('../vps/shortremind.js')._test, mockStore = require('./mockstore');
module.exports = async function (t) {
  const now = Date.parse('2026-12-16T10:00:00+07:00'), ago = m => now - m * 60000;
  const st = mockStore({
    users: {s1: {name: 'Lan', role: 'staff', branchId: 'T1'}, s2: {name: 'Huệ', role: 'staff', branchId: 'T2'}, l1: {name: 'Trưởng T1', role: 'team_manager', branchId: 'T1'}, gm: {name: 'GM', role: 'general_manager'}},
    invoices: {i1: {x: 1}, i2: {x: 1}, i3: {x: 1}, i4: {x: 1}, i6: {x: 1}},
    packStatus: {
      i1: {state: 'short', saleId: 's1', shortAt: ago(20), invoiceNumber: '101'},                       // 20 phút → nhắc Sale, chưa báo trưởng team
      i2: {state: 'short', saleId: 's1', shortAt: ago(45), invoiceNumber: '102'},                       // 45 phút → nhắc Sale + báo trưởng team
      i3: {state: 'short', saleId: 's1', shortAt: ago(50), invoiceNumber: '103', saleReply: {choice: 'wait', at: ago(40)}}, // đã trả lời
      i4: {state: 'short', saleId: 's2', shortAt: ago(40), invoiceNumber: '104'},                       // team T2 không có trưởng team → báo Quản lý chung
      i5: {state: 'short', saleId: 's1', shortAt: ago(90), invoiceNumber: '105'},                       // HĐ đã xoá → bỏ
      i6: {state: 'short', saleId: 's1', shortAt: ago(5), invoiceNumber: '106'}}});                     // mới 5 phút → chưa nhắc
  R._setStore(st);
  const c = R.compute(now);
  t.eq((c.sale.s1 || []).map(x => x.no), ['102', '101'], 'Lan được nhắc 2 đơn quá 15 phút (đơn lâu nhất lên đầu) · bỏ đơn đã trả lời, HĐ đã xoá, đơn mới 5 phút');
  t.eq((c.lead.l1 || []).map(x => x.no), ['102'], 'trưởng team T1 chỉ được báo đơn quá 30 phút');
  t.eq((c.lead.gm || []).map(x => x.no), ['104'], 'team không có trưởng team → báo Quản lý chung');
  R.tick(now); const a1 = st.get('shortRemind/s1/at');
  t.ok(a1 === now && st.get('shortRemindLead/l1/n') === 1, 'máy chủ ghi nhắc cho Sale và trưởng team');
  R.tick(now + 5 * 60000); t.eq(st.get('shortRemind/s1/at'), a1, 'chưa đủ 15 phút → không nhắc lại');
  R.tick(now + 16 * 60000); t.eq(st.get('shortRemind/s1/at'), now + 16 * 60000, 'đủ 15 phút vẫn chưa trả lời → nhắc lại');
  st.set('packStatus/i1/saleReply', {choice: 'wait', at: now + 17 * 60000}); st.set('packStatus/i2/saleReply', {choice: 'wait', at: now + 17 * 60000}); st.set('packStatus/i6/saleReply', {choice: 'wait', at: now + 17 * 60000});
  R.tick(now + 18 * 60000); t.ok(st.get('shortRemind/s1') === null && st.get('shortRemindLead/l1') === null, 'trả lời hết → xoá nhắc');
  const night = Date.parse('2026-12-16T22:30:00+07:00'); st.set('packStatus/i7', {state: 'short', saleId: 's1', shortAt: night - 60 * 60000, invoiceNumber: '107'}); st.set('invoices/i7', {x: 1});
  R.tick(night); t.ok(st.get('shortRemind/s1') === null, 'ngoài giờ làm (22:30) → không nhắc');
  st.set('shortRemindCfg', {on: false}); R.tick(now + 60 * 60000); t.ok(st.get('shortRemind/s1') === null, 'tắt shortRemindCfg.on → không nhắc');
};
