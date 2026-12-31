/* Lấy số TikTok – bảng nổi trên trang tin nhắn TikTok
   - Tự nhận khách đang mở (@ID) + nick shop đang đăng nhập
   - Quét số trong tin nhắn CỦA KHÁCH (bỏ qua tin của shop), gom nhiều khách rồi gửi 1 lần — mỗi số giữ đúng @ID khách
   - Gửi về Hộp chờ của bạn MKT trên app · tin nhắn nhanh lấy từ app (chỉ ĐIỀN vào ô chat, bạn tự bấm Enter gửi) */
(function () {
  "use strict";
  if (window.__BCDS_LSN__) return;
  window.__BCDS_LSN__ = true;

  const VERSION = chrome.runtime.getManifest().version;
  const Q = sel => document.querySelector(sel);
  const QA = sel => Array.from(document.querySelectorAll(sel));
  const getLocal = keys => new Promise(r => chrome.storage.local.get(keys, d => r(d || {})));
  const setLocal = obj => new Promise(r => chrome.storage.local.set(obj, r));
  const send = msg => new Promise(r => { try { chrome.runtime.sendMessage(msg, res => r(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : (res || { ok: false, error: "Không có phản hồi" }))); } catch (e) { r({ ok: false, error: "Tiện ích vừa cập nhật — tải lại trang (F5)." }); } });
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const verNum = v => String(v || "0").split(".").map(Number).reduce((a, x) => a * 1000 + (x || 0), 0);

  /* Chỉ chạy ở khung có hộp tin nhắn TikTok */
  function isMessagesFrame() { return !!(Q('[data-e2e="dm-new-conversation-list"]') || Q('[data-e2e="dm-new-chatbox"]')); }

  let localQuick = [], shopNick = "", remote = null, pending = [], hist = [], lastScanKey = "", root = null, ui = {};

  /* ---------- nhận diện ---------- */
  function detectShopNick() {
    try {
      const sc = document.getElementById("__UNIVERSAL_DATA_FOR_REHYDRATION__");
      const u = sc && JSON.parse(sc.textContent).__DEFAULT_SCOPE__["webapp.app-context"].user;
      if (u && u.uniqueId) return u.uniqueId;
    } catch (e) {}
    /* dự phòng: tác giả tin nhắn không phải khách đang mở = shop */
    const cust = currentCustomer().id;
    for (const a of QA('[data-e2e="dm-new-chat-item"] a[href^="/@"]')) { const id = (a.getAttribute("href").match(/^\/@([^/?#]+)/) || [])[1]; if (id && cust && id.toLowerCase() !== cust.toLowerCase()) return decodeURIComponent(id); }
    return "";
  }
  function currentCustomer() {
    const el = Q('[data-e2e="chat-uniqueid"]'), nm = Q('[data-e2e="dm-new-chat-nickname"]');
    const id = el ? el.textContent.trim().replace(/^@+/, "") : "";
    return { id, name: nm ? nm.textContent.trim() : "" };
  }
  function customerMessages(custId) {
    const out = [];
    for (const it of QA('[data-e2e="dm-new-chat-item"]')) {
      const a = it.querySelector('a[href^="/@"]'), who = a ? decodeURIComponent((a.getAttribute("href").match(/^\/@([^/?#]+)/) || [])[1] || "") : "";
      const tx = it.querySelector('[data-e2e="dm-new-message-text"]');
      if (!tx) continue;
      const isShop = shopNick ? who.toLowerCase() === shopNick.toLowerCase() : (custId ? who.toLowerCase() !== custId.toLowerCase() : false);
      if (!isShop) out.push(tx.textContent || "");
    }
    return out;
  }

  /* ---------- dữ liệu ---------- */
  async function loadState() {
    const d = await getLocal(["bcds_remote", "bcds_pending", "bcds_hist", "bcds_app_key", "bcds_quick_local"]);
    localQuick = Array.isArray(d.bcds_quick_local) ? d.bcds_quick_local : [];
    remote = d.bcds_remote || null; pending = d.bcds_pending || []; hist = (d.bcds_hist || []).filter(h => h.day >= today().slice(0, 8) + "01").slice(0, 2000);
    ui.hasKey = !!d.bcds_app_key;
  }
  const savePending = () => setLocal({ bcds_pending: pending });
  function addPending(phones, cust, from) {
    let n = 0;
    for (const ph of phones) {
      if (pending.some(p => p.phone === ph) || hist.some(h => h.phone === ph)) continue; /* đã gửi rồi thì không thêm lại */
      pending.push({ phone: ph, tiktokId: cust.id, name: cust.name, link: cust.id ? "https://www.tiktok.com/@" + cust.id : "", from, at: Date.now() });
      n++;
    }
    savePending(); render();
    return n;
  }

  /* ---------- thao tác ---------- */
  function scan(manual) {
    const cust = currentCustomer();
    if (!cust.id) { if (manual) status("warn", "Mở đoạn chat của khách trước."); return; }
    const phones = [];
    for (const t of customerMessages(cust.id)) for (const p of BcdsPhone.extract(t)) if (!phones.includes(p)) phones.push(p);
    const n = addPending(phones, cust, "quét");
    if (manual) status(phones.length ? "ok" : "warn", phones.length ? `Tìm thấy ${phones.length} số của @${cust.id}${n < phones.length ? ` (${phones.length - n} số đã có trong danh sách)` : ""}.` : `Chưa thấy số nào trong tin nhắn của @${cust.id}.`);
  }
  function addManual() {
    const cust = currentCustomer(), v = ui.manual.value;
    const phones = BcdsPhone.extract(v);
    if (!phones.length) return status("warn", "Không đọc được số hợp lệ (cần số di động Việt Nam 10 số).");
    if (!cust.id) return status("warn", "Mở đoạn chat của khách trước để gắn đúng @ID.");
    addPending(phones, cust, "dán"); ui.manual.value = ""; status("ok", `Đã thêm ${phones.length} số cho @${cust.id}.`);
  }
  async function sendAll() {
    if (!pending.length) return status("warn", "Chưa có số nào để gửi.");
    shopNick = detectShopNick() || shopNick;
    ui.sendBtn.disabled = true; ui.sendBtn.textContent = "⏳ Đang gửi...";
    const items = pending.map(p => ({ phone: p.phone, tiktokId: p.tiktokId, name: p.name, link: p.link }));
    const r = await send({ type: "BCDS_SEND", nick: shopNick, items });
    ui.sendBtn.disabled = false;
    if (!r.ok) { render(); return status("err", "❌ " + r.error); }
    const lines = [], keep = [];
    for (const p of pending) {
      const res = (r.results || []).find(x => x.phone === p.phone);
      if (!res) { keep.push(p); continue; }
      if (res.status === "ok") { hist.unshift({ phone: p.phone, tiktokId: p.tiktokId, day: today(), t: Date.now() }); lines.push("📥 " + p.phone + " → Hộp chờ"); }
      else lines.push("⛔ " + p.phone + " → " + (res.text || res.status));
    }
    pending = keep; await savePending(); await setLocal({ bcds_hist: hist.slice(0, 2000) });
    render(); status((r.results || []).every(x => x.status === "ok") ? "ok" : "warn", lines.join("\n") || "Đã gửi.");
  }
  /* Điền tin nhắn vào ô chat TikTok (KHÔNG tự gửi — bạn tự bấm Enter) — nhờ bridge.js trong trang dán chữ như người dùng */
  function fillChat(text) {
    const ce = Q('[data-e2e="dm-new-input-editor"] [contenteditable="true"]') || Q('[data-e2e="message-input-area"] [contenteditable="true"]');
    const copyFallback = msg => { try { navigator.clipboard.writeText(text); } catch (e) {} status("warn", msg + " — đã copy, bạn bấm vào ô chat rồi dán (Ctrl+V)."); };
    if (!ce) return copyFallback("Chưa mở ô chat của khách");
    const id = "f" + Date.now() + Math.random().toString(36).slice(2, 6), before = ce.textContent;
    const onRes = e => {
      if (e.source !== window || !e.data || e.data.type !== "BCDS_FILL_RES" || e.data.id !== id) return;
      window.removeEventListener("message", onRes); clearTimeout(to);
      const now = (Q('[data-e2e="dm-new-input-editor"] [contenteditable="true"]') || ce).textContent;
      if (e.data.ok && now !== before) status("ok", "Đã điền vào ô chat — kiểm tra rồi bấm Enter để gửi."); else copyFallback("Chưa điền được");
    };
    const to = setTimeout(() => { window.removeEventListener("message", onRes); copyFallback("Chưa điền được"); }, 1500);
    window.addEventListener("message", onRes);
    window.postMessage({ type: "BCDS_FILL", id, text }, "*");
  }

  /* tin nhắn nhanh: mẫu công ty (quản lý sửa trong app) + mẫu riêng của bạn (⚙️ Cài đặt) */
  function allQuick() {
    const co = (((remote && remote.cfg) || {}).quick || []).filter(q => q && q.text);
    return co.concat(localQuick.filter(q => q && q.text).map(q => Object.assign({ mine: true }, q)));
  }
  function useQuick(i) {
    const q = allQuick()[i]; if (!q) return status("warn", "Chưa có tin nhắn nhanh số " + (i + 1) + ".");
    const cust = currentCustomer(), saved = hist.find(h => h.tiktokId === cust.id), pend = pending.filter(p => p.tiktokId === cust.id).slice(-1)[0];
    fillChat(q.text.replace(/\{sdt\}/g, (saved && saved.phone) || (pend && pend.phone) || ""));
  }

  /* ---------- giao diện ---------- */
  function status(kind, text) { if (!ui.status) return; ui.status.className = "st " + kind; ui.status.textContent = text; ui.status.style.display = text ? "block" : "none"; }
  function render() {
    if (!root) return;
    const cust = currentCustomer(), cfg = (remote && remote.cfg) || {}, nicks = (remote && remote.nicks) || [];
    const myNick = shopNick ? nicks.find(n => String(n.nick || "").replace(/^@+/, "").toLowerCase() === shopNick.toLowerCase()) : null;
    const savedCust = cust.id ? hist.filter(h => h.tiktokId && h.tiktokId.toLowerCase() === cust.id.toLowerCase()) : [];
    const todayN = hist.filter(h => h.day === today()).length;
    const upd = cfg.latest && verNum(cfg.latest) > verNum(VERSION);
    ui.head.innerHTML = `<b>📥 Lấy số TikTok</b> <span class="sub">v${VERSION}${remote && remote.name ? " · " + esc(remote.name) : ""}</span>`;
    ui.info.innerHTML =
      (!ui.hasKey ? `<div class="warn">Chưa nối app — <a href="#" data-act="opt">dán mã kết nối</a></div>` : "") +
      (upd ? `<div class="warn">🆕 Có bản ${esc(cfg.latest)} — ${cfg.storeUrl ? `<a href="${esc(cfg.storeUrl)}" target="_blank" rel="noopener">cập nhật</a>` : "Chrome sẽ tự cập nhật"}</div>` : "") +
      (cfg.notice ? `<div class="note">📢 ${esc(cfg.notice)}</div>` : "") +
      `<div class="row"><span>Nick shop: <b>${shopNick ? "@" + esc(shopNick) : "—"}</b></span>${shopNick && ui.hasKey ? (myNick ? `<span class="ok">✓ ${esc(myNick.source || "tự chọn nguồn")}</span>` : `<span class="bad">chưa được gán</span>`) : ""}</div>` +
      `<div class="row"><span>Khách: <b>${cust.id ? "@" + esc(cust.id) : "chưa mở chat"}</b>${cust.name ? " · " + esc(cust.name) : ""}</span>${savedCust.length ? `<span class="ok">✓ đã gửi ${savedCust.length} số</span>` : ""}</div>`;
    ui.list.innerHTML = pending.length ? pending.map((p, i) => `<div class="it"><b>${esc(p.phone)}</b> <span class="sub">@${esc(p.tiktokId)}</span><span class="x" data-del="${i}" title="Bỏ">✕</span></div>`).join("") : `<div class="sub">Chưa có số nào. Mở chat khách → <b>🔍 Quét</b> (tự quét khi đổi khách), hoặc dán số vào ô bên dưới.</div>`;
    ui.sendBtn.textContent = pending.length ? `📤 Gửi ${pending.length} số về app` : "📤 Gửi về app";
    ui.sendBtn.disabled = !pending.length;
    const quick = allQuick();
    const lastPhone = (savedCust[0] && savedCust[0].phone) || (pending.filter(p => p.tiktokId === cust.id).slice(-1)[0] || {}).phone || "";
    ui.quick.innerHTML = quick.length ? quick.map((q, i) => `<button class="qb${q.mine ? " mine" : ""}" data-q="${i}" title="${esc(q.text.replace("{sdt}", lastPhone || "{sdt}"))}${i < 9 ? " (Alt+" + (i + 1) + ")" : ""}">${i < 9 ? `<b>${i + 1}</b> ` : "⚡ "}${esc(q.label || "Mẫu " + (i + 1))}</button>`).join("") : `<span class="sub">Chưa có tin nhắn nhanh — thêm ở <a href="#" data-act="opt">⚙️ Cài đặt</a>.</span>`;
    ui.kpi.textContent = `Hôm nay đã gửi: ${todayN} số`;
    if (ui.clamp) requestAnimationFrame(ui.clamp);
  }

  function mount() {
    const host = document.createElement("div");
    host.id = "bcds-lsn-host";
    host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483646;";
    document.documentElement.appendChild(host);
    root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>
      .box{width:300px;font:13px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#e8eaf0;background:#141a2b;border:1px solid #2c3550;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.45);overflow:hidden}
      .hd{display:flex;align-items:center;gap:6px;padding:8px 10px;background:#1c2440;cursor:move;user-select:none}.hd .sp{flex:1}.hd button{background:none;border:0;color:#aab;cursor:pointer;font-size:14px}
      .bd{padding:8px 10px;max-height:70vh;overflow:auto}.mini .bd{display:none}
      .sub{color:#8f98b3;font-size:12px}.row{display:flex;justify-content:space-between;gap:6px;margin:2px 0}.ok{color:#5fd38d;font-size:12px}.bad{color:#ff8a80;font-size:12px}
      .warn{background:#3a2a10;color:#ffcf7a;border-radius:8px;padding:4px 8px;margin:4px 0}.note{background:#13304a;color:#a9d6ff;border-radius:8px;padding:4px 8px;margin:4px 0}
      .warn a{color:#ffe0a6}.list{margin:6px 0;max-height:160px;overflow:auto;border:1px dashed #2c3550;border-radius:8px;padding:4px 6px}
      .it{display:flex;gap:6px;align-items:center;padding:2px 0}.it .x{margin-left:auto;cursor:pointer;opacity:.6}
      button.b{border:0;border-radius:9px;padding:7px 10px;cursor:pointer;font-weight:600;font-size:13px}.pri{background:#fe2c55;color:#fff;width:100%}.pri:disabled{opacity:.5;cursor:default}.gh{background:#26304d;color:#dfe3f0}
      textarea{width:100%;box-sizing:border-box;background:#0d1220;color:#e8eaf0;border:1px solid #2c3550;border-radius:8px;padding:6px;font:13px system-ui;resize:vertical}
      .flex{display:flex;gap:6px;margin:6px 0}.qwrap{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}.qb{background:#26304d;color:#dfe3f0;border:0;border-radius:8px;padding:5px 8px;cursor:pointer;font-size:12px}.qb b{color:#fe8aa3}.qb.mine{background:#2a3a2e}.sub a{color:#9fb6ff}
      .st{white-space:pre-line;border-radius:8px;padding:6px 8px;margin:6px 0;display:none}.st.ok{background:#12351f;color:#9ff0bd}.st.warn{background:#3a2a10;color:#ffcf7a}.st.err{background:#3d1518;color:#ffb3b3}
      .ft{display:flex;justify-content:space-between;align-items:center;margin-top:6px}</style>
      <div class="box" id="box"><div class="hd" id="hd"><span id="head"></span><span class="sp"></span><button id="min" title="Thu gọn">—</button></div>
      <div class="bd"><div id="info"></div>
        <div class="flex"><button class="b gh" id="scan" style="flex:1">🔍 Quét số khách này</button></div>
        <div class="list" id="list"></div>
        <textarea id="manual" rows="2" placeholder="Dán / gõ số của khách đang mở rồi bấm Thêm"></textarea>
        <div class="flex"><button class="b gh" id="add" style="flex:0 0 auto;white-space:nowrap">➕ Thêm</button><button class="b pri" id="send">📤 Gửi về app</button></div>
        <div class="st" id="status"></div>
        <div class="sub">💬 Tin nhắn nhanh — bấm hoặc <b>Alt+1…9</b> (chỉ điền vào ô chat, bạn tự bấm Enter):</div><div class="qwrap" id="quick"></div>
        <div class="sub" style="margin-top:4px">⌨️ Alt+Q quét · Alt+S gửi về app</div><div class="ft"><span class="sub" id="kpi"></span><a href="#" class="sub" data-act="opt">⚙️ Cài đặt</a></div></div></div>`;
    ui = Object.assign(ui, { box: root.getElementById("box"), head: root.getElementById("head"), info: root.getElementById("info"), list: root.getElementById("list"), manual: root.getElementById("manual"), sendBtn: root.getElementById("send"), status: root.getElementById("status"), quick: root.getElementById("quick"), kpi: root.getElementById("kpi") });
    root.getElementById("scan").onclick = () => scan(true);
    root.getElementById("add").onclick = addManual;
    ui.sendBtn.onclick = sendAll;
    root.getElementById("min").onclick = () => { ui.box.classList.toggle("mini"); setLocal({ bcds_mini: ui.box.classList.contains("mini") }); setTimeout(() => ui.clamp && ui.clamp(), 30); };
    root.addEventListener("click", e => {
      const t = e.target;
      if (t.dataset && t.dataset.act === "opt") { e.preventDefault(); send({ type: "BCDS_OPEN_OPTIONS" }); }
      if (t.dataset && t.dataset.del != null) { pending.splice(Number(t.dataset.del), 1); savePending(); render(); }
      if (t.dataset && t.dataset.q != null) {
        useQuick(Number(t.dataset.q));
      }
    });
    /* kéo bảng */
    let drag = null; const hd = root.getElementById("hd");
    hd.addEventListener("mousedown", e => { if (e.target.tagName === "BUTTON") return; const r = host.getBoundingClientRect(); drag = { x: e.clientX, y: e.clientY, r: window.innerWidth - r.right, b: window.innerHeight - r.bottom }; e.preventDefault(); });
    /* giữ bảng luôn nằm trong màn hình (thanh tiêu đề không bao giờ bị kéo khuất) */
    const clamp = (r, b) => { const w = host.offsetWidth || 300, h = host.offsetHeight || 60;
      host.style.right = Math.min(Math.max(0, r), Math.max(0, window.innerWidth - w)) + "px";
      host.style.bottom = Math.min(Math.max(0, b), Math.max(0, window.innerHeight - h)) + "px"; };
    ui.clamp = () => clamp(parseFloat(host.style.right) || 0, parseFloat(host.style.bottom) || 0);
    window.addEventListener("mousemove", e => { if (!drag) return; clamp(drag.r - (e.clientX - drag.x), drag.b - (e.clientY - drag.y)); });
    window.addEventListener("mouseup", () => { if (drag) { drag = null; setLocal({ bcds_pos: { r: host.style.right, b: host.style.bottom } }); } });
    window.addEventListener("resize", () => ui.clamp());
    hd.addEventListener("dblclick", () => { clamp(16, 16); setLocal({ bcds_pos: null }); }); /* bấm đúp thanh tiêu đề: về góc phải dưới */
    getLocal(["bcds_mini", "bcds_pos"]).then(d => { if (d.bcds_mini) ui.box.classList.add("mini"); if (d.bcds_pos) { host.style.right = d.bcds_pos.r; host.style.bottom = d.bcds_pos.b; } setTimeout(ui.clamp, 50); });
  }

  /* ---------- khởi động ---------- */
  async function start() {
    await loadState();
    shopNick = detectShopNick();
    mount(); render();
    send({ type: "BCDS_REFRESH" }).then(r => { if (r && r.ok) { remote = r; render(); } });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== "local") return;
      if (ch.bcds_remote) remote = ch.bcds_remote.newValue;
      if (ch.bcds_pending) pending = ch.bcds_pending.newValue || [];
      if (ch.bcds_app_key) ui.hasKey = !!ch.bcds_app_key.newValue;
      if (ch.bcds_quick_local) localQuick = ch.bcds_quick_local.newValue || [];
      render();
    });
    /* phím tắt: Alt+1…9 điền tin nhắn nhanh · Alt+Q quét · Alt+S gửi về app */
    window.addEventListener("keydown", e => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const k = (e.code || "").replace(/^Digit|^Numpad|^Key/, "");
      if (/^[1-9]$/.test(k)) { e.preventDefault(); e.stopPropagation(); useQuick(Number(k) - 1); }
      else if (k === "Q") { e.preventDefault(); scan(true); }
      else if (k === "S") { e.preventDefault(); sendAll(); }
    }, true);
    /* đổi khách / có tin mới → tự quét số của khách (chỉ thêm vào danh sách, không tự gửi) */
    let timer = null;
    new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!shopNick) shopNick = detectShopNick();
        const c = currentCustomer(), key = c.id + "|" + QA('[data-e2e="dm-new-chat-item"]').length;
        if (c.id && key !== lastScanKey) { lastScanKey = key; scan(false); }
        render();
      }, 700);
    }).observe(document.body, { childList: true, subtree: true });
  }

  let tries = 0;
  (function waitFrame() {
    if (isMessagesFrame()) return start();
    if (++tries < 40) setTimeout(waitFrame, 1500);
  })();
})();
