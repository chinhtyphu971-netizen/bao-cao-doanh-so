// 🔀 CHẾ ĐỘ VPS cho app: thay firebase.database() / auth() / storage của app CHÍNH bằng máy chủ VPS.
// Nạp SAU các file firebase-*-compat.js và TRƯỚC mã app. App phụ ("datinao") vẫn dùng Firebase thật.
(function () {
  'use strict';
  if (!window.firebase || !window.FBClient) { console.error('[VPS] thiếu firebase hoặc FBClient'); return; }
  const HOST = window.VPS_HOST; const BASE = 'https://' + HOST;
  const F = window.FBClient, fb = window.firebase;
  const TOKEN_KEY = 'vps_token';
  let token = null; try { token = localStorage.getItem(TOKEN_KEY); } catch (e) {}

  // ---------- cơ sở dữ liệu ----------
  const transport = F.wsTransport('wss://' + HOST + '/ws', {onAuthFail: () => { try { localStorage.removeItem(TOKEN_KEY); } catch (e) {} token = null; setUser(null); }});
  const db = new F.Database(transport, BASE);
  const realDatabase = fb.database;
  const dbFn = function (app) { if (app && app.name && app.name !== '[DEFAULT]') return realDatabase.call(fb, app); return db; };
  Object.keys(realDatabase).forEach(k => { try { dbFn[k] = realDatabase[k]; } catch (e) {} });
  dbFn.ServerValue = F.ServerValue; dbFn.Reference = F.Reference; dbFn.Query = F.Query; dbFn.DataSnapshot = F.DataSnapshot; dbFn.Database = F.Database;
  dbFn.enableLogging = () => {};
  fb.database = dbFn;

  // ---------- đăng nhập ----------
  let user = null; const authCbs = [];
  const decode = t => { try { return JSON.parse(atob(t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { return null; } };
  function mkUser(t) { const j = decode(t); if (!j) return null; return {uid: j.uid, isAnonymous: false, getIdToken: () => Promise.resolve(token), getIdTokenResult: () => Promise.resolve({token, claims: {r: j.r}})}; }
  function setUser(u) { user = u; authCbs.slice().forEach(cb => { try { cb(user); } catch (e) { console.error(e); } }); }
  const anon = {uid: 'anon', isAnonymous: true, getIdToken: () => Promise.resolve('')};
  const auth = {
    get currentUser() { return user; },
    onAuthStateChanged(cb) { authCbs.push(cb); setTimeout(() => cb(user), 0); return () => { const i = authCbs.indexOf(cb); if (i >= 0) authCbs.splice(i, 1); }; },
    signInAnonymously() { if (!user) user = anon; return Promise.resolve({user}); },
    signInWithCustomToken(t) { token = t; try { localStorage.setItem(TOKEN_KEY, t); } catch (e) {} transport.setToken(t); setUser(mkUser(t)); return Promise.resolve({user}); },
    signOut() { token = null; try { localStorage.removeItem(TOKEN_KEY); } catch (e) {} transport.setToken(''); setUser(null); return Promise.resolve(); },
    setPersistence() { return Promise.resolve(); }
  };
  const realAuth = fb.auth;
  const authFn = function (app) { if (app && app.name && app.name !== '[DEFAULT]') return realAuth.call(fb, app); return auth; };
  Object.keys(realAuth || {}).forEach(k => { try { authFn[k] = realAuth[k]; } catch (e) {} });
  fb.auth = authFn;
  if (token && decode(token) && decode(token).exp > Date.now()) { user = mkUser(token); transport.setToken(token); } else transport.connect();

  // ---------- ảnh (thay Firebase Storage) ----------
  function stRef(p) {
    return {
      fullPath: p,
      child: c => stRef((p ? p + '/' : '') + c),
      putString(data, fmt) {
        return fetch(BASE + '/upload', {method: 'POST', headers: {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (token || '')}, body: JSON.stringify({path: p, dataUrl: data})})
          .then(r => r.json().then(j => { if (!r.ok) throw new Error(j.error || 'upload'); this._url = j.url; return {ref: this, metadata: {fullPath: p}}; }));
      },
      getDownloadURL() { return Promise.resolve(this._url || (BASE + '/files/' + p)); },
      delete() { return fetch(BASE + '/files/' + p, {method: 'DELETE', headers: {'Authorization': 'Bearer ' + (token || '')}}).then(() => undefined); }
    };
  }
  const storage = {ref: p => stRef(String(p || '').replace(/^\/+/, '')), refFromURL: u => stRef(String(u).replace(/^.*\/files\//, ''))};
  const storageFn = function () { return storage; };
  fb.storage = storageFn;
  const patchApp = app => { if (app && (!app.name || app.name === '[DEFAULT]') && !app.__vpsPatched) { app.__vpsPatched = true; app.storage = () => storage; app.database = () => db; app.auth = () => auth; } return app; };
  const realApp = fb.app.bind(fb); fb.app = function (name) { return patchApp(realApp(name)); };
  const realInit = fb.initializeApp.bind(fb); fb.initializeApp = function (cfg, name) { return patchApp(realInit(cfg, name)); };

  // ---------- gọi API: chuyển /api/* sang VPS ----------
  const realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    try { const u = typeof input === 'string' ? input : (input && input.url) || ''; if (/^\/api\//.test(u)) return realFetch(BASE + u, init); } catch (e) {}
    return realFetch(input, init);
  };
  window.VPS_MODE = true;
  console.log('[VPS] đang dùng máy chủ ' + HOST);
})();
