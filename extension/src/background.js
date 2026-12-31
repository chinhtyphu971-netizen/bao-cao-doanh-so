/* Lấy số TikTok – nền: gọi máy chủ app Báo cáo doanh số (tránh lỗi CORS từ trang TikTok), lưu cấu hình từ xa */
"use strict";
const API = "https://14-225-27-58.sslip.io/api/mkt-intake";
const CFG_KEY = "bcds_remote", KEY_KEY = "bcds_app_key";

const getLocal = keys => new Promise(r => chrome.storage.local.get(keys, d => r(d || {})));
const setLocal = obj => new Promise(r => chrome.storage.local.set(obj, r));

async function call(method, body, keyOverride) {
  const key = keyOverride || (await getLocal([KEY_KEY]))[KEY_KEY] || "";
  if (!key) throw new Error("Chưa dán mã kết nối app — bấm biểu tượng tiện ích → dán mã.");
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 25000);
  try {
    const res = await fetch(API, { method, headers: Object.assign({ "X-Intake-Key": key }, body ? { "Content-Type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
    let j = {}; try { j = await res.json(); } catch (e) {}
    if (!res.ok || !j.ok) throw new Error(j.error || ("Máy chủ báo lỗi " + res.status));
    return j;
  } catch (e) {
    if (e && e.name === "AbortError") throw new Error("Máy chủ phản hồi chậm, thử lại sau.");
    throw e;
  } finally { clearTimeout(t); }
}

/* Tải lại cấu hình từ app (tin nhắn nhanh, thông báo, nick đã gán, bản mới nhất) */
async function refresh(keyOverride) {
  const j = await call("GET", null, keyOverride);
  const remote = { at: Date.now(), name: j.name || "", uid: j.uid || "", nicks: j.nicks || [], cfg: j.cfg || {} };
  await setLocal({ [CFG_KEY]: remote });
  return remote;
}

chrome.runtime.onInstalled.addListener(() => { chrome.alarms.create("bcds-refresh", { periodInMinutes: 5 }); refresh().catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { chrome.alarms.create("bcds-refresh", { periodInMinutes: 5 }); refresh().catch(() => {}); });
chrome.alarms.onAlarm.addListener(a => { if (a.name === "bcds-refresh") refresh().catch(() => {}); });

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || !msg.type) return false;
  const done = p => { p.then(v => reply(Object.assign({ ok: true }, v))).catch(e => reply({ ok: false, error: (e && e.message) || String(e) })); return true; };
  if (msg.type === "BCDS_TEST_KEY") return done(refresh(String(msg.key || "").trim()).then(async r => { await setLocal({ [KEY_KEY]: String(msg.key || "").trim() }); return r; }));
  if (msg.type === "BCDS_REFRESH") return done(refresh());
  if (msg.type === "BCDS_SEND") {
    const nick = String(msg.nick || "").trim().replace(/^@+/, "");
    if (!nick) { reply({ ok: false, error: "Chưa nhận được nick shop TikTok đang đăng nhập — tải lại trang tin nhắn rồi thử lại." }); return false; }
    return done(call("POST", { nick: "@" + nick, items: (msg.items || []).slice(0, 100) }));
  }
  if (msg.type === "BCDS_OPEN_OPTIONS") { chrome.runtime.openOptionsPage(); reply({ ok: true }); return false; }
  return false;
});
