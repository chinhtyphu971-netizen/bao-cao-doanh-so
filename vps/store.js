// Kho dữ liệu dạng cây JSON (giống Firebase Realtime Database) — giữ trong RAM, ghi nhật ký (WAL) + ảnh chụp định kỳ ra đĩa
// 🩺 22/12: mỗi listener trước đây GIỮ NGUYÊN chuỗi JSON của từng mục (50 máy × data khách/đơn… → bộ nhớ 1,3GB, máy chủ nghẹt). Nay chỉ giữ MÃ BĂM 2×32 bit (gần như không trùng) để so thay đổi.
function H(str) { let a = 0x811c9dc5, b = 0x01000193 ^ str.length; for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b + c, 2654435761) ^ (b >>> 13); } return (a >>> 0).toString(36) + ':' + (b >>> 0).toString(36) + ':' + str.length; }
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const isEqQ = q => !!(q && q.by === 'child' && q.child && q.hs && q.he && q.sk == null && q.ek == null && !q.lf && !q.ll && C.cmpVal(q.sv, q.ev) === 0 && q.sv !== null && typeof q.sv !== 'object'); // truy vấn orderByChild(x).equalTo(v) đơn giản
const C = require('./core');

class Store {
  constructor(dir) {
    this.dir = dir; fs.mkdirSync(dir, {recursive: true});
    this.root = null; this.seq = 0; this.listeners = new Set(); // {path, parts, q, qid, send(msg), keys:Set|null, prim}
    this.snapFile = path.join(dir, 'snapshot.json.gz'); this.walFile = path.join(dir, 'wal.jsonl'); this.walPrev = path.join(dir, 'wal.prev.jsonl');
    this.load();
    this.wal = fs.openSync(this.walFile, 'a');
    this.walBytes = fs.statSync(this.walFile).size;
  }
  load() {
    const t0 = Date.now(); const B = this.boot = {at: t0, pid: process.pid, dir: this.dir, files: {}}; // 🩺 22/12: chẩn đoán lúc nạp (xem sysBoot)
    for (const [k, f] of [['snap', this.snapFile], ['walPrev', this.walPrev], ['wal', this.walFile], ['shutdown', path.join(this.dir, 'shutdown.json')]]) { try { const s = fs.statSync(f); B.files[k] = {size: s.size, mtime: s.mtimeMs}; } catch (e) {} }
    try { B.lastShutdown = JSON.parse(fs.readFileSync(path.join(this.dir, 'shutdown.json'), 'utf8')); } catch (e) {}
    try { const op = Number(fs.readFileSync(path.join(this.dir, 'pid'), 'utf8')); if (op && op !== process.pid) { B.prevPid = op; try { process.kill(op, 0); B.prevAlive = true; } catch (e) { B.prevAlive = false; } } } catch (e) {} // tiến trình cũ còn sống lúc tiến trình mới nạp? (2 tiến trình cùng ghi → mất dữ liệu)
    try { fs.writeFileSync(path.join(this.dir, 'pid'), String(process.pid)); } catch (e) {}
    if (fs.existsSync(this.snapFile)) { const j = JSON.parse(zlib.gunzipSync(fs.readFileSync(this.snapFile)).toString('utf8')); this.root = j.root || null; this.seq = j.seq || 0; B.snapSeq = this.seq; B.snapAt = j.at || null; }
    let n = 0; // WAL cũ (đang chụp dở lúc tắt) rồi WAL hiện tại — ghi lại theo thứ tự, bỏ qua thao tác đã có trong ảnh chụp
    for (const f of [this.walPrev, this.walFile]) {
      if (!fs.existsSync(f)) continue;
      const key = f === this.walPrev ? 'walPrev' : 'wal', R = B[key] = {lines: 0, applied: 0, skipped: 0, bad: 0, minS: null, maxS: null, lastT: null};
      for (const ln of fs.readFileSync(f, 'utf8').split('\n')) { if (!ln) continue; R.lines++; let op; try { op = JSON.parse(ln); } catch (e) { R.bad++; continue; } if (R.minS == null) R.minS = op.s; R.maxS = op.s; R.lastT = op.t || R.lastT; if (op.s <= this.seq) { R.skipped++; continue; } this.applyRaw(op.w); this.seq = op.s; n++; R.applied++; }
    }
    console.log(`[store] replay ${n} thao tác từ WAL`);
    B.seq = this.seq; B.ms = Date.now() - t0;
    console.log(`[store] nạp xong trong ${Date.now() - t0}ms, seq=${this.seq}`);
  }
  // ghi ảnh chụp toàn bộ + làm rỗng WAL — bản CHẶN (chỉ dùng khi tắt máy chủ / lệnh quản trị)
  snapshot() {
    const t0 = Date.now(); const mark = o => { try { fs.writeFileSync(path.join(this.dir, 'shutdown.json'), JSON.stringify(Object.assign({pid: process.pid, seq: this.seq, startAt: t0}, o))); } catch (e) {} };
    mark({stage: 'start'});
    const tmp = this.snapFile + '.tmp';
    fs.writeFileSync(tmp, zlib.gzipSync(JSON.stringify({seq: this.seq, at: Date.now(), root: this.root}), {level: 6}));
    fs.renameSync(tmp, this.snapFile);
    fs.closeSync(this.wal); fs.writeFileSync(this.walFile, ''); this.wal = fs.openSync(this.walFile, 'a'); this.walBytes = 0;
    try { fs.unlinkSync(this.walPrev); } catch (e) {}
    mark({stage: 'done', ms: Date.now() - t0});
  }
  // ⏱ ảnh chụp KHÔNG CHẶN (chạy định kỳ 15 phút): trước đây chụp cả kho 1 lèo → máy chủ đứng ~10 giây mỗi 15 phút
  // Cách làm: chuyển WAL hiện tại sang wal.prev, ghi ảnh chụp từng phần nhỏ (nhường lượt giữa các phần), nén ở luồng nền.
  // Trong lúc chụp vẫn có thao tác ghi → ảnh chụp có thể lẫn vài thao tác mới hơn seq0; khi nạp lại, các thao tác > seq0 (trong wal.prev + wal) được ghi lại đúng thứ tự → kết quả cuối vẫn đúng.
  snapshotAsync() {
    if (this._snapBusy) return this._snapBusy;
    this._snapBusy = this._snapRun().finally(() => { this._snapBusy = null; });
    return this._snapBusy;
  }
  async _snapRun() {
    const seq0 = this.seq, t0 = Date.now();
    // 1) tách WAL: thao tác từ giờ ghi vào wal.jsonl mới; phần cũ dồn vào wal.prev (giữ tới khi ảnh chụp xong)
    fs.closeSync(this.wal);
    if (fs.existsSync(this.walPrev)) { fs.appendFileSync(this.walPrev, fs.readFileSync(this.walFile)); fs.writeFileSync(this.walFile, ''); }
    else fs.renameSync(this.walFile, this.walPrev);
    this.wal = fs.openSync(this.walFile, 'a'); this.walBytes = 0;
    // 2) ghi ảnh chụp từng phần
    const tmp = this.snapFile + '.tmp', gz = zlib.createGzip({level: 6}), out = fs.createWriteStream(tmp);
    const done = new Promise((ok, bad) => { out.on('finish', ok); out.on('error', bad); gz.on('error', bad); });
    gz.pipe(out);
    const put = str => new Promise(ok => { if (gz.write(str)) setImmediate(ok); else gz.once('drain', () => setImmediate(ok)); });
    const SLICE = 500;
    await put(`{"seq":${seq0},"at":${t0},"root":`);
    if (!this.root || typeof this.root !== 'object') await put(JSON.stringify(this.root === undefined ? null : this.root));
    else {
      let firstTop = true; await put('{');
      for (const k of Object.keys(this.root)) {
        const v = this.root ? this.root[k] : undefined; if (v === undefined) continue;
        const kk = JSON.stringify(k);
        if (v === null || typeof v !== 'object' || Object.keys(v).length <= SLICE) { await put((firstTop ? '' : ',') + kk + ':' + JSON.stringify(v)); firstTop = false; continue; }
        await put((firstTop ? '' : ',') + kk + ':{'); firstTop = false;
        const ks = Object.keys(v); let first = true;
        for (let i = 0; i < ks.length; i += SLICE) {
          const node = this.root && this.root[k]; let buf = '';
          for (const ck of ks.slice(i, i + SLICE)) { const cv = node && typeof node === 'object' ? node[ck] : undefined; if (cv === undefined) continue; buf += (first ? '' : ',') + JSON.stringify(ck) + ':' + JSON.stringify(cv); first = false; }
          if (buf) await put(buf);
        }
        await put('}');
      }
      await put('}');
    }
    await put('}'); gz.end(); await done;
    fs.renameSync(tmp, this.snapFile);
    try { fs.unlinkSync(this.walPrev); } catch (e) {}
    this.lastSnap = {at: Date.now(), ms: Date.now() - t0, seq: seq0};
  }
  async backupAsync(destDir) { await this.snapshotAsync(); fs.mkdirSync(destDir, {recursive: true}); const f = path.join(destDir, 'snap-' + new Date().toISOString().slice(0, 13).replace(/[:T]/g, '-') + '.json.gz'); fs.copyFileSync(this.snapFile, f); return f; }
  backup(destDir) { fs.mkdirSync(destDir, {recursive: true}); const f = path.join(destDir, 'snap-' + new Date().toISOString().slice(0, 13).replace(/[:T]/g, '-') + '.json.gz'); fs.writeFileSync(f, zlib.gzipSync(JSON.stringify({seq: this.seq, at: Date.now(), root: this.root}))); return f; }

