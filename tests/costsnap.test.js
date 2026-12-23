// 💰 23/12: chốt giá vốn từng hoá đơn — giữ giá lúc chốt, đơn cũ đánh dấu ước tính, mã mới bổ sung
module.exports = async t => {
  const M = require('../vps/costsnap.js'), mockStore = require('./mockstore'); const st = mockStore(); M._test._set(st);
  st.set('invoices', {old: {createdAt: 1000, productGroups: [{productCode: 'a1'}, {productCode: 'Q3'}]}});
  t.ok(M._test.tick() === 0 && !st.get('invoiceCosts'), 'chưa nhập giá vốn → không chốt gì');
  st.set('productCosts', {A1: {cost: 15000, at: 5000}});
  M._test.tick(); t.ok(st.get('invoiceCosts/old/u/A1') === 15000 && st.get('invoiceCosts/old/est') === true && st.get('invoiceCosts/old/u/Q3') == null, 'đơn có trước khi nhập giá vốn → chốt theo giá hiện tại, đánh dấu ước tính; mã chưa có giá thì bỏ trống');
  st.set('productCosts/A1/cost', 20000); st.set('productCosts/Q3', {cost: 30000, at: 6000});
  st.set('invoices/new1', {createdAt: 9000, productGroups: [{productCode: 'A1'}]}); M._test.tick();
  t.ok(st.get('invoiceCosts/old/u/A1') === 15000 && st.get('invoiceCosts/old/u/Q3') === 30000, 'đổi giá vốn sau → đơn cũ GIỮ giá đã chốt; mã mới có giá thì bổ sung');
  t.ok(st.get('invoiceCosts/new1/u/A1') === 20000 && st.get('invoiceCosts/new1/est') === false, 'đơn mới → chốt theo giá vốn lúc đó, không phải ước tính');
};
