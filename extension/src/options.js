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
