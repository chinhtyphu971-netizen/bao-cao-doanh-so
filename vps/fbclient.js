// Thư viện thay "firebase.database()" — CÙNG CÁCH GỌI với Firebase compat (ref/child/on/once/set/update/transaction/orderByChild…)
// nhưng nói chuyện với máy chủ VPS. Dùng được cả trên trình duyệt (WebSocket) và trong Node (gọi thẳng kho dữ liệu).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core'));
  else root.FBClient = factory(root.FBCore);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  const nowMs = () => Date.now();
  const SV = {TIMESTAMP: {'.sv': 'timestamp'}, increment: n => ({'.sv': {increment: n}})};

  // ================= DataSnapshot =================
  class DataSnapshot {
    constructor(ref, raw, q) { this.ref = ref; this._raw = raw === undefined ? null : raw; this._q = q || null; this.key = ref.key; }
    val() { return C.toVal(C.clone(this._raw)); }
    exportVal() { return this.val(); }
    toJSON() { return this.val(); }
    exists() { return this._raw !== null; }
    child(p) { const parts = C.splitPath(p); return new DataSnapshot(this.ref.child(p), C.getAt(this._raw, parts), null); }
    hasChild(p) { return C.getAt(this._raw, C.splitPath(p)) !== null; }
    hasChildren() { return this._raw !== null && typeof this._raw === 'object' && Object.keys(this._raw).length > 0; }
    numChildren() { return this._raw !== null && typeof this._raw === 'object' ? Object.keys(this._raw).length : 0; }
    get size() { return this.numChildren(); }
    forEach(cb) {
      if (this._raw === null || typeof this._raw !== 'object') return false;
      const entries = C.sortEntries(this._q, Object.keys(this._raw).map(k => [k, this._raw[k]]));
      for (const [k, v] of entries) { if (cb(new DataSnapshot(this.ref.child(k), v, null)) === true) return true; }
      return false;
    }
    getPriority() { return null; }
  }

  // ================= Query / Reference =================
  class Query {
    constructor(db, parts, q) { this._db = db; this._parts = parts; this._q = q || null; }
    get ref() { return new Reference(this._db, this._parts); }
    get _path() { return C.joinPath(this._parts); }
    _with(patch) { return new Query(this._db, this._parts, Object.assign({}, this._q || {}, patch)); }
    orderByChild(c) { return this._with({by: 'child', child: String(c)}); }
    orderByKey() { return this._with({by: 'key'}); }
    orderByValue() { return this._with({by: 'value'}); }
    orderByPriority() { return this._with({by: 'key'}); }
    startAt(v, k) { return this._with({hs: 1, sv: v === undefined ? null : v, sk: k == null ? null : String(k)}); }
    startAfter(v, k) { return this.startAt(v, k); }
    endAt(v, k) { return this._with({he: 1, ev: v === undefined ? null : v, ek: k == null ? null : String(k)}); }
    endBefore(v, k) { return this.endAt(v, k); }
    equalTo(v, k) { return this._with({hs: 1, sv: v, sk: k == null ? null : String(k), he: 1, ev: v, ek: k == null ? null : String(k)}); }
    limitToFirst(n) { return this._with({lf: n | 0, ll: 0}); }
    limitToLast(n) { return this._with({ll: n | 0, lf: 0}); }
    toString() { return this._db._url + C.joinPath(this._parts).replace(/^\//, '/'); }
    isEqual(o) { return !!o && o._db === this._db && C.joinPath(o._parts) === C.joinPath(this._parts) && C.queryId(o._q) === C.queryId(this._q); }
    on(event, cb, cancelCb, ctx) {
      if (typeof cancelCb === 'object' && cancelCb) { ctx = cancelCb; cancelCb = null; }
      this._db._on(this, event, cb, cancelCb, ctx); return cb;
    }
    off(event, cb, ctx) { this._db._off(this, event, cb, ctx); }
    once(event, cb, failCb, ctx) {
      event = event || 'value';
      const p = event === 'value' ? this._db._getOnce(this) : new Promise((ok, bad) => {
        const self = this; const h = function (snap, prev) { self.off(event, h); ok(snap); }; this.on(event, h, bad);
      });
      if (typeof cb === 'function') p.then(s => cb.call(ctx || null, s)).catch(e => { if (typeof failCb === 'function') failCb(e); });
      return p;
    }
    get(){ return this.once('value'); }
    keepSynced() {}
  }
  class Reference extends Query {
    constructor(db, parts) { super(db, parts, null); }
    get key() { return this._parts.length ? this._parts[this._parts.length - 1] : null; }
    get parent() { return this._parts.length ? new Reference(this._db, this._parts.slice(0, -1)) : null; }
    get root() { return new Reference(this._db, []); }
    get ref() { return this; }
    child(p) { return new Reference(this._db, this._parts.concat(C.splitPath(p))); }
    _done(p, onComplete) { if (typeof onComplete === 'function') p.then(() => onComplete(null), e => onComplete(e)); return p; }
    set(value, onComplete) { return this._done(this._db._write([[this._path, value]]), onComplete); }
    setWithPriority(value, pr, onComplete) { return this.set(value, onComplete); }
    update(obj, onComplete) {
      const w = Object.keys(obj || {}).map(k => [C.joinPath(this._parts.concat(C.splitPath(k))), obj[k]]);
      return this._done(w.length ? this._db._write(w) : Promise.resolve(), onComplete);
    }
    remove(onComplete) { return this.set(null, onComplete); }
    push(value, onComplete) {
      const ref = this.child(C.pushId(nowMs() + this._db._offset));
      if (value === undefined) { const t = Promise.resolve(ref); ref.then = t.then.bind(t); ref.catch = t.catch.bind(t); return ref; }
      const plain = this.child(ref.key); // 18/12: trả về ref THƯỜNG (không có .then) — trả chính ref có .then làm Promise tự chờ chính nó → treo mãi
      const p = ref.set(value, onComplete).then(() => plain); ref.then = p.then.bind(p); ref.catch = p.catch.bind(p); return ref;
    }
    transaction(fn, onComplete, applyLocally) { const p = this._db._transaction(this, fn); if (typeof onComplete === 'function') p.then(r => onComplete(null, r.committed, r.snapshot), e => onComplete(e, false, null)); return p; }
    onDisconnect() { const self = this; return {set: v => Promise.resolve(), update: v => Promise.resolve(), remove: () => Promise.resolve(), cancel: () => Promise.resolve()}; }
  }

  // ================= View (bộ nhớ đệm cho 1 truy vấn đang lắng nghe) =================
  class View {
    constructor(db, parts, q) { this.db = db; this.parts = parts; this.path = C.joinPath(parts); this.q = C.hasQuery(q) ? q : null; this.key = this.path + '|' + C.queryId(this.q); this.data = null; this.ready = false; this.cbs = []; this.qid = ++db._qseq; this.waiters = []; }
    snapshot() { return new DataSnapshot(new Reference(this.db, this.parts), this.data, this.q); }
    ordered(obj) { return obj && typeof obj === 'object' ? C.sortEntries(this.q, Object.keys(obj).map(k => [k, obj[k]])) : []; }
    // áp thay đổi con (k → v | null) rồi bắn sự kiện
    applyChildren(changes, isFull) {
      const before = this.data;
      let next;
      if (isFull) next = changes;
      else {
        next = (before && typeof before === 'object') ? Object.assign({}, before) : {};
        for (const [k, v] of changes) { if (v === null) delete next[k]; else next[k] = v; }
        if (!Object.keys(next).length) next = null;
      }
      const wasReady = this.ready; this.ready = true; this.data = next;
      this.fire(before, next, wasReady);
      const w = this.waiters; this.waiters = []; w.forEach(f => f());
    }
    fire(before, next, wasReady) {
      if (!this.cbs.length) return;
      const same = wasReady && C.deepEq(before, next);
      const bObj = before && typeof before === 'object' ? before : {}, nObj = next && typeof next === 'object' ? next : {};
      const childCbs = this.cbs.filter(c => c.event !== 'value');
      if (childCbs.length && !same) {
        const ord = this.ordered(nObj); let prev = null; const prevOf = {};
        for (const [k] of ord) { prevOf[k] = prev; prev = k; }
        for (const k of Object.keys(bObj)) if (!(k in nObj)) this.emit('child_removed', new DataSnapshot(new Reference(this.db, this.parts.concat(k)), bObj[k], null), null);
        for (const [k, v] of ord) {
          if (!(k in bObj) || !wasReady) this.emit('child_added', new DataSnapshot(new Reference(this.db, this.parts.concat(k)), v, null), prevOf[k]);
          else if (!C.deepEq(bObj[k], v)) this.emit('child_changed', new DataSnapshot(new Reference(this.db, this.parts.concat(k)), v, null), prevOf[k]);
        }
      }
      if (!same || !wasReady) this.emit('value', this.snapshot(), null, !wasReady);
    }
    emit(event, snap, prev, onlyNew) {
      for (const c of this.cbs.slice()) {
        if (c.event !== event) continue;
        if (onlyNew === false) {}
        try { c.cb.call(c.ctx || null, snap, prev); } catch (e) { console.error(e); }
      }
    }
    // giá trị mới tại đường dẫn của view sau 1 lần ghi cục bộ (để cập nhật ngay trên máy, không chờ máy chủ)
    localApply(wPath, val) {
      const wp = C.splitPath(wPath);
      if (C.isAncestorOrSelf(wPath, this.path)) { // ghi ở trên (hoặc đúng) view → thay cả cây
        const sub = C.getAt(val, this.parts.slice(wp.length));
        if (!this.q) { this.applyChildren(sub, true); return; }
        const r = C.runQuery(sub, this.q); this.applyChildren(r.length ? Object.fromEntries(r) : null, true); return;
      }
      if (!C.isAncestorOrSelf(this.path, wPath)) return;
      const rel = wp.slice(this.parts.length); const k = rel[0];
      if (this.data !== null && typeof this.data !== 'object') { this.applyChildren(C.setAt(C.clone(this.data), rel, val), true); return; }
      if (rel.length > 1 && !(this.data && this.data[k] !== undefined)) return; // con chưa có trong bộ nhớ đệm → chờ máy chủ gửi bản đầy đủ
      const cur = this.data && this.data[k] !== undefined ? C.clone(this.data[k]) : null;
      const nv = rel.length === 1 ? val : C.setAt(cur, rel.slice(1), val);
      if (this.q) { const inQ = nv !== null && C.inRange(this.q, k, C.sortKeyOf(this.q, k, nv)); if (!inQ && !(this.data && k in this.data)) return; this.applyChildren([[k, inQ ? nv : null]], false); return; }
      this.applyChildren([[k, nv]], false);
    }
  }

  // ================= Database =================
  class Database {
    constructor(transport, url) {
      this._t = transport; this._url = url || 'https://vps'; this._views = new Map(); this._byQid = new Map(); this._qseq = 0; this._offset = 0; this._connected = false; this._infoCbs = [];
      this._bytes = 0; const self = this;
      this._delegate = {_repoInternal: {stats_: {get() { return {bytes_received: self._bytes}; }}}};
      transport.onMessage = m => this._onMsg(m);
      transport.onState = (on, offset) => { this._connected = on; if (offset !== undefined) this._offset = offset; this._fireInfo(); if (on) this._resubscribe(); };
      transport.onBytes = n => { this._bytes += n; };
    }
    ref(p) { return new Reference(this, C.splitPath(p || '')); }
    refFromURL(u) { return this.ref(String(u).replace(/^https?:\/\/[^/]+/, '')); }
    goOnline() { this._t.connect && this._t.connect(); }
    goOffline() { this._t.disconnect && this._t.disconnect(); }
    _fireInfo() { for (const c of this._infoCbs.slice()) this._emitInfo(c); }
    _emitInfo(c) { const v = c.what === 'connected' ? this._connected : (c.what === 'serverTimeOffset' ? this._offset : null); try { c.cb.call(c.ctx || null, new DataSnapshot(this.ref('.info/' + c.what), v, null)); } catch (e) { console.error(e); } }
    _viewFor(qry, create) {
      const key = C.joinPath(qry._parts) + '|' + C.queryId(C.hasQuery(qry._q) ? qry._q : null);
      let v = this._views.get(key);
      if (!v && create) { v = new View(this, qry._parts, qry._q); this._views.set(key, v); this._byQid.set(v.qid, v); this._t.listen(v.qid, v.path, v.q); }
      return v;
    }
    _on(qry, event, cb, cancelCb, ctx) {
      if (qry._parts[0] === '.info') { const c = {what: qry._parts[1], cb, ctx}; this._infoCbs.push(c); if (event === 'value') setTimeout(() => this._emitInfo(c), 0); return; }
      const v = this._viewFor(qry, true); const c = {event, cb, ctx, cancelCb}; v.cbs.push(c);
      if (v.ready) setTimeout(() => { // lắng nghe thêm vào view đã có dữ liệu → bắn ngay trạng thái hiện tại cho riêng cb này
        if (!v.cbs.includes(c)) return;
        if (event === 'value') { try { cb.call(ctx || null, v.snapshot(), null); } catch (e) { console.error(e); } }
        else if (event === 'child_added') { let prev = null; for (const [k, val] of v.ordered(v.data)) { try { cb.call(ctx || null, new DataSnapshot(new Reference(this, v.parts.concat(k)), val, null), prev); } catch (e) { console.error(e); } prev = k; } }
      }, 0);
    }
    _off(qry, event, cb, ctx) {
      if (qry._parts[0] === '.info') { this._infoCbs = this._infoCbs.filter(c => !((!cb || c.cb === cb))); return; }
      const v = this._viewFor(qry, false); if (!v) return;
      v.cbs = v.cbs.filter(c => !((!event || c.event === event) && (!cb || c.cb === cb) && (!ctx || c.ctx === ctx)));
      if (!v.cbs.length) { this._views.delete(v.key); this._byQid.delete(v.qid); this._t.unlisten(v.qid); }
    }
    _resubscribe() { for (const v of this._views.values()) this._t.listen(v.qid, v.path, v.q); }
    _onMsg(m) {
      const v = this._byQid.get(m.q); if (!v) return;
      if (m.t === 'd') v.applyChildren(m.v === undefined ? null : m.v, true);
      else if (m.t === 'c') v.applyChildren(m.c, false);
    }
    _cachedAt(parts) { // có view (không truy vấn) đã sẵn dữ liệu bao trùm đường dẫn này?
      for (let i = parts.length; i >= 0; i--) { const v = this._views.get(C.joinPath(parts.slice(0, i)) + '|default'); if (v && v.ready) return {hit: true, val: C.getAt(v.data, parts.slice(i))}; }
      return {hit: false};
    }
    _getOnce(qry) {
      const parts = qry._parts;
      if (parts[0] === '.info') return Promise.resolve(new DataSnapshot(qry.ref, parts[1] === 'connected' ? this._connected : this._offset, null));
      const hasQ = C.hasQuery(qry._q);
      const v = this._viewFor(qry, false); if (v && v.ready) return Promise.resolve(v.snapshot());
      if (!hasQ) { const c = this._cachedAt(parts); if (c.hit) return Promise.resolve(new DataSnapshot(qry.ref, c.val, null)); }
      return this._t.get(C.joinPath(parts), hasQ ? qry._q : null).then(val => new DataSnapshot(qry.ref, val, hasQ ? qry._q : null));
    }
    _localResolve(path, val) { const parts = C.splitPath(path); const c = this._cachedAt(parts); return C.resolveSV(C.normalize(val), nowMs() + this._offset, sub => { const r = this._cachedAt(parts.concat(sub)); return r.hit ? r.val : 0; }); }
    _write(writes) {
      for (const [p] of writes) { if (C.splitPath(p).some(s => !C.validKey(s))) return Promise.reject(new Error('Khoá không hợp lệ: ' + p)); }
      // cập nhật ngay trên máy (giống Firebase): mọi view liên quan
      try {
        const local = writes.map(([p, v]) => { const n = C.normalize(v); return [p, C.hasSV(n) ? this._localResolve(p, n) : n]; });
        for (const view of this._views.values()) for (const [p, v] of local) { if (C.isAncestorOrSelf(p, view.path) || C.isAncestorOrSelf(view.path, p)) { if (view.ready) view.localApply(p, v); } }
      } catch (e) { console.error('local apply', e); }
      return this._t.write(writes.map(([p, v]) => [C.normPath(p), C.normalize(v)]));
    }
    async _transaction(ref, fn) {
      const path = C.joinPath(ref._parts);
      let cur; const c = this._cachedAt(ref._parts); cur = c.hit ? c.val : await this._t.get(path, null);
      for (let i = 0; i < 30; i++) {
        const nv = fn(C.toVal(C.clone(cur)));
        if (nv === undefined) return {committed: false, snapshot: new DataSnapshot(ref, cur, null)};
        const r = await this._t.cas(path, C.hashOf(cur), C.normalize(nv));
        if (r.committed) { try { for (const view of this._views.values()) if (view.ready && (C.isAncestorOrSelf(path, view.path) || C.isAncestorOrSelf(view.path, path))) view.localApply(path, r.v === undefined ? null : r.v); } catch (e) {} return {committed: true, snapshot: new DataSnapshot(ref, r.v === undefined ? null : r.v, null)}; }
        cur = r.v === undefined ? null : r.v;
      }
      throw new Error('maxretry');
    }
  }

  // ================= 🏷️ 15/12: CHẶN APP BẢN CŨ =================
  // Gửi số bản app khi đăng nhập ws. Máy chủ thấy bản < system/minBuild → từ chối GHI và báo {t:'old'} → app tự tải lại bản mới (tối đa 2 lần / 10 phút, quá thì hiện bảng bắt bấm tải lại)
  function appBuild() { try { return (typeof window !== 'undefined' && window.__APP_BUILD) || ''; } catch (e) { return ''; } }
  function oldBuild(min) {
    if (typeof document === 'undefined') return;
    let n = 0, at = 0; try { const o = JSON.parse(sessionStorage.getItem('oldBuildReload') || '{}'); n = Number(o.n) || 0; at = Number(o.at) || 0; } catch (e) {}
    if (Date.now() - at > 600000) n = 0;
    if (n < 2) { try { sessionStorage.setItem('oldBuildReload', JSON.stringify({n: n + 1, at: Date.now()})); } catch (e) {} const u = new URL(location.href); u.searchParams.set('v', String(Date.now())); location.replace(u.toString()); return; }
    if (document.getElementById('oldBuildBox')) return;
    const el = document.createElement('div'); el.id = 'oldBuildBox';
    el.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(6,10,20,.88);display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;';
    el.innerHTML = '<div style="background:#16213a;color:#fff;max-width:380px;margin:16px;padding:22px;border-radius:14px;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.5)"><div style="font-size:40px">🔄</div><h2 style="margin:8px 0">App đã có bản mới</h2><div style="font-size:15px;opacity:.9;margin-bottom:14px">Máy bạn đang dùng bản cũ (' + (appBuild() || 'không rõ') + ') nên tạm thời không lưu được dữ liệu. Bấm nút dưới để tải bản mới' + (min ? ' (' + min + ')' : '') + '.</div><button style="background:#3b82f6;color:#fff;border:0;border-radius:10px;padding:10px 22px;font-size:16px;cursor:pointer" onclick="try{sessionStorage.removeItem(\'oldBuildReload\')}catch(e){};var u=new URL(location.href);u.searchParams.set(\'v\',Date.now());location.replace(u.toString())">Tải bản mới</button></div>';
    document.body.appendChild(el);
  }

  // ================= Đường truyền WebSocket (trình duyệt) =================
  function wsTransport(url, opts) {
    opts = opts || {};
    const t = {onMessage: null, onState: null, onBytes: null};
    let ws = null, open = false, authed = false, token = null, rid = 0, backoff = 500, closedByUser = false;
    const pending = new Map(), listens = new Map(), queue = [];
    const sendRaw = m => { const s = JSON.stringify(m); if (ws && open && (authed || m.t === 'auth' || m.t === 'ping')) { ws.send(s); return true; } return false; };
    const request = m => new Promise((ok, bad) => { m.id = ++rid; pending.set(m.id, {ok, bad, m}); if (!sendRaw(m)) queue.push(m); });
    // 📴 22/12: HỘP THƯ CHỜ GỬI — mọi thay đổi (nhập data, sửa, chấm…) được lưu vào máy (localStorage) cho tới khi máy chủ xác nhận.
    // Mất mạng → vẫn hiện ngay trên app; có mạng lại → tự gửi. Lỡ tải lại / tắt app lúc mất mạng → mở lại vẫn gửi tiếp (giữ tối đa 24 giờ).
    const OB_KEY = 'vps_outbox_v1', OB_MAX = 300000;
    const obLoad = () => { try { const a = JSON.parse(localStorage.getItem(OB_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
    const obSave = () => { try { if (outbox.length) localStorage.setItem(OB_KEY, JSON.stringify(outbox)); else localStorage.removeItem(OB_KEY); } catch (e) {} };
    let outbox = obLoad().filter(x => x && Array.isArray(x.w) && Date.now() - (x.at || 0) < 24 * 3600000), obSeq = Date.now();
    const obDone = k => { const n = outbox.length; outbox = outbox.filter(x => x.k !== k); if (outbox.length !== n) obSave(); };
    const sendWrite = (w, k) => request({t: 'w', w}).then(r => { obDone(k); return r; }, e => { if (e && e.code) obDone(k); throw e; }); // máy chủ từ chối hẳn (quyền, khoá…) → bỏ; mất mạng thì giữ lại
    if (outbox.length) setTimeout(() => { for (const x of outbox.slice()) sendWrite(x.w, x.k).catch(() => {}); }, 0); // gửi nốt các thay đổi còn treo từ lần mở trước
    function flush() { while (queue.length && authed) { const m = queue.shift(); if (!pending.has(m.id) && m.id) continue; sendRaw(m); } }
    function connect() {
      closedByUser = false; if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
      ws = new WebSocket(url); open = false; authed = false;
      ws.onopen = () => { open = true; backoff = 500; if (token) sendRaw({t: 'auth', token, b: appBuild()}); };
      ws.onmessage = ev => {
        const data = typeof ev.data === 'string' ? ev.data : ''; if (t.onBytes) t.onBytes(data.length);
        let m; try { m = JSON.parse(data); } catch (e) { return; }
        if (m.t === 'hello') { t._offset = m.now - Date.now(); return; }
        if (m.t === 'auth') {
          authed = !!m.ok;
          if (authed) { for (const [q, L] of listens) sendRaw({t: 'l', q, p: L.p, o: L.o}); for (const P of pending.values()) if (!queue.includes(P.m)) queue.push(P.m); flush(); if (t.onState) t.onState(true, t._offset); }
          else if (opts.onAuthFail) opts.onAuthFail();
          return;
        }
        if (m.t === 'r') { const P = pending.get(m.id); if (!P) return; pending.delete(m.id); if (m.ok) P.ok(m); else { const e = new Error(m.err || 'error'); e.code = m.err; P.bad(e); } return; }
        if (m.t === 'pong') return;
        if (m.t === 'old') { oldBuild(m.min); return; }
        if (t.onMessage) t.onMessage(m);
      };
      ws.onclose = () => { const was = authed; open = false; authed = false; if (was && t.onState) t.onState(false); if (!closedByUser) { setTimeout(connect, backoff); backoff = Math.min(backoff * 2, 15000); } };
      ws.onerror = () => {};
    }
    t.connect = connect;
    t.disconnect = () => { closedByUser = true; try { ws && ws.close(); } catch (e) {} };
    t.setToken = tok => { token = tok; authed = false; if (ws && open) sendRaw({t: 'auth', token, b: appBuild()}); else connect(); };
    t.listen = (q, p, o) => { listens.set(q, {p, o}); sendRaw({t: 'l', q, p, o}); };
    t.unlisten = q => { listens.delete(q); sendRaw({t: 'u', q}); };
    t.get = (p, o) => request({t: 'g', p, o}).then(r => r.v === undefined ? null : r.v);
    t.write = w => { const k = ++obSeq; let big = false; try { big = JSON.stringify(w).length > OB_MAX; } catch (e) {} if (!big) { outbox.push({k, w, at: Date.now()}); obSave(); } return sendWrite(w, k).then(() => undefined); };
    t.outboxCount = () => outbox.length;
    t.cas = (p, h, v) => request({t: 'x', p, h, v}).then(r => ({committed: !!r.committed, v: r.v}));
    setInterval(() => { if (ws && open) try { ws.send('{"t":"ping"}'); } catch (e) {} }, 25000);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden && (!ws || ws.readyState > 1)) connect(); });
    return t;
  }

  // ================= Đường truyền trực tiếp (Node, chạy cùng máy chủ) =================
  function directTransport(store) {
    const t = {onMessage: null, onState: null, onBytes: null}; const L = new Map();
    t.listen = (q, p, o) => { if (L.has(q)) store.removeListener(L.get(q)); const l = {path: p, q: o || null, qid: q, send: m => setImmediate(() => t.onMessage && t.onMessage(m))}; L.set(q, l); store.addListener(l); };
    t.unlisten = q => { const l = L.get(q); if (l) { store.removeListener(l); L.delete(q); } };
    t.get = (p, o) => { const v = store.get(p); if (o && C.hasQuery(o)) { const r = C.runQuery(v, o); return Promise.resolve(r.length ? C.clone(Object.fromEntries(r)) : null); } return Promise.resolve(C.clone(v)); };
    t.write = w => { store.write(w, 'srv'); return Promise.resolve(); };
    t.cas = (p, h, v) => store.casAsync(p, h, v, 'srv').then(r => ({committed: r.ok, v: C.clone(r.ok ? r.val : r.cur)}));
    setImmediate(() => t.onState && t.onState(true, 0));
    return t;
  }

  return {Database, Reference, Query, DataSnapshot, ServerValue: SV, wsTransport, directTransport};
});
