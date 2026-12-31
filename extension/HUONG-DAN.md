# 📥 Lấy số TikTok – Báo cáo doanh số (tiện ích công ty)

Lấy **ID TikTok + số điện thoại** khách trong tin nhắn TikTok, gửi thẳng về **Hộp chờ** của bạn MKT trên app.
Mẫu tin nhắn nhanh, thông báo và nick được gán đều **lấy từ app**: quản lý sửa trong app thì tiện ích của cả team tự đổi trong khoảng 5 phút, không cần gửi lại file.

## Cài cho bạn MKT

**Khi đã có trên Chrome Web Store (khuyên dùng, tự cập nhật):** bấm link cài anh gửi → **Thêm vào Chrome**.

**Cài thử từ file zip (trước khi lên Store):**
1. Giải nén file zip ra một thư mục cố định (đừng xoá thư mục này).
2. Mở `chrome://extensions` → bật **Chế độ dành cho nhà phát triển** → **Tải tiện ích đã giải nén** → chọn thư mục vừa giải nén.

**Nối với app (mỗi hồ sơ Chrome làm 1 lần):**
1. Mở app → **Nhập data** → **📥 Số từ tiện ích** → tab **🔌 Kết nối** → **Tạo mã kết nối** → copy.
2. Bấm biểu tượng tiện ích (chữ S đỏ) → dán mã → **Lưu & kiểm tra**.
3. Quản lý gán nick TikTok của shop cho bạn trong app (**Thống kê MKT → 🏷️ Nick TikTok**).

## Dùng hằng ngày
- Mở **tin nhắn TikTok** của shop: bảng "📥 Lấy số TikTok" hiện ở góc phải dưới (kéo thanh tiêu đề để di chuyển, bấm — để thu gọn).
- Mở chat khách: tiện ích **tự quét số trong tin nhắn của khách** (bỏ qua tin của shop). Nó đọc được cả kiểu viết lách như `@3799@7684`, `0.9.1.2...`, `o912...`, số bằng chữ hoặc emoji.
- Có thể mở lần lượt nhiều khách để gom số, rồi bấm **📤 Gửi về app** một lần. Mỗi số luôn giữ đúng @ID của khách đó.
- App báo ngay cho từng số: **đã vào Hộp chờ**, hoặc **số / khách đã có trong kho**.
- **Tin nhắn nhanh** chỉ **điền vào ô chat**. Bạn kiểm tra rồi tự bấm Enter để gửi. Tiện ích không bao giờ tự gửi tin.

## Quản lý: sửa cấu hình từ xa
App → **Thống kê MKT → 🏷️ Nick TikTok** → tab **⚙️ Tiện ích**:
- **Tin nhắn nhanh**: mỗi dòng `Nhãn | Nội dung`. Dùng `{sdt}` để chèn số vừa nhận.
- **Thông báo**: dòng chữ hiện trên tiện ích của cả team.
- **Phiên bản mới nhất + link Store**: tiện ích nào còn bản cũ sẽ hiện nhắc cập nhật.

## Đưa lên Chrome Web Store (để tự cập nhật)
1. Vào https://chrome.google.com/webstore/devconsole bằng Gmail công ty → trả phí đăng ký **5 USD** (một lần).
2. **Mục mới (New item)** → tải lên file zip này.
3. Điền thông tin: tên, mô tả, ảnh chụp màn hình (1280×800), biểu tượng 128px (có sẵn trong `icons/`).
4. **Phạm vi hiển thị (Visibility): Không công khai (Unlisted)**, nghĩa là chỉ ai có link mới cài được.
5. **Quyền riêng tư (Privacy)**: khai báo tiện ích xử lý *thông tin liên hệ cá nhân* (số điện thoại khách), chỉ gửi về máy chủ của công ty, không bán hay chia sẻ. Store yêu cầu link chính sách quyền riêng tư; em có thể làm một trang ngắn trên app để dán link vào.
6. Gửi duyệt (thường từ vài giờ đến vài ngày). Duyệt xong, copy link cài gửi team, đồng thời dán link vào app (tab ⚙️ Tiện ích).
7. **Cập nhật sau này**: tăng số `version` trong `manifest.json` → nén zip → **Gói (Package) → Tải gói mới lên** → gửi duyệt. Máy các bạn tự cập nhật, không phải cài lại.

## Quyền tiện ích dùng
- `www.tiktok.com`: đọc tin nhắn đang mở để lấy ID khách, số điện thoại và nick shop.
- `14-225-27-58.sslip.io`: máy chủ app của công ty, nơi nhận số.
- `storage`, `alarms`: lưu mã kết nối, danh sách chờ gửi, và tự tải lại cấu hình mỗi 5 phút.
