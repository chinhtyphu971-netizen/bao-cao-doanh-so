// 📥 31/12: tiện ích "Lấy số TikTok" — đọc số điện thoại khách viết lách trong tin nhắn
module.exports = async function (t) {
  const P = require('../extension/src/phone.js');
  t.eq(P.extract('@3799@7684 ạ'), ['0379907684'], 'đọc số lách chữ 0 bằng @');
  t.eq(P.extract('0.8.8.9.90.8.1.6.2'), ['0889908162'], 'đọc số chấm từng chữ');
  t.eq(P.extract('sđt e 0912 345 678, +84 987 654 321'), ['0912345678', '0987654321'], 'nhiều số + đầu 84');
  t.eq(P.extract('không chín tám bảy sáu năm bốn ba hai một'), ['0987654321'], 'số đọc bằng chữ');
  t.eq(P.extract('0️⃣9️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣8️⃣ / o912345679'), ['0912345678', '0912345679'], 'số emoji + chữ o');
  t.eq(P.extract('đơn 2 áo giá 150k, mã 123456'), [], 'không nhận nhầm giá / mã');
};
