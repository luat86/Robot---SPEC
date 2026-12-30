# Hướng dẫn triển khai Bản Bán Đứt (Standalone)

Dự án hỗ trợ **2 hình thức triển khai song song** từ cùng 1 mã nguồn duy nhất:

| Tiêu chí | Bản SaaS (`saas` - mặc định) | Bản Bán Đứt (`standalone`) |
| :--- | :--- | :--- |
| Phù hợp | Cho thuê theo tháng/lượt qua link chung | Bán trọn gói cho công ty xây dựng |
| Đăng nhập | Google / Email (Firebase Auth) | Không cần đăng nhập |
| Quản trị / Giới hạn lượt | Trang Admin duyệt, khóa & giới hạn lượt/ngày | Không giới hạn nội bộ (chỉ chịu quota API của công ty) |
| Lưu trữ hồ sơ | Đồng bộ đám mây (Firestore) | Lưu cục bộ trên trình duyệt (`localStorage`) + Xuất/Nhập file `.json` |
| API Key Gemini | Dùng key trung tâm trên server của bạn | Doanh nghiệp tự đặt `GEMINI_API_KEY` riêng trên server của họ |
| Thương hiệu riêng | Mặc định `AI - SPEC` | Tuỳ biến `VITE_APP_TITLE` & `VITE_COMPANY_NAME` |

---

## Cách 1: Triển khai trên Vercel (Khuyến nghị cho doanh nghiệp nhỏ/vừa)
1. Tách / bàn giao mã nguồn sang tài khoản GitHub & Vercel riêng của khách hàng (không kèm file `.env`).
2. Vào **Vercel → Project Settings → Environment Variables**, thêm các biến theo file `.env.standalone.example`:
   - `APP_MODE=standalone`
   - `VITE_APP_MODE=standalone`
   - `GEMINI_API_KEY=<Khóa Gemini API riêng của khách hàng>`
   - `VITE_APP_TITLE=AI - SPEC` (hoặc tên phần mềm của công ty)
   - `VITE_COMPANY_NAME=<Tên công ty xây dựng>`
3. Bấm **Deploy**. Vercel tự nhận `vercel.json` và chạy 2 serverless routes `/api/generate` và `/api/standards`.
4. **Không cần** cấu hình Firebase Console hay Firestore Rules cho bản này.

## Cách 2: Triển khai trên VPS / Cloud Run / Docker (Node.js)
1. Tạo file `.env` ở thư mục gốc từ `.env.standalone.example` và điền `GEMINI_API_KEY` riêng.
2. Cài đặt và build:
   ```bash
   npm install
   npm run build
   ```
3. Khởi chạy server (mặc định cổng `3000`):
   ```bash
   npm start
   ```
4. Cấu hình reverse proxy HTTPS (Nginx / Cloudflare / Cloud Run) để **PWA cài lên Android/iOS** hoạt động đầy đủ.

## Sao lưu & chuyển đổi dữ liệu trên bản Standalone
- Trong thanh bên trái có sẵn 2 nút:
  - **Sao lưu dữ liệu (.json)**: tải toàn bộ hồ sơ checklist, dự án và danh mục TCVN/QCVN về máy.
  - **Nhập file sao lưu**: khôi phục hoặc chia sẻ hồ sơ từ kỹ sư này sang máy kỹ sư khác trong công ty.

## Lưu ý bảo mật quan trọng
- **Không** bao giờ thêm tiền tố `VITE_` vào `GEMINI_API_KEY`. Khóa phải nằm hoàn toàn ở server.
- Ở chế độ `standalone`, máy chủ có sẵn bộ giới hạn tốc độ cơ bản (60 yêu cầu/phút mỗi IP) để tránh vòng lặp lỗi gây tốn quota API.
- Khi triển khai bản `saas` (link chung), giữ mặc định `APP_MODE=saas` và `VITE_APP_MODE=saas` để luôn bắt buộc xác thực Firebase ID Token ở backend.

---

## Cấu hình Web dạng Robot tương tác trên Vercel (`/api/bot`)

Dự án đã tích hợp sẵn **Robot Lệnh (Slash Commands)** hoạt động song song trên giao diện web (**nút Robot** trên thanh công cụ hoặc phím tắt `Ctrl+K` / `Cmd+K`) và trên **Vercel Serverless Function (`/api/bot`)**.

### Cấu trúc thư mục liên quan
- `vercel.json` — Cấu hình `maxDuration: 60s` cho `api/*.ts`, header bảo mật/cache, và rewrite giữ nguyên `/api/*`, `/robots.txt`, `/sw.js`, `/manifest.webmanifest`.
- `public/robots.txt` — Cho phép thu thập dữ liệu công khai và chặn crawler truy cập `/api/`.
- `api/bot.ts` — Serverless endpoint (`GET /api/bot` xem danh sách lệnh, `POST /api/bot` thực thi lệnh).
- `src/components/RobotConsole.tsx` — Giao diện cửa sổ lệnh tương tác kèm gợi ý lệnh tự động khi gõ `/`.

### Danh sách lệnh hỗ trợ
- **Lệnh tại giao diện (chạy ngay):** `/new [tiêu đề]`, `/project <tên> | <hạng mục>`, `/list`, `/open <STT|từ khóa>`, `/stamp checked|approved|none`, `/csv`, `/print`, `/clear`.
- **Lệnh máy chủ (`/api/bot`):** `/help`, `/ping`, `/status`, `/calc <biểu thức>`, `/checklist <hạng mục>`, `/tcvn <mã/từ khóa>`, `/audit [nội dung]`.

### Biến môi trường trên Vercel (tùy chọn Webhook)
Đặt trong **Vercel → Project Settings → Environment Variables** (không thêm tiền tố `VITE_` cho khóa bí mật):
- `GEMINI_API_KEY`: Khóa Gemini API để chạy lệnh `/checklist`, `/tcvn`, `/audit`.
- `APP_MODE` & `VITE_APP_MODE`: `saas` hoặc `standalone`.
- `BOT_WEBHOOK_SECRET` *(tùy chọn)*: Chuỗi bí mật dài để cho phép hệ thống tự động gọi `POST /api/bot` qua header `X-Bot-Secret`. Để trống nếu chỉ cho phép người dùng đã đăng nhập gọi từ giao diện web.

