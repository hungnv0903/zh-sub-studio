# Kế hoạch mở rộng tính năng — BuSub

> Bổ sung vào kế hoạch gốc (`docs/ke_hoach_webapp_dich_sub_trung.pdf`). Các hạng mục dưới đây sẽ được triển khai ở các đợt tiếp theo sau khi hoàn thiện đầy đủ trải nghiệm cốt lõi trong Studio.

---

## 1. Đăng trực tiếp lên YouTube & Facebook Fanpage Reels (Giai đoạn S1–S2)

**Mục tiêu:** Khép kín luồng làm việc cho Content Creator ngay trong modal **Xuất**: từ video MP4 đã đóng cứng phụ đề + lồng tiếng AI và nội dung SEO (Tiêu đề, Mô tả, Hashtags, Tags) → đăng thẳng lên kênh mà không cần thao tác tải/đăng thủ công nhiều bước.

### Giai đoạn S1 — Đăng trực tiếp lên YouTube (Video dài & Shorts)
- **Xác thực:** Google OAuth 2.0 (Google Identity Services trên trình duyệt) với scope `youtube.upload` và `youtube.readonly` (hiển thị tên kênh đang kết nối).
- **Cơ chế Upload:** Resumable Upload trực tiếp từ trình duyệt lên `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status` bằng file MP4 cục bộ (`Blob`) kèm thanh tiến độ `0–100%` (không đi qua server BuSub, giữ nguyên nguyên tắc không đẩy MP4 lên backend).
- **Dữ liệu điền sẵn:** Tự động lấy **Tiêu đề, Mô tả + Hashtags, Tags** từ tab *Tiêu đề & Mô tả YouTube*; tự gắn `#shorts` khi video dọc `9:16`.
- **Tùy chọn đăng:** Chọn quyền riêng tư (`Riêng tư / Private`, `Không công khai / Unlisted`, `Công khai / Public`) và trả về link mở thẳng video trên YouTube / YouTube Studio sau khi hoàn tất.
- **Chuẩn bị hạ tầng:** Tạo `Google OAuth Client ID` (Web Application, bật **YouTube Data API v3**, thêm origin `http://localhost:3000` / domain production). Lưu ý quota mặc định `10.000 units/ngày` (~6 video/ngày) và chế độ `Private` bắt buộc nếu app chưa qua *YouTube API Compliance Audit*.

### Giai đoạn S2 — Đăng trực tiếp lên Facebook Fanpage Reels
- **Phạm vi:** Đăng trực tiếp lên **Facebook Fanpage** (Meta Graph API chỉ hỗ trợ Reels cho Fanpage, không hỗ trợ trang cá nhân).
- **Xác thực:** Facebook Login OAuth với các quyền `pages_show_list`, `pages_read_engagement`, `pages_manage_posts` → gọi `GET /me/accounts` để hiển thị dropdown chọn Fanpage cần đăng.
- **Quy trình Graph API Reels 3 bước (`/{page-id}/video_reels`):**
  1. `upload_phase=start` → nhận `video_id` và `upload_url` (`rupload.facebook.com`).
  2. Tải binary MP4 lên `upload_url` kèm tiến độ (bổ sung endpoint streaming pass-through trên NestJS nếu trình duyệt bị chặn CORS `rupload.facebook.com`, tuyệt đối không lưu MP4 xuống ổ cứng hoặc MongoDB).
  3. `upload_phase=finish` với `video_state=PUBLISHED` (hoặc `DRAFT`) kèm Mô tả + Hashtags từ tab SEO, trả về link Reels vừa đăng.
- **Chuẩn bị hạ tầng:** Tạo `Meta App ID` tại Meta for Developers (chạy ngay cho Admin/Tester & các Fanpage quản lý; cần qua Meta App Review nếu mở rộng công khai cho người dùng ngoài).

### Thiết kế UI tích hợp
- Mở rộng modal **Xuất** thành 3 tab gọn:
  1. `Xuất MP4`
  2. `Tiêu đề & Mô tả YouTube`
  3. `Đăng lên kênh` (YouTube & Facebook Fanpage Reels)

---

## 2. Lồng tiếng AI nâng cao (Slice D4 — Dự kiến sau)
- Tùy chọn động cơ giọng cao cấp trả phí/BYOK (ví dụ **Gemini 3.8 TTS** `gemini-3.8-flash-tts` / `gemini-3.8-flash-lite-tts` qua `v1beta` hoặc giọng truyền cảm đa nhân vật) song song với bộ giọng miễn phí hiện tại (`Chị Google` & `Edge-TTS`).
- Gán nhiều giọng khác nhau theo từng nhân vật trong cùng một kịch bản.

---

## 3. Nhạc nền tùy chọn (BGM — Dự kiến sau)
- Hỗ trợ ghép thêm 1 track nhạc nền `.mp3` tự chọn kèm thanh điều chỉnh âm lượng riêng khi người dùng muốn xuất sẵn nhạc nền (hiện ưu tiên để người dùng chọn trực tiếp trên kho nhạc bản quyền của YouTube Shorts / Facebook Reels để tránh gậy bản quyền).
