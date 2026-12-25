# Hướng dẫn Deploy BuSub lên Production (Vercel + Render)

> Kiến trúc miễn phí / chi phí tối thiểu với HTTPS tự động (đảm bảo **WebCodecs Hybrid GPU Export** và **ffmpeg.wasm** hoạt động tối đa).

---

## Bước 1 — Tạo Database miễn phí (5 phút)

### 1.1 MongoDB Atlas (Free Tier M0 — 512 MB)
1. Vào https://www.mongodb.com/cloud/atlas → tạo Project mới → tạo Cluster **M0 Free** (chọn vùng **Singapore `ap-southeast-1`** gần Việt Nam nhất).
2. Mục **Database Access**: tạo user + password (ghi nhớ mật khẩu, tránh ký tự đặc biệt cần URL-encode).
3. Mục **Network Access**: bấm **Add IP Address** → chọn **Allow Access from Anywhere (`0.0.0.0/0`)** (vì IP outbound của Render thay đổi động).
4. Bấm **Connect → Drivers** để copy chuỗi kết nối `MONGODB_URI`, dạng:
   ```text
   mongodb+srv://<user>:<password>@cluster0.xxxxx.mongodb.net/zh_sub_studio?retryWrites=true&w=majority
   ```

### 1.2 Upstash Redis (Free Tier Serverless — cho BullMQ)
1. Vào https://console.upstash.com → bấm **Create Database** (chọn vùng **Singapore `ap-southeast-1`**).
2. Copy **Redis URL** (bắt đầu bằng `rediss://default:...@...upstash.io:6379`) → đây là biến `REDIS_URL`.
   *(Backend BuSub đã cấu hình sẵn `tls: {}`, `maxRetriesPerRequest: null`, `enableReadyCheck: false` tương thích trực tiếp với Upstash.)*

---

## Bước 2 — Deploy Backend (`apps/api`) lên Render

1. Đăng nhập https://dashboard.render.com bằng GitHub.
2. Chọn **New + → Blueprint** → chọn repo `hungnv0903/zh-sub-studio`.
3. Render sẽ tự đọc file `render.yaml` ở thư mục gốc (`rootDir: apps/api`, vùng Singapore, health check `/health`, tự sinh `AUTH_SECRET` bảo mật).
4. Điền các biến môi trường bí mật khi Render hỏi:
   - `MONGODB_URI`: chuỗi MongoDB Atlas ở Bước 1.1
   - `REDIS_URL`: chuỗi `rediss://...` Upstash ở Bước 1.2
   - `GEMINI_API_KEY`: Gemini API key mặc định của bạn
   - `GROQ_API_KEY`: Groq Whisper API key mặc định của bạn
   - `CORS_ORIGIN`: tạm điền `http://localhost:3000` (sau Bước 3 sẽ cập nhật thành URL Vercel thật, ví dụ `https://busub.vercel.app,https://*.vercel.app`)
   - `OPENROUTER_API_KEY`: để trống nếu không dùng fallback OpenRouter
5. Bấm **Apply** và chờ ~2 phút. Khi xong, mở `https://<ten-app>.onrender.com/health` thấy `{"status":"ok",...}` là thành công!

> **Lưu ý gói Free của Render:** API sẽ tự ngủ sau 15 phút không có truy cập (request đầu tiên đánh thức mất ~30–40 giây). Khi dùng thường xuyên hoặc mở cho nhiều người dùng, nâng cấp lên gói **Starter (\$7/tháng)** để luôn bật 24/7.

---

## Bước 3 — Deploy Frontend (`apps/web`) lên Vercel

1. Đăng nhập https://vercel.com bằng GitHub → bấm **Add New... → Project** → chọn repo `hungnv0903/zh-sub-studio`.
2. **Quan trọng:** Mục **Root Directory**, bấm **Edit** và chọn **`apps/web`**.
3. Mục **Environment Variables**, thêm 1 biến duy nhất:
   - `NEXT_PUBLIC_API_URL` = `https://<ten-app>.onrender.com` *(không có dấu `/` ở cuối)*
4. Bấm **Deploy** và chờ ~1–2 phút → Vercel cấp ngay domain HTTPS dạng `https://busub-xxxx.vercel.app`.

---

## Bước 4 — Khóa CORS & Kiểm tra Production

1. Quay lại Render → dịch vụ `busub-api` → **Environment** → cập nhật `CORS_ORIGIN` thành:
   ```text
   https://<domain-vercel-cua-ban>.vercel.app,http://localhost:3000
   ```
   *(Nếu gắn tên miền riêng như `https://busub.vn`, thêm luôn vào danh sách cách nhau bằng dấu phẩy.)*
2. Bấm **Save Changes** (Render tự khởi động lại trong ~30 giây).
3. Mở trang web Vercel → đăng ký/đăng nhập → thử kéo thả 1 video ngắn → kiểm tra ASR, Dịch AI, Lồng tiếng AI, Xuất **Hybrid (GPU + Audio)** và **SEO YouTube**.
