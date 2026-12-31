/* Lấy số TikTok – bảng nổi trên trang tin nhắn TikTok (4 tab: Nhận số · Hỏi số · Duyệt YC · Lịch sử)
   - Tự nhận khách đang mở (@ID) + nick shop đang đăng nhập
   - Quét số trong tin nhắn CỦA KHÁCH (bỏ qua tin của shop), gom nhiều khách rồi gửi 1 lần — mỗi số giữ đúng @ID khách
   - Gửi về Hộp chờ của bạn MKT trên app · tin nhắn nhanh + câu xin số do quản lý sửa trong app
   - Tự gửi tin (Hỏi số tự động, Duyệt xong tự hỏi số, Tự gửi tin nhắn nhanh) chỉ chạy khi bạn BẬT, có giới hạn & nghỉ nhịp chống spam;
     quản lý có thể tắt toàn bộ chế độ tự gửi từ app. */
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
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const lc = s => String(s || "").toLowerCase();

  /* Giới hạn cứng cho các chế độ tự gửi (chống TikTok khoá nick) */
  const AUTO_MAX_RUN = 30, AUTO_MAX_DAY = 200, REST_EVERY = 15, REST_SEC = 45, MIN_GAP_SEC = 4;
  const DEFAULT_SET = { autoFill1: false, autoSendQuick: false, autoSendSec: 3, fallback: "bạn", askMode: "semi", dMin: 6, dMax: 12, accOrder: "top", skipKw: "", askAfterAcc: false };

  function isMessagesFrame() { return !!(Q('[data-e2e="dm-new-conversation-list"]') || Q('[data-e2e="dm-new-chatbox"]')); }

  let set = Object.assign({}, DEFAULT_SET), askQueue = [], askCur = null, askedToday = [], accToday = 0, autoDay = { day: "", n: 0 };
  let accRunning = false, accStop = false, askRunning = false, askStop = false, askPause = false, scrollScanning = false;
  let localQuick = [], shopNick = "", remote = null, pending = [], hist = [], lastScanKey = "", root = null, ui = {}, histFilter = "today", foreignSeen = new Set(), autoFilledFor = new Set(), cdTimer = null;

  /* ---------- nhận diện ---------- */
  function detectShopNick() {
    try {
      const sc = document.getElementById("__UNIVERSAL_DATA_FOR_REHYDRATION__");
      const u = sc && JSON.parse(sc.textContent).__DEFAULT_SCOPE__["webapp.app-context"].user;
      if (u && u.uniqueId) return u.uniqueId;
    } catch (e) {}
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
      const isShop = shopNick ? lc(who) === lc(shopNick) : (custId ? lc(who) !== lc(custId) : false);
      if (!isShop) out.push(tx.textContent || "");
    }
    return out;
  }
  function phonesOf(custId) { const ph = []; for (const t of customerMessages(custId)) for (const p of BcdsPhone.extract(t)) if (!ph.includes(p)) ph.push(p); return ph; }
  /* TikTok báo gửi quá nhanh / bị hạn chế → dừng mọi chế độ tự động ngay */
  function rateLimited() {
    const t = lc(document.body && document.body.innerText);
    return ["gửi tin nhắn quá nhanh", "thao tác quá nhanh", "tạm thời bị hạn chế", "bị hạn chế gửi", "sending messages too fast", "temporarily blocked", "try again later"].find(p => t.includes(p)) || "";
  }
  /* Tên gọi trong câu xin số: bỏ emoji/ký hiệu; nick toàn icon → dùng tên thay thế ("bạn") */
  function cleanName(name) {
    const fb = (set.fallback || "bạn").trim() || "bạn";
    let s = String(name || "").replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu, " ").replace(/[@#$%^&*+=~`|\\<>[\]{}_.]/g, " ").replace(/\s+/g, " ").trim();
    if (s.replace(/[^\p{L}]/gu, "").length < 2 || /^(?:[a-zA-Z0-9]\s+){3,}[a-zA-Z0-9]$/.test(s)) return fb;
    const w = s.split(" "); if (w.length >= 3) s = w[w.length - 1];
    return s.length > 26 ? s.slice(0, 26).trim() : s;
  }

  /* ---------- dữ liệu ---------- */
  async function loadState() {
    const d = await getLocal(["bcds_remote", "bcds_pending", "bcds_hist", "bcds_app_key", "bcds_quick_local", "bcds_ask", "bcds_asked", "bcds_acc_day", "bcds_set", "bcds_auto_day"]);
    localQuick = Array.isArray(d.bcds_quick_local) ? d.bcds_quick_local : [];
    set = Object.assign({}, DEFAULT_SET, d.bcds_set || {});
    askQueue = (d.bcds_ask && d.bcds_ask.q) || []; askedToday = (d.bcds_asked && d.bcds_asked.day === today()) ? d.bcds_asked.keys : [];
    accToday = (d.bcds_acc_day && d.bcds_acc_day.day === today()) ? d.bcds_acc_day.n : 0;
    autoDay = (d.bcds_auto_day && d.bcds_auto_day.day === today()) ? d.bcds_auto_day : { day: today(), n: 0 };
    remote = d.bcds_remote || null; pending = d.bcds_pending || [];
    const from = new Date(Date.now() - 62 * 864e5).toISOString().slice(0, 10);
    hist = (d.bcds_hist || []).filter(h => h.day >= from).slice(0, 3000);
    ui.hasKey = !!d.bcds_app_key;
  }
  const savePending = () => setLocal({ bcds_pending: pending });
  const saveSet = () => setLocal({ bcds_set: set });
  /* quản lý tắt tự gửi trong app (⚙️ Tiện ích) → mọi chế độ tự gửi bị khoá */
  const autoAllowed = () => { const f = ((remote && remote.cfg) || {}).features || {}; return f.autoSend !== false; };
  const autoLeft = () => { if (autoDay.day !== today()) autoDay = { day: today(), n: 0 }; return Math.max(0, AUTO_MAX_DAY - autoDay.n); };
  const countAuto = () => { autoLeft(); autoDay.n++; setLocal({ bcds_auto_day: autoDay }); };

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

  /* ---------- thao tác Nhận số ---------- */
  function scan(manual) {
    const cust = currentCustomer();
    if (!cust.id) { if (manual) status("warn", "Mở đoạn chat của khách trước."); return; }
    const msgs = customerMessages(cust.id), phones = phonesOf(cust.id);
    const n = addPending(phones, cust, "quét");
    const fr = []; for (const t of msgs) for (const f of BcdsPhone.foreign(t)) if (!fr.some(x => x.phone === f.phone)) fr.push(f);
    const newFr = fr.filter(f => !foreignSeen.has(cust.id + f.phone)); fr.forEach(f => foreignSeen.add(cust.id + f.phone));
    const frTxt = fr.length ? `\n🌏 Số nước ngoài: ${fr.map(f => f.phone + " (" + f.country + ")").join(", ")} — app chỉ nhận số Việt Nam, bạn ghi tay vào ghi chú khách.` : "";
    if (manual) status(phones.length ? "ok" : "warn", (phones.length ? `Tìm thấy ${phones.length} số của @${cust.id}${n < phones.length ? ` (${phones.length - n} số đã có / đã gửi)` : ""}.` : `Chưa thấy số Việt Nam nào trong tin nhắn của @${cust.id}.`) + frTxt);
    else if (newFr.length) status("warn", frTxt.trim());
    /* ⚡ quét được số mới → tự điền tin nhắn nhanh #1 cho đúng khách này (1 lần / khách) */
    if (n > 0 && set.autoFill1 && !autoFilledFor.has(cust.id) && allQuick().length) { autoFilledFor.add(cust.id); setTimeout(() => { if (currentCustomer().id === cust.id) useQuick(0, true); }, 400); }
  }
  function addManual() {
    const cust = currentCustomer(), v = ui.manual.value;
    const phones = BcdsPhone.extract(v), fr = BcdsPhone.foreign(v);
    if (!phones.length) return status("warn", fr.length ? `🌏 ${fr.map(f => f.phone + " (" + f.country + ")").join(", ")} là số nước ngoài — app chỉ nhận số Việt Nam.` : "Không đọc được số hợp lệ (cần số di động Việt Nam 10 số).");
    if (!cust.id) return status("warn", "Mở đoạn chat của khách trước để gắn đúng @ID.");
    const n = addPending(phones, cust, "dán"); ui.manual.value = ""; status("ok", `Đã thêm ${n} số cho @${cust.id}.`);
    if (n > 0 && set.autoFill1 && !autoFilledFor.has(cust.id) && allQuick().length) { autoFilledFor.add(cust.id); useQuick(0, true); }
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
      if (res.status === "ok") { hist.unshift({ phone: p.phone, tiktokId: p.tiktokId, name: p.name || "", day: today(), t: Date.now() }); lines.push("📥 " + p.phone + " → Hộp chờ"); }
      else lines.push("⛔ " + p.phone + " → " + (res.text || res.status));
    }
    pending = keep; await savePending(); await setLocal({ bcds_hist: hist.slice(0, 3000) });
    render(); status((r.results || []).every(x => x.status === "ok") ? "ok" : "warn", lines.join("\n") || "Đã gửi.");
  }

  /* ---------- ô chat TikTok (nhờ bridge.js trong trang) ---------- */
  function bridgeCall(type, payload, resType, ms) {
    return new Promise(res => {
      const id = "b" + Date.now() + Math.random().toString(36).slice(2, 6);
      const on = e => { if (e.source !== window || !e.data || e.data.type !== resType || e.data.id !== id) return; window.removeEventListener("message", on); clearTimeout(to); res(e.data); };
      const to = setTimeout(() => { window.removeEventListener("message", on); res({ ok: false, why: "hết thời gian chờ" }); }, ms || 1800);
      window.addEventListener("message", on);
      window.postMessage(Object.assign({ type, id }, payload), "*");
    });
  }
  const editorEl = () => Q('[data-e2e="dm-new-input-editor"] [contenteditable="true"]') || Q('[data-e2e="message-input-area"] [contenteditable="true"]');
  /* Điền chữ vào ô chat (không gửi). replace=true: thay chữ đang có. Trả về true nếu điền được */
  async function fillChat(text, opt) {
    opt = opt || {};
    const ce = editorEl();
    const copyFallback = msg => { try { navigator.clipboard.writeText(text); } catch (e) {} if (!opt.quiet) status("warn", msg + " — đã copy, bạn bấm vào ô chat rồi dán (Ctrl+V)."); return false; };
    if (!ce) return copyFallback("Chưa mở ô chat của khách");
    const before = ce.textContent;
    const r = await bridgeCall("BCDS_FILL", { text, replace: !!opt.replace }, "BCDS_FILL_RES");
    const now = (editorEl() || ce).textContent;
    if (r.ok && now.trim() && (now !== before || now.trim() === String(text).trim())) { if (!opt.quiet) status("ok", "Đã điền vào ô chat — kiểm tra rồi bấm Enter để gửi."); return true; }
    return copyFallback("Chưa điền được");
  }
  /* Bấm Gửi của TikTok — chỉ dùng trong các chế độ tự gửi bạn đã bật */
  async function sendChat() { return bridgeCall("BCDS_SENDMSG", {}, "BCDS_SENDMSG_RES", 3000); }

  /* ================= TAB ================= */
  function setTab(t) {
    root.querySelectorAll(".tab").forEach(b => b.classList.toggle("on", b.dataset.tab === t));
    for (const [v, k] of [["vGet", "get"], ["vAsk", "ask"], ["vAcc", "acc"], ["vHis", "his"]]) root.getElementById(v).classList.toggle("hide", t !== k);
    setLocal({ bcds_tab: t }); renderAsk(); renderAcc(); if (t === "his") renderHis(); if (ui.clamp) requestAnimationFrame(ui.clamp);
  }
  function convItems() { return QA('[data-e2e="dm-new-conversation-item"]'); }
  function itemName(it) { const n = it.querySelector('[data-e2e="dm-new-conversation-nickname"]'); return (n ? n.textContent : (it.innerText || it.textContent || "").split("\n")[0] || "").trim(); }
  function itemKey(it) { const img = it.querySelector("img"); return lc(itemName(it)) + "|" + (img && img.src ? img.src.split("?")[0].slice(-40) : ""); }
  function itemPreview(it) { const lines = (it.innerText || it.textContent || "").split("\n").map(x => x.trim()).filter(Boolean); return lines.slice(1).join(" "); }
  function listScroller() {
    let el = convItems()[0] || Q('[data-e2e="dm-new-conversation-list"]');
    while (el && el !== document.body) { const cs = getComputedStyle(el); if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 20) return el; el = el.parentElement; }
    return null;
  }
  async function openItem(it) {
    const before = currentCustomer().id, name = itemName(it);
    it.scrollIntoView({ block: "center" }); await sleep(150); await realClick(it);
    for (let i = 0; i < 25; i++) { await sleep(160); const c = currentCustomer(); if (c.id && (c.id !== before || (c.name && c.name === name))) { await sleep(500); return c; } }
    return currentCustomer();
  }
  /* tìm lại 1 khách trong danh sách (danh sách TikTok chỉ hiện phần đang thấy → cuộn tìm nếu cần) */
  async function locateItem(job) {
    const find = () => convItems().find(x => itemKey(x) === job.k) || convItems().find(x => itemName(x) === job.name);
    let it = find(); if (it) return it;
    const sc = listScroller(); if (!sc) return null;
    const start = sc.scrollTop; sc.scrollTop = 0; await sleep(700);
    for (let i = 0; i < 25; i++) { it = find(); if (it) return it; const top = sc.scrollTop; sc.scrollTop += sc.clientHeight * 0.8; await sleep(700); if (sc.scrollTop === top) break; }
    sc.scrollTop = start; return find();
  }

  /* ================= 💬 HỎI SỐ ================= */
  const DEFAULT_ASK = ["{Chào|Dạ chào|Hello} {ten} ạ, bạn để lại giúp shop số Zalo để shop gửi bảng giá và hình ảnh chi tiết nhé!", "{Dạ|Dạ vâng} {ten} ơi, bạn cho shop xin số điện thoại Zalo để shop tư vấn nhanh hơn ạ!", "{Hello|Chào} {ten} ạ, shop gửi mẫu qua Zalo cho rõ nét hơn, bạn để lại số Zalo giúp shop nha!"];
  const ASK_PREFIX = ["yêu cầu trò chuyện", "message request", "đã chấp nhận", "accepted"];
  const saveAsk = () => setLocal({ bcds_ask: { q: askQueue }, bcds_asked: { day: today(), keys: askedToday.slice(-1500) } });
  function askTemplates() { const c = (remote && remote.cfg) || {}, raw = c.ask || (c.features && c.features.ask) || []; const t = (Array.isArray(raw) ? raw : Object.values(raw)).filter(x => typeof x === "string" && x.trim()); return t.length ? t : DEFAULT_ASK; }
  function spin(t, name) { let s = String(t).replace(/\{ten\}/gi, name || "bạn"); for (let i = 0; i < 5; i++) s = s.replace(/\{([^{}]*\|[^{}]*)\}/g, (m, g) => { const o = g.split("|"); return o[Math.floor(Math.random() * o.length)]; }); return s; }
  function pickAsk(name, not) { const tpl = askTemplates(); let s = "", i = 0; do { s = spin(tpl[Math.floor(Math.random() * tpl.length)], name); } while (s === not && ++i < 6); return s; }
  function logTo(id, text) { const el = root && root.getElementById(id); if (!el) return; const d = document.createElement("div"); d.textContent = new Date().toTimeString().slice(0, 5) + " " + text; el.prepend(d); while (el.children.length > 120) el.lastChild.remove(); }
  const askLog = t => logTo("askLog", t), accLog = t => logTo("accLog", t);
  function askScan(quiet) {
    let n = 0; const all = root.getElementById("askAll").checked;
    for (const it of convItems()) {
      const k = itemKey(it), pv = lc(itemPreview(it));
      const shopLast = /^(bạn|you)(:| đã| sent)/i.test(pv);
      if (!(ASK_PREFIX.some(p => pv.includes(p)) || (all && !shopLast))) continue;
      if (askedToday.includes(k) || askQueue.some(q => q.k === k)) continue;
      askQueue.push({ k, name: itemName(it), off: false }); n++;
    }
    saveAsk(); renderAsk();
    if (!quiet) askLog(n ? `Thêm ${n} khách vào danh sách chờ hỏi.` : "Không thấy khách mới cần hỏi số (chỉ lấy khách có dòng \"Yêu cầu trò chuyện...\").");
    return n;
  }
  async function scrollScan() {
    if (scrollScanning) { scrollScanning = false; return; }
    const sc = listScroller(); if (!sc) return askLog("Không tìm thấy thanh cuộn danh sách chat.");
    scrollScanning = true; renderAsk(); let total = askScan(true), still = 0;
    for (let i = 0; i < 60 && scrollScanning; i++) {
      const top = sc.scrollTop; sc.scrollTop += sc.clientHeight * 0.8; await sleep(1100);
      total += askScan(true);
      if (sc.scrollTop === top) { if (++still >= 3) break; } else still = 0;
    }
    scrollScanning = false; askLog(`⏬ Cuộn & quét xong — thêm ${total} khách.`); renderAsk();
  }
  /* Xử lý 1 khách: mở → khách đã gửi số thì bỏ qua → điền câu xin số → (tự động) bấm Gửi */
  async function askOne(job, autoSend) {
    const it = await locateItem(job);
    if (!it) { askLog("Không thấy " + job.name + " trong danh sách — bỏ qua."); return "miss"; }
    const c = await openItem(it);
    if (!askedToday.includes(job.k)) askedToday.push(job.k); saveAsk();
    const phones = phonesOf(c.id);
    if (phones.length) { addPending(phones, c, "quét"); askLog(`📥 ${job.name} đã gửi số sẵn → thêm vào Nhận số, bỏ qua.`); return "had"; }
    const text = pickAsk(cleanName(c.name || job.name)); job.text = text; job.id = c.id;
    if (!(await fillChat(text, { replace: true, quiet: autoSend }))) { askLog("⚠️ Không điền được câu cho " + job.name); return "err"; }
    if (!autoSend) { askLog(`✍️ Đã điền câu xin số cho ${job.name} — bấm Enter để gửi (🔄 đổi câu khác).`); return "filled"; }
    await sleep(rnd(900, 1600));
    if (currentCustomer().id !== c.id) { askLog("⚠️ Khung chat đã đổi khách — không gửi cho " + job.name); return "err"; }
    const r = await sendChat();
    if (!r.ok) { askLog("⚠️ Chưa gửi được cho " + job.name + " (" + (r.why || "lỗi") + ")"); return "err"; }
    countAuto(); askLog("📨 Đã gửi câu xin số cho " + job.name); return "sent";
  }
  function nextJob() { const i = askQueue.findIndex(q => !q.off); return i < 0 ? null : askQueue.splice(i, 1)[0]; }
  async function askNext(skip) {
    if (askRunning) return;
    if (skip && askCur) { askLog("⏭ Bỏ qua " + askCur.name); askCur = null; }
    for (;;) {
      const job = nextJob();
      if (!job) { askCur = null; renderAsk(); return askLog("Hết danh sách — bấm 🔍 Quét để lấy thêm."); }
      askCur = job; saveAsk(); renderAsk();
      const r = await askOne(job, false);
      if (r === "filled") break;
    }
    renderAsk();
  }
  async function askReroll() {
    if (!askCur || currentCustomer().id !== askCur.id) return askLog("Chưa có khách đang hỏi — bấm ▶ Tiếp theo trước.");
    const t = pickAsk(cleanName(currentCustomer().name || askCur.name), askCur.text); askCur.text = t;
    if (await fillChat(t, { replace: true, quiet: true })) askLog("🔄 Đổi câu khác cho " + askCur.name);
  }
  async function countdown(sec, label) {
    const end = Date.now() + sec * 1000;
    while (Date.now() < end) {
      if (askStop) return false;
      if (askPause) { await sleep(400); continue; }
      ui.askCd.textContent = `${label} ${Math.ceil((end - Date.now()) / 1000)}s`; await sleep(250);
    }
    ui.askCd.textContent = ""; return true;
  }
  async function askAuto() {
    if (askRunning) { askStop = true; return; }
    if (!autoAllowed()) return askLog("⛔ Quản lý đã tắt chế độ tự gửi trên app.");
    if (!askQueue.some(q => !q.off)) return askLog("Danh sách trống — bấm 🔍 Quét trước.");
    askRunning = true; askStop = false; askPause = false; renderAsk();
    let sent = 0;
    askLog(`🤖 Bắt đầu tự động (tối đa ${AUTO_MAX_RUN} khách/lượt, còn ${autoLeft()} lượt tự gửi hôm nay).`);
    while (!askStop) {
      const rl = rateLimited(); if (rl) { askLog(`🛑 TikTok cảnh báo "${rl}" — dừng khẩn cấp. Nghỉ ít nhất 30 phút rồi làm tiếp.`); break; }
      if (sent >= AUTO_MAX_RUN) { askLog(`Đủ ${AUTO_MAX_RUN} khách cho lượt này — dừng. Nghỉ một lúc rồi chạy tiếp.`); break; }
      if (!autoLeft()) { askLog(`Đã tự gửi ${AUTO_MAX_DAY} câu hôm nay — dừng (giới hạn chống khoá nick).`); break; }
      while (askPause && !askStop) await sleep(400);
      const job = nextJob(); if (!job) { askLog("Hết danh sách."); break; }
      askCur = job; saveAsk(); renderAsk();
      const r = await askOne(job, true);
      if (r !== "sent") continue;
      sent++; renderAsk();
      const rest = sent % REST_EVERY === 0;
      if (!(await countdown(rest ? REST_SEC : rnd(Math.max(MIN_GAP_SEC, set.dMin), Math.max(MIN_GAP_SEC, set.dMin, set.dMax)), rest ? "☕ Nghỉ nhịp" : "⏳ Khách tiếp sau"))) break;
    }
    askLog(`⏹ Kết thúc — đã tự gửi ${sent} khách.`);
    askRunning = false; askStop = false; askPause = false; askCur = null; ui.askCd.textContent = ""; renderAsk();
  }
  function renderAsk() {
    if (!root || !root.getElementById("askInfo")) return;
    const auto = set.askMode === "auto" && autoAllowed();
    root.getElementById("askInfo").textContent = `Chờ hỏi: ${askQueue.filter(q => !q.off).length}/${askQueue.length} khách · Đã mở hôm nay: ${askedToday.length}${askCur ? " · Đang ở: " + askCur.name : ""}`;
    root.getElementById("askQ").innerHTML = askQueue.length ? askQueue.slice(0, 200).map((q, i) => `<label class="it"><input type="checkbox" data-askon="${i}"${q.off ? "" : " checked"}> <span${q.off ? ' style="opacity:.5;text-decoration:line-through"' : ""}>${esc(q.name)}</span><span class="x" data-askdel="${i}" title="Xoá">✕</span></label>`).join("") : `<div class="sub">Trống — bấm 🔍 Quét hoặc ⏬ Cuộn & quét.</div>`;
    root.getElementById("askScroll").textContent = scrollScanning ? "⏹ Dừng quét" : "⏬ Cuộn & quét";
    root.querySelectorAll("[data-mode]").forEach(b => { b.classList.toggle("on", b.dataset.mode === (auto ? "auto" : "semi")); b.disabled = b.dataset.mode === "auto" && !autoAllowed(); });
    root.getElementById("askSemi").classList.toggle("hide", auto);
    root.getElementById("askAutoBox").classList.toggle("hide", !auto);
    root.getElementById("askGo").textContent = askRunning ? "⏹ Dừng" : "▶ Chạy tự động";
    root.getElementById("askPause").classList.toggle("hide", !askRunning);
    root.getElementById("askPause").textContent = askPause ? "▶ Tiếp" : "⏸ Tạm dừng";
    root.getElementById("askAutoInfo").textContent = `Còn ${autoLeft()}/${AUTO_MAX_DAY} lượt tự gửi hôm nay · tối đa ${AUTO_MAX_RUN} khách/lượt · nghỉ ${REST_SEC}s sau mỗi ${REST_EVERY} khách`;
  }

  /* ================= ✅ DUYỆT YÊU CẦU TIN NHẮN ================= */
  /* ranh giới cột trái (danh sách chat) */
  function sidebarRight() { const cb = Q('[data-e2e="dm-new-chatbox"]'); const l = cb ? cb.getBoundingClientRect().left : 0; return l > 120 ? l : Math.min(460, window.innerWidth * 0.4); }
  function textNodes(test) { const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const t = (n.nodeValue || "").trim(); if (t && test(lc(t)) && n.parentElement && !n.parentElement.closest("#bcds-lsn-host, script, style")) out.push(n.parentElement); } return out; }
  const REQ_RE = t => t === "yêu cầu tin nhắn" || t === "message requests";
  /* tiêu đề "< Yêu cầu tin nhắn" ở đỉnh cột trái (khác với dòng mục "Yêu cầu tin nhắn" trong hộp thư chính) */
  function reqHeader() {
    const t = Q('[data-e2e="message-title"]'); if (t && /yêu cầu tin nhắn|message requests/i.test(t.textContent)) return t;
    const maxR = sidebarRight();
    for (const el of textNodes(REQ_RE)) {
      const r = el.getBoundingClientRect(); if (!r.width || r.top < 0 || r.top > 110 || r.left > maxR || el.closest('[data-e2e="dm-new-conversation-item"]')) continue;
      const box = el.parentElement || el, bt = lc(box.innerText || box.textContent);
      if (/nhận được|you have|\d/.test(bt) || box.getBoundingClientRect().height > 90) continue;
      return el;
    }
    return null;
  }
  function inRequests() { return !!reqHeader(); }
  /* các dòng khách trong "Yêu cầu tin nhắn": ưu tiên data-e2e, không có thì dò theo vị trí trong cột trái */
  function reqItems() {
    const h = reqHeader(), minTop = h ? h.getBoundingClientRect().bottom + 2 : 60, maxR = sidebarRight();
    const std = convItems().filter(x => { const r = x.getBoundingClientRect(); return r.height > 0 && r.top >= minTop - 4; });
    if (std.length) return std;
    const rows = [];
    for (const el of textNodes(t => !/^\d+\+?$/.test(t) && !/^\d{1,2}:\d{2}$/.test(t))) {
      const r = el.getBoundingClientRect(); if (!r.width || r.top < minTop || r.right > maxR + 40) continue;
      let row = el;
      for (let i = 0; i < 8; i++) { const up = row.parentElement; if (!up || up === document.body) break; const ur = up.getBoundingClientRect(); if (ur.height > 120 || ur.right > maxR + 45 || up.scrollHeight > up.clientHeight + 40) break; row = up; }
      const rr = row.getBoundingClientRect();
      if (rr.height >= 44 && rr.height <= 120 && rr.width >= 180 && !rows.includes(row)) rows.push(row);
    }
    return rows.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  }
  /* bấm như chuột thật (qua bridge.js trong trang) — dự phòng .click() */
  async function realClick(el) {
    const mark = "c" + Date.now() + Math.random().toString(36).slice(2, 6);
    el.setAttribute("data-bcds-click", mark);
    const r = await bridgeCall("BCDS_CLICK", { mark }, "BCDS_CLICK_RES", 1500);
    if (!r.ok) { el.removeAttribute("data-bcds-click"); el.click(); }
  }
  async function openRequests() {
    if (inRequests()) return true;
    let p = null;
    const maxR = sidebarRight();
    const look = () => textNodes(REQ_RE).find(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left < maxR && r.top > 40; });
    p = look();
    if (!p) { const sc = listScroller(); if (sc) { for (let i = 0; i < 15 && !p; i++) { sc.scrollTop += sc.clientHeight * 0.8; await sleep(500); p = look(); } } }
    if (!p) return false;
    p.scrollIntoView({ block: "center" }); await sleep(200);
    await realClick(p);
    for (let i = 0; i < 20; i++) { await sleep(200); if (inRequests()) { await sleep(400); return true; } }
    return false;
  }
  /* nút "Chấp nhận" ở khung chat bên phải, nửa dưới màn hình (cạnh Chặn / Xoá) */
  function findAcceptBtn() {
    const minL = sidebarRight() - 10;
    for (const el of textNodes(t => t === "chấp nhận" || t === "accept")) {
      const r = el.getBoundingClientRect();
      if (!r.width || r.left < minL || r.top < window.innerHeight * 0.35) continue;
      const b = el.closest("button, [role='button']") || el, bt = lc(b.innerText || b.textContent), br = b.getBoundingClientRect();
      if (/chặn|block|xoá|xóa|delete|báo cáo|report/.test(bt) || br.height > 95) continue;
      return b;
    }
    return null;
  }
  async function scrollToBottom() { const sc = listScroller(); if (!sc) return; for (let i = 0; i < 30; i++) { const h = sc.scrollHeight; sc.scrollTop = h; await sleep(800); if (sc.scrollHeight === h) break; } }
  async function accRun() {
    const target = Math.max(1, Math.min(50, Number(root.getElementById("accN").value) || 10));
    const kws = String(set.skipKw || "").split(",").map(s => lc(s.trim())).filter(Boolean);
    const withAsk = set.askAfterAcc && autoAllowed();
    accRunning = true; accStop = false; renderAcc();
    if (!(await openRequests())) { accLog('Không thấy mục "Yêu cầu tin nhắn" (có thể đã hết yêu cầu).'); accRunning = false; return renderAcc(); }
    if (set.accOrder === "bottom") { accLog("⬆️ Cuộn xuống cuối để duyệt khách cũ trước…"); await scrollToBottom(); }
    const done = new Set(); let n = 0, miss = 0, asked = 0;
    while (!accStop && n < target) {
      const rl = rateLimited(); if (rl) { accLog(`🛑 TikTok cảnh báo "${rl}" — dừng khẩn cấp.`); break; }
      let items = reqItems().filter(x => !done.has(itemKey(x)));
      if (set.accOrder === "bottom") items = items.reverse();
      const it = items[0];
      if (!it) { accLog("Hết yêu cầu đang hiển thị."); break; }
      done.add(itemKey(it));
      const nm0 = itemName(it), pv = lc(itemPreview(it)), kw = kws.find(k => lc(nm0).includes(k) || pv.includes(k));
      if (kw) { accLog(`↷ Bỏ qua ${nm0} (có từ khoá "${kw}")`); continue; }
      const c = await openItem(it); const name = nm0 || c.name || c.id;
      await sleep(rnd(600, 1200));
      const b = findAcceptBtn();
      if (!b) { accLog("— " + name + ": không có nút Chấp nhận (đã nhắn được sẵn)"); if (++miss >= 5) { accLog("5 khách liền không có nút Chấp nhận — dừng."); break; } }
      else {
        await realClick(b); await sleep(1200);
        if (findAcceptBtn()) { accLog("⚠️ " + name + ": đã bấm Chấp nhận nhưng TikTok chưa nhận — dừng để bạn kiểm tra."); break; }
        n++; accToday++; miss = 0; setLocal({ bcds_acc_day: { day: today(), n: accToday } }); accLog("✅ Đã chấp nhận " + name);
        /* ⚡ 2-trong-1: duyệt xong tự gửi câu xin số (khách đã gửi số sẵn thì chỉ lấy số, không hỏi) */
        if (withAsk) {
          await sleep(rnd(1500, 2500));
          const ph = phonesOf(c.id);
          if (ph.length) { addPending(ph, c, "quét"); accLog(`📥 ${name} đã gửi số sẵn → thêm vào Nhận số.`); }
          else if (!autoLeft()) accLog(`Hết ${AUTO_MAX_DAY} lượt tự gửi hôm nay — chỉ duyệt, không hỏi số.`);
          else if (currentCustomer().id === c.id && editorEl() && await fillChat(pickAsk(cleanName(c.name || name)), { replace: true, quiet: true })) {
            await sleep(rnd(900, 1600));
            const r = currentCustomer().id === c.id ? await sendChat() : { ok: false, why: "đã đổi khách" };
            if (r.ok) { countAuto(); asked++; accLog("📨 Đã gửi câu xin số cho " + name); } else accLog("⚠️ Chưa gửi được câu xin số cho " + name + " (" + (r.why || "lỗi") + ")");
          } else accLog("⚠️ Chưa mở được ô chat của " + name + " để hỏi số.");
        }
      }
      renderAcc();
      if (accStop) break;
      const restNow = n && n % REST_EVERY === 0;
      const wait = restNow ? REST_SEC * 1000 : (withAsk ? rnd(5000, 10000) : rnd(2000, 5000));
      if (restNow) accLog(`☕ Nghỉ nhịp ${REST_SEC}s…`);
      for (let w = 0; w < wait && !accStop; w += 250) await sleep(250);
      if (!inRequests()) await openRequests();
    }
    accLog((accStop ? "⏹ Đã dừng" : "Xong") + ` — duyệt ${n} khách${withAsk ? `, gửi câu xin số ${asked} khách` : ""}.`);
    accRunning = false; renderAcc();
  }
  function renderAcc() {
    if (!root || !root.getElementById("accGo")) return;
    root.getElementById("accGo").textContent = accRunning ? "⏹ Dừng" : "▶ Bắt đầu duyệt";
    root.getElementById("accInfo").textContent = `Đã duyệt hôm nay: ${accToday} khách`;
    root.querySelectorAll("[data-ord]").forEach(b => b.classList.toggle("on", b.dataset.ord === set.accOrder));
    const aa = root.getElementById("accAsk"); aa.checked = !!set.askAfterAcc && autoAllowed(); aa.disabled = !autoAllowed();
    root.getElementById("accAskNote").textContent = autoAllowed() ? "" : " (quản lý đã tắt tự gửi)";
  }

  /* ================= 🕘 LỊCH SỬ ================= */
  function renderHis() {
    if (!root || !root.getElementById("hisList")) return;
    const q = lc(root.getElementById("hisQ").value.trim()).replace(/^@/, ""), t = today();
    const todayN = hist.filter(h => h.day === t).length;
    root.getElementById("hisToday").textContent = `Hôm nay (${todayN})`; root.getElementById("hisAll").textContent = `Tất cả (${hist.length})`;
    root.querySelectorAll("[data-hf]").forEach(b => b.classList.toggle("on", b.dataset.hf === histFilter));
    let rows = histFilter === "today" ? hist.filter(h => h.day === t) : hist;
    if (q) rows = rows.filter(h => h.phone.includes(q.replace(/\D/g, "") || "~") || lc(h.tiktokId).includes(q) || lc(h.name).includes(q));
    rows = rows.slice(0, 500);
    root.getElementById("hisList").innerHTML = rows.length ? rows.map(h => `<div class="it"><b>${esc(h.phone)}</b> <span class="sub">@${esc(h.tiktokId || "")} · ${esc(h.day.slice(8, 10) + "/" + h.day.slice(5, 7))}</span><a class="lk" href="https://zalo.me/${esc(h.phone)}" target="_blank" rel="noopener" title="Mở Zalo">💬</a><span class="x" data-cp="${esc(h.phone)}" title="Copy số">📋</span></div>`).join("") : `<div class="sub">${q ? "Không tìm thấy." : "Chưa có số nào."}</div>`;
  }
  async function copyText(t, msg) { try { await navigator.clipboard.writeText(t); status("ok", msg); } catch (e) { status("warn", "Không copy được — trình duyệt chặn."); } }

  /* tin nhắn nhanh: mẫu công ty (quản lý sửa trong app) + mẫu riêng của bạn (⚙️ Cài đặt) */
  function allQuick() {
    const co = (((remote && remote.cfg) || {}).quick || []).filter(q => q && q.text);
    return co.concat(localQuick.filter(q => q && q.text).map(q => Object.assign({ mine: true }, q)));
  }
  function quickText(q) {
    const cust = currentCustomer(), saved = hist.find(h => h.tiktokId === cust.id), pend = pending.filter(p => p.tiktokId === cust.id).slice(-1)[0];
    return q.text.replace(/\{sdt\}/gi, (pend && pend.phone) || (saved && saved.phone) || "").replace(/\{id\}/gi, cust.id ? "@" + cust.id : "").replace(/\{ten\}/gi, cleanName(cust.name));
  }
  function cancelCd(msg) { if (cdTimer) { clearInterval(cdTimer); cdTimer = null; ui.cd.classList.add("hide"); if (msg) status("warn", msg); } }
  async function useQuick(i, auto) {
    const q = allQuick()[i]; if (!q) return status("warn", "Chưa có tin nhắn nhanh số " + (i + 1) + ".");
    const cust = currentCustomer();
    cancelCd();
    if (!(await fillChat(quickText(q), { replace: true }))) return;
    if (auto) status("ok", `⚡ Đã tự điền tin nhắn nhanh #1 cho @${cust.id}.`);
    /* ⏱ Tự bấm Gửi sau X giây (có nút Huỷ) */
    if (!set.autoSendQuick || !autoAllowed()) return;
    if (!autoLeft()) return status("warn", `Đã tự gửi ${AUTO_MAX_DAY} tin hôm nay — bạn tự bấm Enter.`);
    let left = Math.max(0, Math.min(30, Number(set.autoSendSec) || 0));
    const fire = async () => {
      cancelCd();
      if (currentCustomer().id !== cust.id) return status("warn", "Đã đổi khách — huỷ tự gửi.");
      const r = await sendChat();
      if (r.ok) { countAuto(); status("ok", `📨 Đã tự gửi tin nhắn nhanh cho @${cust.id}.`); } else status("warn", "Chưa tự gửi được (" + (r.why || "lỗi") + ") — bạn bấm Enter.");
    };
    if (!left) return fire();
    ui.cd.classList.remove("hide"); ui.cdTxt.textContent = `⏳ Tự gửi sau ${left}s`;
    cdTimer = setInterval(() => { left--; if (currentCustomer().id !== cust.id) return cancelCd("Đã đổi khách — huỷ tự gửi."); if (left <= 0) fire(); else ui.cdTxt.textContent = `⏳ Tự gửi sau ${left}s`; }, 1000);
  }

  /* ---------- giao diện ---------- */
  function status(kind, text) { if (!ui.status) return; ui.status.className = "st " + kind; ui.status.textContent = text; ui.status.style.display = text ? "block" : "none"; }
  function render() {
    if (!root) return;
    const cust = currentCustomer(), cfg = (remote && remote.cfg) || {}, nicks = (remote && remote.nicks) || [];
    const myNick = shopNick ? nicks.find(n => lc(String(n.nick || "").replace(/^@+/, "")) === lc(shopNick)) : null;
    const savedCust = cust.id ? hist.filter(h => h.tiktokId && lc(h.tiktokId) === lc(cust.id)) : [];
    const todayN = hist.filter(h => h.day === today()).length;
    const upd = cfg.latest && verNum(cfg.latest) > verNum(VERSION);
    ui.head.innerHTML = `<b>📥 Lấy số TikTok</b> <span class="sub">v${VERSION}${remote && remote.name ? " · " + esc(remote.name) : ""} · Hôm nay: ${todayN}</span>`;
    const last = savedCust[0];
    ui.info.innerHTML =
      (!ui.hasKey ? `<div class="warn">Chưa nối app — <a href="#" data-act="opt">dán mã kết nối</a></div>` : "") +
      (upd ? `<div class="warn">🆕 Có bản ${esc(cfg.latest)} — ${cfg.storeUrl ? `<a href="${esc(cfg.storeUrl)}" target="_blank" rel="noopener">cập nhật</a>` : "Chrome sẽ tự cập nhật"}</div>` : "") +
      (cfg.notice ? `<div class="note">📢 ${esc(cfg.notice)}</div>` : "") +
      `<div class="row"><span>Nick shop: <b>${shopNick ? "@" + esc(shopNick) : "—"}</b></span>${shopNick && ui.hasKey ? (myNick ? `<span class="ok">✓ ${esc(myNick.source || "tự chọn nguồn")}</span>` : `<span class="bad">chưa được gán</span>`) : ""}</div>` +
      `<div class="row"><span>Khách: <b>${cust.id ? "@" + esc(cust.id) : "chưa mở chat"}</b>${cust.name ? " · " + esc(cust.name) : ""}</span></div>` +
      (last ? `<div class="saved" title="${esc(savedCust.map(h => h.phone + " · " + h.day).join("\n"))}">✓ Đã gửi${savedCust.length > 1 ? " " + savedCust.length + " số, mới nhất" : ""}: <b>${esc(last.phone)}</b> (${esc(last.day.slice(8, 10) + "/" + last.day.slice(5, 7))}) <a href="https://zalo.me/${esc(last.phone)}" target="_blank" rel="noopener">💬 Zalo</a></div>` : "");
    ui.list.innerHTML = pending.length ? pending.map((p, i) => `<div class="it"><b>${esc(p.phone)}</b> <span class="sub">@${esc(p.tiktokId)}</span><span class="x" data-del="${i}" title="Bỏ">✕</span></div>`).join("") : `<div class="sub">Chưa có số nào. Mở chat khách → <b>🔍 Quét</b> (tự quét khi đổi khách), hoặc dán số vào ô bên dưới.</div>`;
    ui.sendBtn.textContent = pending.length ? `📤 Gửi ${pending.length} số về app` : "📤 Gửi về app";
    ui.sendBtn.disabled = !pending.length;
    const quick = allQuick();
    ui.quick.innerHTML = quick.length ? quick.map((q, i) => `<button class="qb${q.mine ? " mine" : ""}" data-q="${i}" title="${esc(quickText(q))}${i < 9 ? " (Alt+" + (i + 1) + ")" : ""}">${i < 9 ? `<b>${i + 1}</b> ` : "⚡ "}${esc(q.label || "Mẫu " + (i + 1))}</button>`).join("") : `<span class="sub">Chưa có tin nhắn nhanh — thêm ở <a href="#" data-act="opt">⚙️ Cài đặt</a>.</span>`;
    root.getElementById("optFill").checked = !!set.autoFill1;
    const os = root.getElementById("optSend"); os.checked = !!set.autoSendQuick && autoAllowed(); os.disabled = !autoAllowed();
    if (root.activeElement !== root.getElementById("optSec")) root.getElementById("optSec").value = set.autoSendSec;
    root.getElementById("optSendNote").textContent = autoAllowed() ? "" : " (quản lý đã tắt)";
    ui.kpi.textContent = `Hôm nay đã gửi: ${todayN} số`;
    if (root.getElementById("vHis") && !root.getElementById("vHis").classList.contains("hide")) renderHis();
    if (ui.clamp) requestAnimationFrame(ui.clamp);
  }

  function mount() {
    const host = document.createElement("div");
    host.id = "bcds-lsn-host";
    host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483646;";
    document.documentElement.appendChild(host);
    root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>
      .box{width:310px;font:13px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#e8eaf0;background:#141a2b;border:1px solid #2c3550;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.45);overflow:hidden}
      .hd{display:flex;align-items:center;gap:6px;padding:8px 10px;background:#1c2440;cursor:move;user-select:none}.hd .sp{flex:1}.hd button{background:none;border:0;color:#aab;cursor:pointer;font-size:14px}
      .bd{padding:8px 10px;max-height:72vh;overflow:auto}.mini .bd{display:none}
      .sub{color:#8f98b3;font-size:12px}.row{display:flex;justify-content:space-between;gap:6px;margin:2px 0}.ok{color:#5fd38d;font-size:12px}.bad{color:#ff8a80;font-size:12px}
      .warn{background:#3a2a10;color:#ffcf7a;border-radius:8px;padding:4px 8px;margin:4px 0}.note{background:#13304a;color:#a9d6ff;border-radius:8px;padding:4px 8px;margin:4px 0}
      .saved{background:#12351f;color:#9ff0bd;border-radius:8px;padding:4px 8px;margin:4px 0;font-size:12px}.saved a{color:#c8ffd9;margin-left:4px}
      .warn a{color:#ffe0a6}.list{margin:6px 0;max-height:160px;overflow:auto;border:1px dashed #2c3550;border-radius:8px;padding:4px 6px}
      .it{display:flex;gap:6px;align-items:center;padding:2px 0}.it .x{margin-left:auto;cursor:pointer;opacity:.6}.it .lk{margin-left:auto;text-decoration:none}.it .lk + .x{margin-left:4px}
      button.b{border:0;border-radius:9px;padding:7px 10px;cursor:pointer;font-weight:600;font-size:13px}.pri{background:#fe2c55;color:#fff;width:100%}.pri:disabled{opacity:.5;cursor:default}.gh{background:#26304d;color:#dfe3f0}
      textarea,input.tx{width:100%;box-sizing:border-box;background:#0d1220;color:#e8eaf0;border:1px solid #2c3550;border-radius:8px;padding:6px;font:13px system-ui;resize:vertical}
      .flex{display:flex;gap:6px;margin:6px 0}.qwrap{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}.qb{background:#26304d;color:#dfe3f0;border:0;border-radius:8px;padding:5px 8px;cursor:pointer;font-size:12px}.qb b{color:#fe8aa3}.qb.mine{background:#2a3a2e}.sub a{color:#9fb6ff}
      .st{white-space:pre-line;border-radius:8px;padding:6px 8px;margin:6px 0;display:none}.st.ok{background:#12351f;color:#9ff0bd}.st.warn{background:#3a2a10;color:#ffcf7a}.st.err{background:#3d1518;color:#ffb3b3}
      .ft{display:flex;justify-content:space-between;align-items:center;margin-top:6px}
      .tabs{display:flex;gap:3px;margin:0 0 6px}.tab{flex:1;background:#1c2440;color:#aab3cf;border:0;border-radius:8px;padding:6px 2px;cursor:pointer;font-size:11.5px;font-weight:600}.tab.on{background:#3a1d2a;color:#ff9ab0}
      .seg{display:flex;gap:4px;margin:6px 0}.seg button{flex:1;background:#1c2440;color:#aab3cf;border:1px solid #2c3550;border-radius:8px;padding:5px 4px;cursor:pointer;font-size:12px}.seg button.on{background:#3a1d2a;color:#ff9ab0;border-color:#5a2a3c}.seg button:disabled{opacity:.4;cursor:default}
      .hide{display:none!important}.log{max-height:130px;overflow:auto;border:1px dashed #2c3550;border-radius:8px;padding:4px 6px;margin:6px 0;font-size:12px}.log div{padding:1px 0}
      .chk{display:flex;gap:6px;align-items:center;margin:3px 0}
      .cd{display:flex;gap:6px;align-items:center;background:#3a2a10;color:#ffcf7a;border-radius:8px;padding:4px 8px;margin:6px 0}.cd button{margin-left:auto}
      .cdl{color:#ffcf7a;font-size:12px;min-height:16px}
      input.num{width:52px;background:#0d1220;color:#e8eaf0;border:1px solid #2c3550;border-radius:8px;padding:4px;font-size:13px}</style>
      <div class="box" id="box"><div class="hd" id="hd"><span id="head"></span><span class="sp"></span><button id="min" title="Thu gọn">—</button></div>
      <div class="bd"><div class="tabs"><button class="tab on" data-tab="get">📥 Nhận số</button><button class="tab" data-tab="ask">💬 Hỏi số</button><button class="tab" data-tab="acc">✅ Duyệt YC</button><button class="tab" data-tab="his">🕘 Lịch sử</button></div>

        <div id="vAsk" class="hide">
          <div class="flex"><button class="b gh" id="askScan" style="flex:1">🔍 Quét đang thấy</button><button class="b gh" id="askScroll" style="flex:1">⏬ Cuộn & quét</button><button class="b gh" id="askReset" title="Xoá danh sách chờ hỏi">🗑</button></div>
          <label class="sub chk"><input type="checkbox" id="askAll"> Lấy cả khách nhắn cuối mà shop chưa trả lời (không chỉ dòng "Yêu cầu trò chuyện…")</label>
          <div class="sub" id="askInfo"></div>
          <div class="list" id="askQ" style="max-height:110px"></div>
          <div class="seg"><button data-mode="semi">🛡️ Bán tự động</button><button data-mode="auto">🤖 Tự động</button></div>
          <div id="askSemi"><div class="sub">Tự mở khách + <b>điền sẵn câu xin số</b> → bạn bấm <b>Enter</b> gửi → <b>Alt+N</b> sang khách tiếp. Khách đã gửi số sẵn thì tự bỏ qua.</div>
            <div class="flex"><button class="b pri" id="askNext">▶ Tiếp theo (Alt+N)</button><button class="b gh" id="askRe" title="Đổi câu khác">🔄</button><button class="b gh" id="askSkip" title="Bỏ qua khách này">⏭</button></div></div>
          <div id="askAutoBox"><div class="sub">Tự mở → điền → <b>tự bấm Gửi</b> lần lượt, chờ ngẫu nhiên giữa mỗi khách. Tự dừng khi TikTok cảnh báo gửi quá nhanh.</div>
            <div class="flex" style="align-items:center"><span class="sub">Chờ</span><input class="num" id="dMin" type="number" min="${MIN_GAP_SEC}" max="120"><span class="sub">–</span><input class="num" id="dMax" type="number" min="${MIN_GAP_SEC}" max="180"><span class="sub">giây/khách</span></div>
            <div class="flex"><button class="b pri" id="askGo">▶ Chạy tự động</button><button class="b gh hide" id="askPause">⏸ Tạm dừng</button></div>
            <div class="sub" id="askAutoInfo"></div></div>
          <div class="cdl" id="askCd"></div>
          <div class="flex" style="align-items:center"><span class="sub" style="white-space:nowrap">Gọi khách nick toàn icon là:</span><input class="tx" id="fallback" style="padding:3px 6px"></div>
          <div class="log" id="askLog"></div>
        </div>

        <div id="vAcc" class="hide">
          <div class="sub">Tự mở mục <b>Yêu cầu tin nhắn</b> → mở từng khách → bấm <b>Chấp nhận</b>, nghỉ 2–5 giây giữa mỗi khách, cứ ${REST_EVERY} khách nghỉ ${REST_SEC} giây.</div>
          <div class="seg"><button data-ord="top">⬇️ Mới nhất trước</button><button data-ord="bottom">⬆️ Cũ nhất trước</button></div>
          <label class="sub chk"><input type="checkbox" id="accAsk"> ⚡ Duyệt xong tự gửi luôn câu xin số<span id="accAskNote"></span></label>
          <div class="flex" style="align-items:center"><span class="sub" style="white-space:nowrap">Bỏ qua nếu có:</span><input class="tx" id="skipKw" placeholder="từ khoá, cách nhau dấu phẩy" style="padding:3px 6px"></div>
          <div class="flex" style="align-items:center"><span class="sub">Số khách:</span><input class="num" id="accN" type="number" min="1" max="50" value="10"><button class="b pri" id="accGo">▶ Bắt đầu duyệt</button></div>
          <div class="sub" id="accInfo"></div>
          <div class="log" id="accLog"></div>
        </div>

        <div id="vHis" class="hide">
          <div class="seg"><button data-hf="today" id="hisToday">Hôm nay</button><button data-hf="all" id="hisAll">Tất cả</button></div>
          <input class="tx" id="hisQ" placeholder="🔎 Tìm số / @ID / tên khách">
          <div class="list" id="hisList" style="max-height:240px"></div>
          <button class="b gh" id="hisCopy" style="width:100%">📋 Copy toàn bộ số hôm nay</button>
          <div class="sub" style="margin-top:4px">Chỉ lưu trên máy này các số đã gửi về app thành công (2 tháng gần nhất).</div>
        </div>

        <div id="vGet"><div id="info"></div>
        <div class="flex"><button class="b gh" id="scan" style="flex:1">🔍 Quét số khách này</button></div>
        <div class="list" id="list"></div>
        <textarea id="manual" rows="2" placeholder="Dán / gõ số của khách đang mở rồi bấm Thêm"></textarea>
        <div class="flex"><button class="b gh" id="add" style="flex:0 0 auto;white-space:nowrap">➕ Thêm</button><button class="b pri" id="send">📤 Gửi về app</button></div>
        <div class="st" id="status"></div>
        <div class="cd hide" id="cd"><span id="cdTxt"></span><button class="b gh" id="cdCancel">Huỷ gửi</button></div>
        <div class="sub">💬 Tin nhắn nhanh — bấm hoặc <b>Alt+1…9</b> · biến <b>{sdt}</b> <b>{id}</b> <b>{ten}</b>:</div><div class="qwrap" id="quick"></div>
        <label class="sub chk"><input type="checkbox" id="optFill"> ⚡ Quét / dán được số mới → tự điền tin nhắn nhanh #1</label>
        <label class="sub chk"><input type="checkbox" id="optSend"> ⏱ Tự bấm Gửi tin nhắn nhanh sau <input class="num" id="optSec" type="number" min="0" max="30" style="width:40px"> giây<span id="optSendNote"></span></label>
        <div class="sub" style="margin-top:4px">⌨️ Alt+Q quét · Alt+S gửi về app · Alt+N hỏi số khách tiếp</div></div>
        <div class="ft"><span class="sub" id="kpi"></span><a href="#" class="sub" data-act="opt">⚙️ Cài đặt</a></div></div></div>`;
    const $ = id => root.getElementById(id);
    ui = Object.assign(ui, { box: $("box"), head: $("head"), info: $("info"), list: $("list"), manual: $("manual"), sendBtn: $("send"), status: $("status"), quick: $("quick"), kpi: $("kpi"), cd: $("cd"), cdTxt: $("cdTxt"), askCd: $("askCd") });
    $("scan").onclick = () => scan(true);
    root.querySelectorAll(".tab").forEach(b => b.onclick = () => setTab(b.dataset.tab));
    /* Hỏi số */
    $("askScan").onclick = () => askScan(false);
    $("askScroll").onclick = scrollScan;
    $("askNext").onclick = () => askNext(false);
    $("askSkip").onclick = () => askNext(true);
    $("askRe").onclick = askReroll;
    $("askReset").onclick = () => { if (askRunning) return; askQueue = []; askCur = null; saveAsk(); renderAsk(); };
    $("askGo").onclick = askAuto;
    $("askPause").onclick = () => { askPause = !askPause; renderAsk(); };
    root.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => { if (askRunning) return; set.askMode = b.dataset.mode; saveSet(); renderAsk(); });
    $("dMin").value = set.dMin; $("dMax").value = set.dMax; $("fallback").value = set.fallback;
    $("dMin").onchange = () => { set.dMin = Math.max(MIN_GAP_SEC, Number($("dMin").value) || DEFAULT_SET.dMin); if (set.dMax < set.dMin) set.dMax = set.dMin; $("dMin").value = set.dMin; $("dMax").value = set.dMax; saveSet(); };
    $("dMax").onchange = () => { set.dMax = Math.max(set.dMin, Number($("dMax").value) || DEFAULT_SET.dMax); $("dMax").value = set.dMax; saveSet(); };
    $("fallback").onchange = () => { set.fallback = $("fallback").value.trim().slice(0, 20) || "bạn"; $("fallback").value = set.fallback; saveSet(); };
    /* Duyệt YC */
    $("accGo").onclick = () => accRunning ? (accStop = true) : accRun();
    root.querySelectorAll("[data-ord]").forEach(b => b.onclick = () => { if (accRunning) return; set.accOrder = b.dataset.ord; saveSet(); renderAcc(); });
    $("accAsk").onchange = () => { set.askAfterAcc = $("accAsk").checked; saveSet(); };
    $("skipKw").value = set.skipKw; $("skipKw").onchange = () => { set.skipKw = $("skipKw").value.slice(0, 300); saveSet(); };
    /* Lịch sử */
    root.querySelectorAll("[data-hf]").forEach(b => b.onclick = () => { histFilter = b.dataset.hf; renderHis(); });
    $("hisQ").oninput = renderHis;
    $("hisCopy").onclick = () => { const ph = hist.filter(h => h.day === today()).map(h => h.phone); if (!ph.length) return status("warn", "Hôm nay chưa có số nào."); copyText(ph.join("\n"), `Đã copy ${ph.length} số hôm nay.`); };
    /* Nhận số */
    $("optFill").onchange = () => { set.autoFill1 = $("optFill").checked; saveSet(); };
    $("optSend").onchange = () => { set.autoSendQuick = $("optSend").checked; saveSet(); if (!set.autoSendQuick) cancelCd(); };
    $("optSec").onchange = () => { set.autoSendSec = Math.max(0, Math.min(30, Number($("optSec").value) || 0)); $("optSec").value = set.autoSendSec; saveSet(); };
    $("cdCancel").onclick = () => cancelCd("Đã huỷ tự gửi — tin vẫn nằm trong ô chat.");
    getLocal(["bcds_tab"]).then(d => setTab(d.bcds_tab || "get"));
    $("add").onclick = addManual;
    ui.sendBtn.onclick = sendAll;
    $("min").onclick = () => { ui.box.classList.toggle("mini"); setLocal({ bcds_mini: ui.box.classList.contains("mini") }); setTimeout(() => ui.clamp && ui.clamp(), 30); };
    root.addEventListener("click", e => {
      const t = e.target, ds = t.dataset || {};
      if (ds.act === "opt") { e.preventDefault(); send({ type: "BCDS_OPEN_OPTIONS" }); }
      if (ds.del != null) { pending.splice(Number(ds.del), 1); savePending(); render(); }
      if (ds.q != null) useQuick(Number(ds.q));
      if (ds.askdel != null) { e.preventDefault(); askQueue.splice(Number(ds.askdel), 1); saveAsk(); renderAsk(); }
      if (ds.cp) copyText(ds.cp, "Đã copy " + ds.cp);
    });
    root.addEventListener("change", e => { const ds = e.target.dataset || {}; if (ds.askon != null) { const q = askQueue[Number(ds.askon)]; if (q) { q.off = !e.target.checked; saveAsk(); renderAsk(); } } });
    /* kéo bảng */
    let drag = null; const hd = $("hd");
    hd.addEventListener("mousedown", e => { if (e.target.tagName === "BUTTON") return; const r = host.getBoundingClientRect(); drag = { x: e.clientX, y: e.clientY, r: window.innerWidth - r.right, b: window.innerHeight - r.bottom }; e.preventDefault(); });
    const clamp = (r, b) => { const w = host.offsetWidth || 310, h = host.offsetHeight || 60;
      host.style.right = Math.min(Math.max(0, r), Math.max(0, window.innerWidth - w)) + "px";
      host.style.bottom = Math.min(Math.max(0, b), Math.max(0, window.innerHeight - h)) + "px"; };
    ui.clamp = () => clamp(parseFloat(host.style.right) || 0, parseFloat(host.style.bottom) || 0);
    window.addEventListener("mousemove", e => { if (!drag) return; clamp(drag.r - (e.clientX - drag.x), drag.b - (e.clientY - drag.y)); });
    window.addEventListener("mouseup", () => { if (drag) { drag = null; setLocal({ bcds_pos: { r: host.style.right, b: host.style.bottom } }); } });
    window.addEventListener("resize", () => ui.clamp());
    hd.addEventListener("dblclick", () => { clamp(16, 16); setLocal({ bcds_pos: null }); });
    getLocal(["bcds_mini", "bcds_pos"]).then(d => { if (d.bcds_mini) ui.box.classList.add("mini"); if (d.bcds_pos) { host.style.right = d.bcds_pos.r; host.style.bottom = d.bcds_pos.b; } setTimeout(ui.clamp, 50); });
  }

  /* ---------- khởi động ---------- */
  async function start() {
    await loadState();
    shopNick = detectShopNick();
    mount(); render();
    send({ type: "BCDS_REFRESH" }).then(r => { if (r && r.ok) { remote = r; render(); renderAsk(); renderAcc(); } });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== "local") return;
      if (ch.bcds_remote) { remote = ch.bcds_remote.newValue; if (!autoAllowed()) { askStop = true; cancelCd(); } renderAsk(); renderAcc(); }
      if (ch.bcds_pending) pending = ch.bcds_pending.newValue || [];
      if (ch.bcds_app_key) ui.hasKey = !!ch.bcds_app_key.newValue;
      if (ch.bcds_quick_local) localQuick = ch.bcds_quick_local.newValue || [];
      render();
    });
    window.addEventListener("keydown", e => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const k = (e.code || "").replace(/^Digit|^Numpad|^Key/, "");
      if (/^[1-9]$/.test(k)) { e.preventDefault(); e.stopPropagation(); useQuick(Number(k) - 1); }
      else if (k === "Q") { e.preventDefault(); scan(true); }
      else if (k === "S") { e.preventDefault(); sendAll(); }
      else if (k === "N") { e.preventDefault(); askNext(false); }
    }, true);
    /* bạn tự gõ / bấm Enter trong ô chat khi đang đếm ngược → huỷ tự gửi để không gửi trùng */
    document.addEventListener("keydown", e => { if (cdTimer && !e.altKey && e.target && e.target.isContentEditable) cancelCd(); }, true);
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
