/* Chạy trong trang TikTok (MAIN world):
   - BCDS_FILL: điền chữ vào ô chat bằng sự kiện "dán" giống người dùng (ô chat TikTok là Draft.js/React — sửa thẳng nội dung sẽ làm TikTok báo lỗi).
     replace=true → chọn hết chữ cũ trong ô rồi dán đè (dùng cho nút 🔄 đổi câu).
   - BCDS_SENDMSG: bấm nút Gửi của TikTok (chỉ khi ô chat đang có chữ) — chỉ được gọi khi bạn BẬT chế độ tự gửi. */
(function () {
  "use strict";
  if (window.__BCDS_BRIDGE__) return;
  window.__BCDS_BRIDGE__ = true;
  const editor = () => document.querySelector('[data-e2e="dm-new-input-editor"] [contenteditable="true"]') || document.querySelector('[data-e2e="message-input-area"] [contenteditable="true"]');
  const reply = (type, id, extra) => setTimeout(() => window.postMessage(Object.assign({ type, id }, extra), "*"), 150);

  function findSendBtn(el) {
    for (const sel of ['[data-e2e="message-send"]', '[data-e2e="dm-new-send-button"]', '[class*="SendButton"]', '[class*="IconSend"]']) {
      const n = document.querySelector(sel);
      if (!n || (n.closest && n.closest("#bcds-lsn-host"))) continue;
      const b = n.closest("button, [role='button']") || n, r = b.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && !b.disabled && b.getAttribute("aria-disabled") !== "true") return b;
    }
    const er = el.getBoundingClientRect();
    for (const b of document.querySelectorAll("button, [role='button']")) {
      if (b.disabled || b.getAttribute("aria-disabled") === "true") continue;
      const br = b.getBoundingClientRect();
      if (br.width <= 0 || Math.abs((br.top + br.bottom) / 2 - (er.top + er.bottom) / 2) > 45 || br.left < er.left || br.left > er.right + 160) continue;
      const label = ((b.getAttribute("aria-label") || "") + " " + (b.getAttribute("title") || "") + " " + (b.textContent || "")).trim().toLowerCase();
      if (/^(gửi|send)$/.test(label) || /send\s*message|gửi tin nhắn/.test(label)) return b;
    }
    return null;
  }

  window.addEventListener("message", e => {
    if (e.source !== window || !e.data) return;
    const d = e.data;
    if (d.type === "BCDS_FILL") {
      const text = String(d.text || "").slice(0, 2000);
      let ok = false;
      try {
        const ce = editor();
        if (ce) {
          ce.focus();
          if (d.replace && ce.textContent.trim()) { const sel = window.getSelection(), rg = document.createRange(); rg.selectNodeContents(ce); sel.removeAllRanges(); sel.addRange(rg); }
          const dt = new DataTransfer(); dt.setData("text/plain", text);
          ce.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
          ok = true;
        }
      } catch (err) { ok = false; }
      reply("BCDS_FILL_RES", d.id, { ok });
    } else if (d.type === "BCDS_CLICK") {
      /* bấm "thật" như chuột (pointerdown → mousedown → pointerup → mouseup → click) vào phần tử được đánh dấu — nút Chấp nhận của TikTok không nhận .click() thường */
      let ok = false;
      try {
        const el = document.querySelector('[data-bcds-click="' + String(d.mark).replace(/"/g, "") + '"]');
        if (el) {
          el.removeAttribute("data-bcds-click");
          el.scrollIntoView({ block: "nearest" });
          const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
          let hit = document.elementFromPoint(x, y); if (!hit || !(el.contains(hit) || hit.contains(el))) hit = el;
          const o = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", isPrimary: true };
          hit.dispatchEvent(new PointerEvent("pointerdown", o)); hit.dispatchEvent(new MouseEvent("mousedown", o));
          o.buttons = 0;
          hit.dispatchEvent(new PointerEvent("pointerup", o)); hit.dispatchEvent(new MouseEvent("mouseup", o)); hit.dispatchEvent(new MouseEvent("click", o));
          ok = true;
        }
      } catch (err) { ok = false; }
      reply("BCDS_CLICK_RES", d.id, { ok });
    } else if (d.type === "BCDS_SENDMSG") {
      let ok = false, why = "";
      try {
        const ce = editor();
        if (!ce) why = "Không thấy ô chat";
        else if (!ce.textContent.trim()) why = "Ô chat đang trống";
        else {
          const b = findSendBtn(ce);
          if (b) { b.click(); ok = true; }
          else {
            ce.focus();
            const o = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
            ce.dispatchEvent(new KeyboardEvent("keydown", o)); ce.dispatchEvent(new KeyboardEvent("keypress", o)); ce.dispatchEvent(new KeyboardEvent("keyup", o));
            ok = true;
          }
        }
      } catch (err) { why = String(err); }
      setTimeout(() => { const ce = editor(); window.postMessage({ type: "BCDS_SENDMSG_RES", id: d.id, ok: ok && !(ce && ce.textContent.trim()), why: why || (ok ? "Ô chat vẫn còn chữ — có thể chưa gửi được" : "") }, "*"); }, 900);
    }
  });
})();
