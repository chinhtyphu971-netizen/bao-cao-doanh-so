"use strict";
const $ = id => document.getElementById(id);
$("ver").textContent = "Phiên bản " + chrome.runtime.getManifest().version;
chrome.storage.local.get(["bcds_app_key", "bcds_remote"], d => {
  if (d.bcds_app_key) $("key").placeholder = "Đã có mã kết nối (dán mã mới để đổi)";
  if (d.bcds_remote && d.bcds_remote.name) show("ok", "Đang nối với: " + d.bcds_remote.name + nickText(d.bcds_remote.nicks));
});
function nickText(nicks) { return (nicks && nicks.length) ? "\nNick đã gán: " + nicks.map(n => n.nick + " → " + (n.source || "tự chọn nguồn")).join(", ") : "\n⚠️ Chưa có nick TikTok nào được gán cho bạn — báo quản lý gán trong app (Thống kê MKT → 🏷️ Nick TikTok)."; }
function show(kind, text) { const s = $("st"); s.className = "st " + kind; s.textContent = text; s.style.display = "block"; }
$("save").onclick = () => {
  const key = $("key").value.trim();
  if (!/^[A-Za-z0-9]{20,64}$/.test(key)) return show("err", "Mã kết nối không đúng — copy lại trong app.");
  $("save").disabled = true; show("ok", "⏳ Đang kiểm tra...");
  chrome.runtime.sendMessage({ type: "BCDS_TEST_KEY", key }, r => {
    $("save").disabled = false;
    if (chrome.runtime.lastError || !r || !r.ok) return show("err", "❌ " + ((r && r.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || "Không kết nối được"));
    $("key").value = ""; $("key").placeholder = "Đã có mã kết nối (dán mã mới để đổi)";
    show("ok", "✅ Đã nối app: " + (r.name || "") + nickText(r.nicks) + "\nMở tin nhắn TikTok để dùng (tải lại trang nếu đang mở).");
  });
};

/* 💬 tin nhắn nhanh: mẫu công ty (từ app) + mẫu riêng (lưu trên máy) */
function renderQuick(remote, mine) {
  const co = ((remote && remote.cfg && remote.cfg.quick) || []).filter(q => q && q.text);
  $("coList").innerHTML = co.length ? co.map((q, i) => "<li>" + (i < 9 ? "Alt+" + (i + 1) + " · " : "") + "<b>" + esc(q.label || "") + "</b>: " + esc(q.text) + "</li>").join("") : "<li>Chưa có (quản lý thêm trong app: Thống kê MKT → 🏷️ Nick TikTok → ⚙️ Tiện ích)</li>";
  $("myQuick").value = (mine || []).map(q => (q.label || "") + " | " + (q.text || "")).join("\n");
  $("coList").dataset.n = co.length;
}
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
chrome.storage.local.get(["bcds_remote", "bcds_quick_local"], d => renderQuick(d.bcds_remote, d.bcds_quick_local));
chrome.storage.onChanged.addListener((ch, area) => { if (area === "local" && ch.bcds_remote) chrome.storage.local.get(["bcds_remote", "bcds_quick_local"], d => renderQuick(d.bcds_remote, d.bcds_quick_local)); });
$("saveQuick").onclick = () => {
  const list = $("myQuick").value.split("\n").map(l => l.trim()).filter(Boolean).map(l => { const i = l.indexOf("|"); return i < 0 ? { label: l.slice(0, 20), text: l } : { label: l.slice(0, i).trim().slice(0, 40), text: l.slice(i + 1).trim().slice(0, 600) }; }).filter(q => q.text).slice(0, 20);
  chrome.storage.local.set({ bcds_quick_local: list }, () => {
    const s = $("stQ"), n = Number($("coList").dataset.n || 0);
    s.className = "st ok"; s.style.display = "block";
    s.textContent = "✅ Đã lưu " + list.length + " mẫu riêng" + (list.length ? " (phím tắt Alt+" + (n + 1) + (n + list.length > n + 1 ? "…Alt+" + Math.min(9, n + list.length) : "") + ")" : "") + ". Trang TikTok đang mở tự cập nhật.";
  });
};
