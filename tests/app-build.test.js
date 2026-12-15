// App: số bản ở đầu trang phải trùng APP_BUILD · mọi đoạn script phải chạy được (không lỗi cú pháp) · so số bản đúng
const fs = require('fs'), path = require('path'), C = require('../vps/core.js');
module.exports = async function (t) {
  const s = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const a = (s.match(/window\.__APP_BUILD = '([^']+)'/) || [])[1], b = (s.match(/const APP_BUILD = '([^']+)'/) || [])[1];
  t.ok(a && b && a === b, `số bản đầu trang (${a}) trùng APP_BUILD (${b})`);
  t.ok(/^\d{4}-\d{2}-\d{2}[a-z]*$/.test(b || ''), 'APP_BUILD đúng dạng YYYY-MM-DD + chữ');
  const re = /<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g; let m, n = 0, bad = 0;
  while ((m = re.exec(s))) { n++; try { new Function(m[1]); } catch (e) { bad++; console.log('     lỗi cú pháp script', n, e.message); } }
  t.ok(n > 0 && !bad, `${n} đoạn script của app không lỗi cú pháp`);
  t.ok(C.buildLt('2026-12-15j', '2026-12-15k') && !C.buildLt('2026-12-15k', '2026-12-15k') && C.buildLt('2026-12-15z', '2026-12-15aa') && C.buildLt('', '2026-12-15k') && !C.buildLt('2026-12-15a', null), 'so số bản: cũ < mới, bằng nhau không chặn, z < aa, không số bản = cũ');
};