  get(p) { return C.getAt(this.root, C.splitPath(p)); }
  applyRaw(writes) { for (const [p, v] of writes) this.root = C.setAt(this.root, C.splitPath(p), C.clone(v)); }

  // writes: [[path, value(đã có thể chứa ServerValue)]] — ghi nguyên tử, trả về danh sách đã giải ServerValue
  write(writes, origin) {
    const now = Date.now();
    const resolved = writes.map(([p, v]) => {
      const parts = C.splitPath(p); let val = C.normalize(v);
      if (C.hasSV(val)) val = C.resolveSV(val, now, sub => C.getAt(this.root, parts.concat(sub)));
      return [C.joinPath(parts), val];
    });
    const auditCtx = this.audit && origin !== 'audit' ? this.audit.before(this, resolved) : null; // 📒 nhật ký cộng/trừ lượt quay
    this.applyRaw(resolved); this.seq++;
    const line = JSON.stringify({s: this.seq, t: now, w: resolved}) + '\n';
    fs.writeSync(this.wal, line); this.walBytes += line.length;
    if (this.walBytes > 64 * 1024 * 1024 && !this._snapBusy) this.snapshotAsync().catch(e => console.error('snapshot', e));
    this.idxTouch(resolved.map(x => x[0]));
    this.notify(resolved.map(x => x[0]));
    if (this.onWrite) { try { this.onWrite(resolved, origin); } catch (e) { console.error('onWrite', e); } }
    if (auditCtx) { try { this.audit.after(this, auditCtx, origin); } catch (e) { console.error('audit', e); } }
    return resolved;
  }
  set(p, v, origin) { return this.write([[p, v]], origin); }
  update(p, obj, origin) { const base = C.splitPath(p); const w = Object.keys(obj || {}).map(k => [C.joinPath(base.concat(C.splitPath(k))), obj[k]]); return w.length ? this.write(w, origin) : []; }
  // transaction kiểu so khớp: chỉ ghi khi giá trị hiện tại có hash = expect
  // khi đang đồng bộ với Firebase: casImpl chạy giao dịch trên Firebase
  casAsync(p, expectHash, v, origin) { return this.casImpl ? this.casImpl(p, expectHash, v) : Promise.resolve(this.cas(p, expectHash, v, origin)); }
  cas(p, expectHash, v, origin) { const cur = this.get(p); if (C.hashOf(cur) !== expectHash) return {ok: false, cur}; const r = this.write([[p, v]], origin); return {ok: true, val: r[0][1]}; }

