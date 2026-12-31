/* Chạy trong trang TikTok (MAIN world): điền chữ vào ô chat bằng sự kiện "dán" giống người dùng — ô chat TikTok (Draft.js/React)
   nhận đúng và KHÔNG bị lỗi giao diện như khi sửa thẳng nội dung. Chỉ điền, không bao giờ bấm gửi. */
(function () {
  "use strict";
  if (window.__BCDS_BRIDGE__) return;
  window.__BCDS_BRIDGE__ = true;
  window.addEventListener("message", e => {
    if (e.source !== window || !e.data || e.data.type !== "BCDS_FILL") return;
    const id = e.data.id, text = String(e.data.text || "").slice(0, 2000);
    let ok = false;
    try {
      const ce = document.querySelector('[data-e2e="dm-new-input-editor"] [contenteditable="true"]') || document.querySelector('[data-e2e="message-input-area"] [contenteditable="true"]');
      if (ce) {
        ce.focus();
        const dt = new DataTransfer(); dt.setData("text/plain", text);
        ce.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
        ok = true;
      }
    } catch (err) { ok = false; }
    setTimeout(() => window.postMessage({ type: "BCDS_FILL_RES", id, ok }, "*"), 150);
  });
})();
