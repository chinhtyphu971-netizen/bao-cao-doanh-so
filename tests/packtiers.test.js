// 📏 19/12: đổi mốc vòng quay kho chỉ áp dụng từ ngày đổi — máy chủ (api/lucky-spin.js) và app (index.html) phải tính giống nhau
const path = require('path'), fs = require('fs'), Module = require('module');
module.exports = async function (t) {
  const origLoad = Module._load; Module._load = function (r, ...a) { if (r === './_shared' || r === 'firebase-admin') return {admin: {database: {ServerValue: {}}}, db: () => ({})}; return origLoad.call(this, r, ...a); };
  let srv; try { srv = require('../api/lucky-spin.js')._packEarnedCalc; } finally { Module._load = origLoad; }
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const grab = n => { const i = html.indexOf('function ' + n + '('); const j = html.indexOf('\nfunction ', i + 10); return html.slice(i, j); };
  const cli = new Function(grab('packTiers') + '\n' + grab('packEarnedCalc') + '\nreturn packEarnedCalc;')();
  const tiers = [{from: '2026-11-28', thr: 350}, {from: '2026-12-15', thr: 368}];
  for (const [name, fn] of [['máy chủ', srv], ['app', cli]]) {
    // trước 15/12: 700 sp (= 2 lượt mốc 350), từ 15/12: 368 sp (= 1 lượt mốc 368) → 3 lượt, lượt sau cần đủ 368
    let e = fn({'2026-12-10': 700, '2026-12-16': 368}, {threshold: 368, tiers}); t.ok(e.whole === 3 && e.need === 368, name + ': mốc cũ cho ngày cũ, mốc mới cho ngày mới (3 lượt)');
    // nhặt dở 175/350 (nửa lượt) → sang mốc 368 còn thiếu 184
    e = fn({'2026-12-12': 175}, {threshold: 368, tiers}); t.ok(e.whole === 0 && e.need === 184, name + ': phần nhặt dở được giữ, quy đổi sang mốc mới (thiếu 184)');
    e = fn({'2026-12-12': 175, '2026-12-17': 184}, {threshold: 368, tiers}); t.ok(e.whole === 1, name + ': nhặt thêm đúng phần thiếu → đủ 1 lượt');
    e = fn({'2026-12-12': 1000}, {threshold: 400}); t.ok(e.whole === 2 && e.need === 200, name + ': chưa có lịch sử mốc → tính như cũ');
    e = fn({}, {threshold: 368, tiers}); t.ok(e.whole === 0 && e.need === 368 && e.thr === 368, name + ': chưa nhặt gì → cần đủ 1 mốc');
  }
};
