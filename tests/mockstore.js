// Kho dữ liệu giả (giống store của VPS: get / set / update theo đường dẫn)
module.exports = function mockStore(init) {
  const root = JSON.parse(JSON.stringify(init || {}));
  const parts = p => String(p || '').split('/').filter(Boolean);
  const get = p => parts(p).reduce((o, k) => (o && typeof o === 'object') ? o[k] : undefined, root);
  const set = (p, v) => { const a = parts(p); if (!a.length) return; let o = root; for (const k of a.slice(0, -1)) { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; o = o[k]; } if (v === null || v === undefined) delete o[a[a.length - 1]]; else o[a[a.length - 1]] = JSON.parse(JSON.stringify(v)); };
  return {root, get: p => { const v = get(p); return v === undefined ? null : v; }, set: (p, v) => set(p, v), update: (base, up) => Object.entries(up).forEach(([k, v]) => set((base === '/' ? '' : base + '/') + k, v))};
};
