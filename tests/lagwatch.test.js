// 25/12: ghi nguyên nhân máy chủ đứng — không làm hỏng hẹn giờ, ghi đúng việc chạy lâu
const util = require('util');
module.exports = async function (t) {
  const L = require('../vps/lagwatch.js'); L.wrapTimers();
  t.ok(typeof util.promisify(setTimeout) === 'function' && setTimeout[util.promisify.custom], 'setTimeout vẫn giữ bản promisify của Node');
  const v = await util.promisify(setTimeout)(5, 'x'); t.eq(v, 'x', 'await promisify(setTimeout) chạy đúng');
  let ran = 0; const h = setTimeout(() => { ran++; }, 5); t.ok(typeof h.unref === 'function', 'hẹn giờ vẫn có unref()');
  const busy = await new Promise(ok => setTimeout(() => { const e = Date.now() + 70; while (Date.now() < e); ok(1); }, 1));
  await new Promise(ok => setTimeout(ok, 20));
  t.ok(ran === 1 && busy, 'hẹn giờ vẫn chạy bình thường');
  const ops = L._test.st.ops; t.ok(ops.some(o => /Timeout lagwatch\.test\.js:\d+/.test(o.l) && o.ms >= 60), 'việc chạy 70ms được ghi kèm file:dòng tạo hẹn giờ');
  const writes = []; L._test.st.store = {update: (p, v) => writes.push(v), perf: new Map([['/leads?', {ms: 900, n: 3}]])}; L._test.st.lastSave = 0;
  L.msg('l', 'leads'); L._test.onSpike(3500);
  const r = writes[0] && writes[0].sysLagLog.slice(-1)[0];
  t.ok(r && r.lag === 3500 && r.listenCpu[0].p === '/leads?' && r.msgs10s[0].k === 'l leads', 'đứng 3,5 giây → lưu sysLagLog (thời gian, nhánh tốn CPU, tin nhắn 10 giây)');
};
