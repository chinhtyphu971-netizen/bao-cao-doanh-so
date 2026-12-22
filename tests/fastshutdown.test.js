// ⚡ 22/12: tắt nhanh (chỉ fsync sổ WAL, không chụp toàn bộ) → bật lại vẫn đủ dữ liệu, kể cả khi đang chụp nền dở
const fs = require('fs'), os = require('os'), path = require('path');
module.exports = async t => {
  const Store = require('../vps/store.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-'));
  let s = new Store(dir); s.set('/invoices/a', {n: 1}); s.snapshot(); // ảnh chụp có a
  for (let i = 0; i < 50; i++) s.set('/invoices/i' + i, {n: i});
  const p = s.snapshotAsync(); // chụp nền đang dở (WAL đã tách sang wal.prev)
  s.set('/invoices/late', {n: 99}); fs.fsyncSync(s.wal); // "tắt" ngay: không chờ chụp xong
  const s2 = new Store(dir);
  t.ok(s2.get('/invoices/a').n === 1 && s2.get('/invoices/i49').n === 49 && s2.get('/invoices/late').n === 99, 'tắt nhanh giữa lúc chụp nền: bật lại đủ mọi hoá đơn (ảnh chụp + wal.prev + wal)');
  try { await p; } catch (e) {}
};
