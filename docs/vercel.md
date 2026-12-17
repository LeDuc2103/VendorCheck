# Triển khai VendorCheck lên Vercel

VendorCheck hỗ trợ hai chế độ độc lập trong cùng một mã nguồn:
- **Local Windows** (mặc định khi không có biến `DATABASE_URL`): giữ nguyên PostgreSQL 18 cổng `55432`, HTTPS nội bộ cổng `5187`/`5189`, DPAPI và `start.bat`.
- **Vercel Cloud** (tự kích hoạt khi có `DATABASE_URL` hoặc `VC_APP_DATABASE_URL`): chạy **Vercel Services (Beta)** gồm `frontend` (Vite tĩnh trên CDN) và `backend` (container ASP.NET Core 10 từ `backend/Dockerfile.vercel`), kết nối **Neon Postgres** (Vercel Marketplace, vùng `sin1`).

## Quy trình vừa code vừa deploy

- Push lên nhánh phụ (ví dụ `feat/...`) hoặc tạo Pull Request → Vercel tự build một **Preview URL** riêng để anh kiểm tra trước khi gộp.
- Push hoặc merge vào `main` → Vercel tự build và cập nhật **Production URL**.
- Chạy `powershell.exe -NoProfile -File backend/cloud-init.ps1 -Migrate` từ máy local sau khi thêm migration EF Core mới.

## Biến môi trường trên Vercel

Các biến cơ sở dữ liệu (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`) do tích hợp **Neon** tự bơm. Ứng dụng sử dụng thêm các biến bảo mật (kiểu **Secret**):

| Biến | Bắt buộc | Vai trò |
| --- | --- | --- |
| `AUTH_SECRET` | Có | Khóa đối xứng (>= 32 ký tự) mã hóa khóa Data Protection và ký mã OTP trên PostgreSQL |
| `VC_APP_DATABASE_URL` | Khuyên dùng | Chuỗi kết nối pooled dùng vai trò `vendorcheck_app` (`NOBYPASSRLS`) để ép Row Level Security |
| `VC_GMAIL_SENDER` | Khi bật OTP email | Địa chỉ Gmail gửi mã xác thực |
| `VC_GMAIL_APP_PASSWORD` | Khi bật OTP email | Mật khẩu ứng dụng Google 16 ký tự |
| `VC_ADMIN_EMAIL` | Tùy chọn | Email thật nhận OTP của `admin@vendorcheck.local` (mặc định dùng `VC_GMAIL_SENDER`) |
| `VC_TWILIO_ACCOUNT_SID` / `VC_TWILIO_AUTH_TOKEN` / `VC_TWILIO_FROM` / `VC_ADMIN_PHONE` | Khi bật OTP SMS | Cấu hình gửi SMS qua Twilio |
| `VC_ALLOWED_HOSTS` | Tùy chọn | Danh sách domain được phép (phân tách bằng dấu phẩy) nếu muốn giới hạn theo tên miền riêng |

Cài biến OTP trên Vercel Dashboard (**Project → Settings → Environment Variables**, chọn **Secret**) rồi redeploy để kích hoạt đăng nhập bằng OTP.

## Tài khoản quản trị đầu tiên trên Cloud

Tài khoản `admin@vendorcheck.local` được khởi tạo một lần từ máy local qua `backend/cloud-init.ps1 -InitAdmin` (không có đường dẫn đăng ký trên web). Mật khẩu tạm được bảo vệ bằng Windows DPAPI tại `%LOCALAPPDATA%\VendorCheck\cloud-first-admin.dpapi`.

```powershell
powershell.exe -NoProfile -File backend/cloud-init.ps1 -ShowAdmin
```

Sau khi cấu hình biến OTP email trên Vercel, mở trang Vercel bằng `admin@vendorcheck.local` cùng mật khẩu tạm để đổi mật khẩu mới (15–128 ký tự) và xác minh OTP.

## Lưu ý vận hành

- Không đưa dữ liệu nhân sự thật lên môi trường thử khi chưa bật 2FA cho tài khoản Vercel, cấu hình OTP thật, sao lưu Neon và rà soát chính sách lưu giữ.
- Giới hạn thân yêu cầu (request body) của Vercel Functions là **4,5 MB**. Các tệp Excel được đọc ngay trên trình duyệt, chỉ gửi JSON dòng đã chuẩn hóa lên API.
