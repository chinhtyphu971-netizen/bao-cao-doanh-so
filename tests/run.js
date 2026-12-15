// 🧪 BỘ KIỂM TRA TỰ ĐỘNG — chạy: node tests/run.js · sai 1 luật là dừng, KHÔNG được đưa lên (pre-push hook gọi file này)
const fs = require('fs'), path = require('path');
(async () => {
  let pass = 0, fail = 0;
  const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.test.js')).sort();
  for (const f of files) {
    const t = {ok(cond, name) { if (cond) { pass++; console.log('  ✅', name); } else { fail++; console.log('  ❌', name); } },
      eq(a, b, name) { const ok = JSON.stringify(a) === JSON.stringify(b); this.ok(ok, name + (ok ? '' : `\n       cần: ${JSON.stringify(b)}\n       ra : ${JSON.stringify(a)}`)); }};
    console.log('▶', f);
    try { await require(path.join(__dirname, f))(t); } catch (e) { fail++; console.log('  ❌ LỖI CHẠY:', e && e.stack || e); }
  }
  console.log(`\n${fail ? '❌' : '✅'} ${pass} đạt · ${fail} sai`);
  process.exit(fail ? 1 : 0);
})();
