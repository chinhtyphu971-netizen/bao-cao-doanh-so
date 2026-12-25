// 🔔 25/12: chăm lại khách cũ (10 / 30 ngày sau cọc) + 🕐 phiếu về sớm từ lượt tặng dùng đúng khoá (lỗi 25/12)
const path = require('path'), fs = require('fs');
module.exports = async function (t) {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const grab = n => { const i = html.indexOf('function ' + n + '('); const j = html.indexOf('\nfunction ', i + 10); return html.slice(i, j); };
  const cst = html.slice(html.indexOf('const CARE_STAGES'), html.indexOf('\n', html.indexOf('const CARE_STAGES')));
  const env = {state: {leads: [], invoices: []}, me: {id: 'u1'}};
  const mk = new Function('state', 'currentUser', 'myInheritedCache', 'normalizePhone', 'leadPhone', 'todayStr', 'toLocalDateStr',
    cst + '\n' + grab('careAddDays') + '\n' + grab('careLeadsOf') + '\n' + grab('careDue') + '\nreturn careDue;');
  const tld = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const due = mk(env.state, () => env.me, null, p => String(p || '').replace(/\D/g, ''), l => l.phone, () => '2026-12-25', tld);
  const L = (id, ph, d, x) => Object.assign({id, phone: ph, phoneNorm: ph, assignedTo: 'u1', status: 'Đã chốt', closedDate: d}, x || {});
  env.state.leads.push(L('a', '0901', '2026-12-15'), L('b', '0902', '2026-11-25'), L('c', '0903', '2026-12-20'), L('d', '0904', '2026-12-14'), L('d2', '0904', '2026-12-22'),
    L('e', '0905', '2026-12-15', {invoiceId: 'iv'}), L('f', '0906', '2026-11-20'), L('g', '0907', '2026-12-15', {assignedTo: 'u2'}));
  env.state.invoices.push({id: 'iv', shopCancelled: true});
  let r = due('u1', {}); const ids = r.map(x => x.key).sort();
  t.eq(ids.join(','), 'a_d10,b_d30,f_d30', 'đến hạn: chốt 15/12 → mốc 10 ngày; chốt 25/11 và 20/11 → mốc 30 ngày (còn trong 15 ngày)');
  t.ok(!ids.some(k => /^c_/.test(k)), 'chốt 20/12 (mới 5 ngày) → chưa nhắc');
  t.ok(!ids.some(k => /^d_|^d2_/.test(k)), 'khách đã mua đơn mới hơn (22/12) → không nhắc theo đơn cũ');
  t.ok(!ids.some(k => /^e_/.test(k)), 'đơn đã huỷ → không nhắc');
  env.state.leads.push(L('h', '0908', '2026-11-01')); t.ok(!due('u1', {}).some(x => /^h_/.test(x.key)), 'chốt 01/11: cả 2 mốc đã quá 15 ngày → không nhắc nữa');
  t.ok(!ids.some(k => /^g_/.test(k)), 'khách của Sale khác → không hiện');
  t.eq(due('u1', {a_d10: {r: 'buy'}}).map(x => x.key).sort().join(','), 'b_d30,f_d30', 'đã bấm "Mua tiếp" → hết nhắc');
  t.eq(due('u1', {a_d10: {r: 'noans', nc: 1, day: '2026-12-25'}}).length, 2, 'không nghe hôm nay → để mai nhắc lại');
  t.eq(due('u1', {a_d10: {r: 'noans', nc: 1, day: '2026-12-24'}}).length, 3, 'không nghe hôm qua (1 lần) → hôm nay nhắc lại');
  t.eq(due('u1', {a_d10: {r: 'noans', nc: 2, day: '2026-12-24'}}).length, 2, 'không nghe 2 lần → thôi nhắc');
  t.eq(due('u1', {a_d10: {r: 'later', next: '2026-12-28'}}).length, 2, 'hẹn lại 28/12 → ẩn tới ngày đó');
  // phiếu về sớm: mọi chỗ ghi earlyPasses theo phiếu quay phải dùng lkManKey (không được m_${k} cứng)
  const use = grab('luckyPassUse');
  t.ok(!/earlyPasses\/\$\{me\.id\}\/m_\$\{k\}/.test(use), 'dùng phiếu về sớm: không còn khoá cứng m_${k} (phiếu từ lượt tặng _bN)');
};
