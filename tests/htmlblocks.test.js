// 🧱 31/12: khối dữ liệu JSON trong index.html (vd danh sách tỉnh/huyện) phải còn đọc được — tránh chèn nhầm code vào khối dữ liệu
const fs = require('fs'), path = require('path');
module.exports = async function (t) {
  const s = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8'), re = /<script type="application\/json" id="([^"]+)">([\s\S]*?)<\/script>/g; let m, n = 0, bad = [];
  while ((m = re.exec(s))) { n++; try { JSON.parse(m[2]); } catch (e) { bad.push(m[1]); } }
  t.ok(n > 0 && !bad.length, `khối dữ liệu JSON trong app đọc được (${n} khối${bad.length ? ', hỏng: ' + bad.join(', ') : ''})`);
  t.ok(/<script>(?:(?!<\/script>)[\s\S])*const MKTI_API/.test(s), '📥 code tiện ích TikTok nằm trong khối script chạy được');
};
