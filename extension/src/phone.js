/* Tìm số điện thoại Việt Nam trong tin nhắn khách — kể cả kiểu viết lách: 0.9.8-123 456, @3799@7684, o912..., 0️⃣9️⃣..., "không chín tám..." */
(function (root) {
  "use strict";
  const WORDS = { "không": "0", "khong": "0", "hông": "0", "linh": "0", "một": "1", "mot": "1", "mốt": "1", "hai": "2", "ba": "3", "bốn": "4", "bon": "4", "tư": "4", "năm": "5", "nam": "5", "lăm": "5", "sáu": "6", "sau": "6", "bảy": "7", "bẩy": "7", "bay": "7", "tám": "8", "tam": "8", "chín": "9", "chin": "9" };
  const FULLWIDTH = /[\uFF10-\uFF19]/g;

  function normalizeCandidate(d) {
    if (/^84\d{9}$/.test(d)) d = "0" + d.slice(2);
    if (/^00[35789]\d{8}$/.test(d)) d = d.slice(1);
    if (/^[35789]\d{8}$/.test(d)) d = "0" + d;
    return /^0[35789]\d{8}$/.test(d) ? d : null;
  }

  function prep(text) {
    return String(text || "")
      .replace(/([0-9])\uFE0F?\u20E3/g, "$1")              // 0️⃣ → 0
      .replace(FULLWIDTH, c => String(c.charCodeAt(0) - 0xFF10))
      .replace(/(?<=\d[\s.\-_,@*#/|()+~:]{0,2})[oO](?=[\s.\-_,@*#/|()+~:]{0,2}\d)/g, "0") // 9o8 → 908
      .replace(/(^|[^a-z0-9])[oO](?=\d{2})/g, "$10")
      .replace(/@(?=\d)|(?<=\d)@/g, "0");                 // @3799@7684 → 0379907684 (khách lách chữ 0 bằng @)
  }

  /* Gom các chữ số cách nhau bởi ký tự lách (tối đa 3 ký tự liền) thành 1 dãy */
  function digitRuns(text) {
    const out = [], re = /\d(?:[\s.\-_,@*#/|()+~:'"]{0,3}\d)+/g;
    let m;
    while ((m = re.exec(text))) out.push(m[0].replace(/\D/g, ""));
    return out;
  }

  /* Số đọc bằng chữ: "không chín tám bảy..." */
  function wordRuns(text) {
    const toks = String(text || "").toLowerCase().split(/[\s,.\-_/|]+/).filter(Boolean), out = [];
    let cur = "";
    for (const t of toks) {
      const d = WORDS[t] || (/^\d+$/.test(t) ? t : null);
      if (d) cur += d; else { if (cur.length >= 9) out.push(cur); cur = ""; }
    }
    if (cur.length >= 9) out.push(cur);
    return out;
  }

  function extract(text) {
    const found = [], seen = new Set();
    const add = d => { const n = normalizeCandidate(d); if (n && !seen.has(n)) { seen.add(n); found.push(n); } };
    const t = prep(text);
    for (const run of digitRuns(t)) {
      if (run.length >= 9 && run.length <= 12) add(run);
      else if (run.length > 12) { /* nhiều số dính liền: thử cắt 10 số một */ for (let i = 0; i + 10 <= run.length; i++) if (run[i] === "0" && /^0[35789]/.test(run.slice(i, i + 2))) { add(run.slice(i, i + 10)); i += 9; } }
    }
    for (const run of wordRuns(t)) add(run);
    return found;
  }

  /* Số nước ngoài (chỉ nhận khi khách ghi rõ +mã nước hoặc 00mã nước) — app chưa nhận số nước ngoài, chỉ để báo cho MKT biết */
  const COUNTRIES = [["886","Đài Loan"],["855","Campuchia"],["856","Lào"],["852","Hồng Kông"],["853","Ma Cao"],["420","Séc"],["421","Slovakia"],["971","UAE"],["966","Ả Rập Xê Út"],["974","Qatar"],["353","Ireland"],["358","Phần Lan"],["351","Bồ Đào Nha"],["380","Ukraine"],["375","Belarus"],["81","Nhật Bản"],["82","Hàn Quốc"],["86","Trung Quốc"],["61","Úc"],["64","New Zealand"],["65","Singapore"],["60","Malaysia"],["66","Thái Lan"],["62","Indonesia"],["63","Philippines"],["44","Anh"],["49","Đức"],["33","Pháp"],["39","Ý"],["34","Tây Ban Nha"],["31","Hà Lan"],["32","Bỉ"],["41","Thuỵ Sĩ"],["43","Áo"],["45","Đan Mạch"],["46","Thuỵ Điển"],["47","Na Uy"],["48","Ba Lan"],["36","Hungary"],["40","Romania"],["91","Ấn Độ"],["95","Myanmar"],["90","Thổ Nhĩ Kỳ"],["55","Brazil"],["52","Mexico"],["1","Mỹ / Canada"],["7","Nga / Kazakhstan"]];
  function foreign(text) {
    const out = [], re = /(?:\+|(?<![\d])00)\s?(\d(?:[\s.\-()]{0,2}\d){7,14})/g;
    let m; const t = String(text || "");
    while ((m = re.exec(t))) {
      const d = m[1].replace(/\D/g, "");
      if (d.startsWith("84") || d.length < 8 || d.length > 15) continue;
      const c = COUNTRIES.find(x => d.startsWith(x[0]));
      if (!out.some(o => o.phone === "+" + d)) out.push({ phone: "+" + d, country: c ? c[1] : "Quốc tế" });
    }
    return out;
  }

  root.BcdsPhone = { extract, normalizeCandidate, foreign };
  if (typeof module !== "undefined") module.exports = root.BcdsPhone;
})(typeof self !== "undefined" ? self : this);
