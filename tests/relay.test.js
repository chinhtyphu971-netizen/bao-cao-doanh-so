// 🔀 18/12: Abit / CRM / đơn shop chạy thẳng trên VPS (Vercel chỉ chuyển tiếp) — chạy máy chủ VPS thật trên cổng tạm + Abit giả
const path = require('path'), fs = require('fs'), os = require('os'), cp = require('child_process'), http = require('http'), crypto = require('crypto'), Module = require('module');
module.exports = async function (t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bcds-relay-')), PORT = 19000 + Math.floor(Math.random() * 800), KEY = 'test-key';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // Abit giả: nhận đơn → trả mã AB…
  const got = []; const abit = http.createServer((req, res) => { let b = ''; req.on('data', d => b += d); req.on('end', () => { got.push(JSON.parse(b)); res.end('cURL Error #:x{"status":"success","invoice_no":"AB' + got.length + '","invoiceid":"9"}'); }); });
  await new Promise(r => abit.listen(0, '127.0.0.1', r)); const ABIT = `http://127.0.0.1:${abit.address().port}/create`;
  fs.writeFileSync(path.join(dir, 'relay-env.json'), JSON.stringify({at: 1, env: {ABIT_CREATE_URL: ABIT, ABIT_WEBHOOK_KEY: 'wk', ABIT_STORE_ID: '25875'}}));
  const srv = cp.spawn(process.execPath, [path.join(__dirname, '../vps/server.js')], {env: Object.assign({}, process.env, {BAOCAO_CHILD: '1', PORT: String(PORT), ICLOCK_PORT: String(PORT + 1000), DATA_DIR: dir, ADMIN_KEY: KEY}), stdio: 'ignore'});
  const base = `http://127.0.0.1:${PORT}`;
  const adm = (sub, body) => fetch(`${base}/admin/${sub}`, {method: body ? 'POST' : 'GET', headers: {'Content-Type': 'application/json', 'x-admin-key': KEY}, body: body ? JSON.stringify(body) : undefined}).then(r => r.json());
  const get = p => fetch(`${base}/admin/get?path=${encodeURIComponent(p)}`, {headers: {'x-admin-key': KEY}}).then(r => r.json());
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch (e) {} await sleep(200); }
    await adm('update', {path: '/', value: {
      'crmCfg/keyHash': crypto.createHash('sha256').update('crmk').digest('hex'),
      'users/s1': {name: 'Sale Một', role: 'staff', branchId: 'b1', abitAccount: 'sale1'},
      'shopCfg': {key: 'shk', defaultSale: 's1', source: 'Web bán lẻ'},
      'products': {p1: {code: 'A54', name: 'Áo A54', price: 100000}},
      'invoices/inv1': {id: 'inv1', invoiceNumber: '0112-001', saleId: 's1', productGroups: [{productCode: 'A54', productName: 'Áo', unitPrice: 100000, colorLines: [{color: 'Đỏ', qty: 2}]}], deposit: 0, customerName: 'Khách', phone: '0900000000', address: 'HN'},
      'packStatus/inv1': {state: 'packed'}, 'packStatus/inv2': {state: 'packed'},
      'invoices/inv2': {id: 'inv2', invoiceNumber: '0112-002', saleId: 's1', productGroups: [{productCode: 'A54', productName: 'Áo', unitPrice: 100000, colorLines: [{color: 'Đỏ', qty: 2}]}], deposit: 0, customerName: 'Khách', phone: '0900000000', address: 'HN'}, 'abitMap/AB77': 'inv1'}});
    const env = await adm('relay-status'); t.ok(env.env && env.env.ready && env.env.from === 'file', 'VPS đọc được cấu hình Abit đã lưu (relay-env.json)');

    // CRM gửi số dùng CRM
    let r = await fetch(`${base}/api/crm-usage?key=crmk`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({date: '2026-12-17', nicks: [{nick: 'Thà', crm: 10, phone: 2, pc: 1}]})});
    t.ok(r.status === 200 && (await get('crmDaily/2026-12-17/thà')).crm === 10, 'CRM gửi số dùng CRM → ghi vào kho VPS');
    r = await fetch(`${base}/api/crm-usage?key=sai`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'}); t.ok(r.status === 403, 'CRM sai khoá → từ chối');

    // Webhook Abit (dạng form như Abit hay gửi)
    r = await fetch(`${base}/api/abit-webhook?key=wk`, {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'}, body: 'invoice_no=AB77&tracking_no=SPX123&donvi_vc=SPX&invoice_status=Delivering'});
    const ps = await get('packStatus/inv1');
    t.ok(r.status === 200 && ps && ps.ship && JSON.stringify(ps.ship).includes('SPX123'), 'webhook Abit → điền mã vận đơn vào kho VPS');
    r = await fetch(`${base}/api/abit-webhook?key=wk`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({invoice_no: 'AB77', invoice_status: 'Daphatthanhcong', total: 413000, sub_total: 513000, ecom_doanhso: 413000, nhanvien: 'Anh356@@'})});
    const abt = (await get('invoices/inv1/abit')) || {};
    t.ok(r.status === 200 && abt.total === 413000 && abt.doanhso === 413000 && abt.nv === 'Anh356@@' && abt.status === 'Daphatthanhcong', '💵 webhook Abit → lưu tiền theo Abit (total, doanh số, nhân viên) để tính lương');
    r = await fetch(`${base}/api/abit-webhook?key=sai`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'}); t.ok(r.status === 403, 'webhook sai khoá → từ chối');

    // Đẩy đơn sang Abit chạy THẲNG trên VPS (không chuyển sang Vercel nữa)
    const tok = (await adm('token', {uid: 's1', role: 'staff', days: 1})).token;
    r = await fetch(`${base}/api/abit-push`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + tok}, body: JSON.stringify({invoiceId: 'inv2'})});
    const j = await r.json(); const ab = await get('invoices/inv2/abit');
    t.ok(r.status === 200 && j.invoice_no === 'AB1' && got.length === 1 && ab && ab.invoice_no === 'AB1' && (await get('abitMap/AB1')) === 'inv2', 'đẩy đơn sang Abit chạy trên VPS, lưu mã Abit + abitMap');
    t.ok(got[0][0] && got[0][0].listProduct && got[0][0].listProduct.length === 1, 'đơn gửi Abit có đúng hàng');

    // Đơn web Thảo Sỉ Lẻ → hoá đơn trên VPS, gửi trùng không tạo thêm
    const order = {event: 'confirmed', code: 'TS001', customer_name: 'Chị Lan', phone: '0911111111', address: 'HCM', items: [{name: 'Áo_A54', code: 'A54', color: 'Xanh', qty: 1, price: 100000}]};
    r = await fetch(`${base}/api/shop-order`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Shop-Key': 'shk'}, body: JSON.stringify(order)});
    const so = await r.json(); const inv = await get('invoices/' + so.invoiceId);
    t.ok(r.status === 200 && so.ok && inv && inv.shopCode === 'TS001' && inv.saleId === 's1', 'đơn web shop → tạo hoá đơn trên VPS');
    r = await fetch(`${base}/api/shop-order`, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Shop-Key': 'shk'}, body: JSON.stringify(order)});
    const so2 = await r.json(); t.ok(so2.duplicate && so2.invoiceNumber === so.invoiceNumber, 'gửi trùng mã đơn → trả lại hoá đơn cũ, không tạo thêm');

    // Hàng chờ: yêu cầu cất lại được chạy bù (runStored) — và webhook chưa có cấu hình Abit thì báo 503 (để lần sau), không từ chối nhầm
    process.env.API_DIR = path.join(__dirname, '../api');
    const apihost = require('../vps/apihost');
    const saved = process.env.ABIT_WEBHOOK_KEY; delete process.env.ABIT_WEBHOOK_KEY;
    const q1 = await apihost.runStored({name: 'abit-webhook', method: 'POST', q: '?key=wk', headers: {'content-type': 'application/json'}, body: '{}'});
    t.ok(q1.status === 503, 'chưa có cấu hình Abit → webhook để hàng chờ chạy sau (503)');
    if (saved != null) process.env.ABIT_WEBHOOK_KEY = saved;

    // Phía Vercel: hàm chuyển tiếp (giả _shared để không cần Firebase)
    const queued = [];
    const fake = {onVps: false, admin: {database: {ServerValue: {TIMESTAMP: 'ts'}}}, db: () => ({ref: p => ({push: () => ({key: 'k1', set: async v => { queued.push([p, v]); }})})})};
    const relayFile = path.join(__dirname, '../api/_relay.js'); delete require.cache[relayFile];
    const origLoad = Module._load; Module._load = function (req, parent, ...rest) { if (req === './_shared' && parent && parent.filename === relayFile) return fake; return origLoad.call(this, req, parent, ...rest); };
    try {
      process.env.VPS_API_BASE = base; const {relay} = require(relayFile);
      const mkRes = () => { const o = {statusCode: 0, h: {}, body: null, setHeader(k, v) { this.h[k.toLowerCase()] = v; }, end(b) { this.body = String(b); }}; return o; };
      // CRM qua Vercel → VPS
      let res1 = mkRes(); let done = await relay({method: 'POST', url: '/api/crm-usage?key=crmk', headers: {'content-type': 'application/json', host: 'x', 'x-forwarded-for': '1.2.3.4'}, body: {date: '2026-12-18', nicks: [{nick: 'Toàn', crm: 5}]}}, res1, 'crm-usage');
      t.ok(done && res1.statusCode === 200 && res1.h['x-relay'] === 'vps' && (await get('crmDaily/2026-12-18/toàn')).crm === 5, 'Vercel chuyển tiếp CRM sang VPS → ghi đúng kho VPS');
      // webhook dạng form: Vercel đã tách form thành object → ráp lại đúng dạng form
      await adm('set', {path: 'abitMap/AB88', value: 'inv1'});
      res1 = mkRes(); done = await relay({method: 'POST', url: '/api/abit-webhook?key=wk', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: {invoice_no: 'AB88', tracking_no: 'GHN999', donvi_vc: 'GHN'}}, res1, 'abit-webhook');
      t.ok(done && res1.statusCode === 200 && JSON.stringify(await get('packStatus/inv1/ship')).includes('GHN999'), 'Vercel chuyển tiếp webhook dạng form → VPS hiểu đúng');
      // VPS tắt → thử lại rồi cất hàng chờ, báo đã nhận
      process.env.VPS_API_BASE = 'http://127.0.0.1:1'; delete require.cache[relayFile]; const {relay: relayDown} = require(relayFile);
      res1 = mkRes(); const t0 = Date.now(); done = await relayDown({method: 'POST', url: '/api/abit-webhook?key=wk', headers: {'content-type': 'application/json'}, body: {invoice_no: 'AB1'}}, res1, 'abit-webhook', {queuedReply: {Received: 'true'}});
      t.ok(done && res1.statusCode === 202 && queued.length === 1 && queued[0][0] === 'relayQueue' && queued[0][1].name === 'abit-webhook' && queued[0][1].q === '?key=wk' && JSON.parse(res1.body).Received === 'true', 'VPS không trả lời → cất hàng chờ relayQueue, báo Abit đã nhận');
      t.ok(Date.now() - t0 < 13000, 'chờ thử lại không quá ~12 giây');
      // đang chạy TRÊN VPS → không chuyển tiếp
      fake.onVps = true; res1 = mkRes(); t.ok((await relayDown({method: 'POST', url: '/api/crm-usage', headers: {}, body: {}}, res1, 'crm-usage')) === false, 'trên VPS thì không chuyển tiếp (không lặp vòng)');
      fake.onVps = false; process.env.VPS_RELAY = '0'; t.ok((await relayDown({method: 'POST', url: '/api/crm-usage', headers: {}, body: {}}, mkRes(), 'crm-usage')) === false, 'VPS_RELAY=0 → tắt chuyển tiếp'); delete process.env.VPS_RELAY;
    } finally { Module._load = origLoad; delete process.env.VPS_API_BASE; delete require.cache[relayFile]; }
  } finally { srv.kill('SIGKILL'); abit.close(); fs.rmSync(dir, {recursive: true, force: true}); }
};