  // ===== Lắng nghe =====
  // trạng thái mỗi listener: với truy vấn/obj → map key → chuỗi JSON (để biết con nào đổi); giá trị đơn → JSON
  evalListener(L) {
    const v = C.getAt(this.root, L.parts);
    if (!C.hasQuery(L.q)) {
      if (v === null || typeof v !== 'object') return {prim: true, v};
      return {prim: false, entries: Object.keys(v).map(k => [k, v[k]])};
    }
    if (isEqQ(L.q)) { const r = this.eqQuery(L.path, L.q); return {prim: false, entries: r ? Object.entries(r) : []}; } // ⚡ 23/12: truy vấn "bằng" dùng chỉ mục
    return {prim: false, entries: C.runQuery(v, L.q)};
  }
  addListener(L) {
    L.parts = C.splitPath(L.path); L.path = C.joinPath(L.parts);
    const r = this.evalListener(L);
    if (r.prim) { L.prim = true; L.cur = JSON.stringify(r.v); L.send({t: 'd', q: L.qid, v: r.v}); }
    else { L.prim = false; L.cur = new Map(); const o = {}; for (const [k, v] of r.entries) { L.cur.set(k, H(JSON.stringify(v))); o[k] = v; } L.send({t: 'd', q: L.qid, v: r.entries.length ? o : null}); }
    this.listeners.add(L);
  }
  removeListener(L) { this.listeners.delete(L); }
  // ⚡ 22/12: CHỈ MỤC cho truy vấn "bằng" (orderByChild(x).equalTo(v)) — vd MKT nhập data kiểm tra trùng SĐT: trước đây mỗi SĐT quét toàn bộ kho data
  // (~45ms/lần, 100 SĐT × 3 truy vấn = vài chục giây và làm nghẽn cả máy chủ). Nay tra chỉ mục ~0,1ms; tự cập nhật theo từng data thay đổi.
  eqQuery(path, q) {
    const parts = C.splitPath(path), p = C.joinPath(parts), id = p + '|' + q.child; this.eqIdx = this.eqIdx || new Map();
    let X = this.eqIdx.get(id);
    if (!X) { X = {path: p, depth: parts.length, q: {by: 'child', child: q.child}, by: new Map(), kv: new Map()}; const base = C.getAt(this.root, parts);
      if (base && typeof base === 'object') for (const k of Object.keys(base)) this._idxSet(X, k, base[k]);
      this.eqIdx.set(id, X); }
    const tag = v => typeof v + ':' + String(v); const keys = X.by.get(tag(q.sv)); if (!keys || !keys.size) return null;
    const base = C.getAt(this.root, parts) || {}; const out = {};
    for (const k of [...keys].sort(C.cmpKey)) if (base[k] !== undefined) out[k] = base[k];
    return Object.keys(out).length ? out : null;
  }
  _idxSet(X, k, v) { const tag = x => typeof x + ':' + String(x); const old = X.kv.get(k);
    if (old !== undefined) { const s = X.by.get(old); if (s) { s.delete(k); if (!s.size) X.by.delete(old); } X.kv.delete(k); }
    if (v === undefined || v === null) return; const sv = C.sortKeyOf(X.q, k, v); if (sv === null || sv === undefined) return;
    const t = tag(sv); X.kv.set(k, t); let s = X.by.get(t); if (!s) X.by.set(t, s = new Set()); s.add(k); }
  idxTouch(paths) { if (!this.eqIdx || !this.eqIdx.size) return;
    for (const [id, X] of this.eqIdx) for (const p of paths) {
      if (C.isAncestorOrSelf(p, X.path)) { this.eqIdx.delete(id); break; } // ghi đè cả nhánh → bỏ chỉ mục, lần sau dựng lại
      if (C.isAncestorOrSelf(X.path, p)) { const k = C.splitPath(p)[X.depth]; const base = C.getAt(this.root, C.splitPath(X.path)); this._idxSet(X, k, base && typeof base === 'object' ? base[k] : undefined); } } }
  notify(paths) {
    for (const L of this.listeners) {
      let hit = false; for (const p of paths) { if (C.isAncestorOrSelf(p, L.path) || C.isAncestorOrSelf(L.path, p)) { hit = true; break; } }
      if (!hit) continue;
      const t0 = process.hrtime.bigint();
      try { this.diffListener(L, paths); } catch (e) { console.error('notify', e); }
      try { const k = L.path + (L.q ? '?' : ''), P = this.perf || (this.perf = new Map()), x = P.get(k) || {ms: 0, n: 0}; x.ms += Number(process.hrtime.bigint() - t0) / 1e6; x.n++; P.set(k, x); } catch (e) {} // 🩺 22/12: đo thời gian tính lại theo từng đường lắng nghe
    }
  }
  diffListener(L, paths) {
    // thay đổi nằm SÂU dưới listener & không có truy vấn giới hạn → chỉ tính lại các con bị chạm
    // ⚡ 23/12: chỉ xét các đường ghi CHẠM listener này — trước đây 1 lần ghi nhiều nhánh (vd chốt data: leads/… + invoices/… cùng lúc) làm mọi listener data tính lại TOÀN BỘ kho (~23ms × vài chục listener mỗi lần ghi → máy chủ chậm 13:33 23/12)
    const rel = paths.filter(p => C.isAncestorOrSelf(p, L.path) || C.isAncestorOrSelf(L.path, p));
    const deepOnly = !L.prim && rel.length > 0 && rel.every(p => C.splitPath(p).length > L.parts.length && C.isAncestorOrSelf(L.path, p));
    if (deepOnly && !(L.q && (L.q.lf || L.q.ll))) {
      const touched = new Set(rel.map(p => C.splitPath(p)[L.parts.length]));
      const base = C.getAt(this.root, L.parts); const ch = [];
      for (const k of touched) {
        const v = base && typeof base === 'object' ? (base[k] === undefined ? null : base[k]) : null;
        const inQ = v !== null && (!C.hasQuery(L.q) || C.inRange(L.q, k, C.sortKeyOf(L.q, k, v)));
        const prev = L.cur.get(k);
        if (inQ) { const s = H(JSON.stringify(v)); if (s !== prev) { L.cur.set(k, s); ch.push([k, v]); } }
        else if (prev !== undefined) { L.cur.delete(k); ch.push([k, null]); }
      }
      if (ch.length) L.send({t: 'c', q: L.qid, c: ch});
      return;
    }
    const r = this.evalListener(L);
    if (r.prim || L.prim) {
      const v = r.prim ? r.v : (r.entries.length ? Object.fromEntries(r.entries) : null);
      const s = JSON.stringify(v);
      if (r.prim) { if (s !== L.cur || !L.prim) { L.prim = true; L.cur = s; L.send({t: 'd', q: L.qid, v}); } return; }
      L.prim = false; L.cur = new Map(r.entries.map(([k, x]) => [k, H(JSON.stringify(x))])); L.send({t: 'd', q: L.qid, v}); return;
    }
    const next = new Map(); const ch = [];
    for (const [k, v] of r.entries) { const s = H(JSON.stringify(v)); next.set(k, s); if (L.cur.get(k) !== s) ch.push([k, v]); }
    for (const k of L.cur.keys()) if (!next.has(k)) ch.push([k, null]);
    L.cur = next;
    if (ch.length) L.send({t: 'c', q: L.qid, c: ch});
  }
}
module.exports = Store;
module.exports.isEqQ = isEqQ;
