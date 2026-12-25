// 🕐 25/12: thẻ về sớm hết hạn cuối ngày (23:59:59 giờ VN) của ngày ghi trên thẻ
const path = require('path'), fs = require('fs');
module.exports = async function (t) {
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const i = html.indexOf('function epEnd('), epEnd = new Function(html.slice(i, html.indexOf('\n', i)) + '\nreturn epEnd;')();
  const exp = Date.parse('2026-12-25T13:01:56+07:00');
  t.ok(epEnd(exp) > Date.parse('2026-12-25T15:49:00+07:00'), 'thẻ ghi hết hạn 13:01 ngày 25/12 → 15:49 cùng ngày vẫn dùng được');
  t.eq(epEnd(exp), Date.parse('2026-12-25T23:59:59.999+07:00'), 'hết hạn đúng 23:59:59 ngày 25/12 giờ VN');
  t.ok(epEnd(exp) < Date.parse('2026-12-26T00:00:01+07:00'), 'sang ngày 26/12 thì hết hạn');
  t.eq(epEnd(0), 0, 'thẻ không ghi hạn → giữ nguyên');
  t.ok(!/Number\(p\.exp\) < at|Number\(exp\) < now/.test(html), 'không còn chỗ nào so hạn thẻ theo đúng giờ phút');
};
