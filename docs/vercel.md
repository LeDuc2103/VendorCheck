# Triển khai VendorCheck lên Vercel

VendorCheck hỗ trợ hai chế độ độc lập trong cùng một mã nguồn:
- **Local Windows** (mặc định khi không có biến `DATABASE_URL`): giữ nguyên PostgreSQL 18 cổng `55432`, HTTPS nội bộ cổng `5187`/`5189`, DPAPI và `start.bat`.
- **Vercel Cloud** (tự kích hoạt khi có `DATABASE_URL` hoặc `VC_APP_DATABASE_URL`): chạy **Vercel Services (Beta)** gồm `frontend` (Vite tĩnh trên CDN) và `backend` (container ASP.NET Core 10 từ `backend/Dockerfile.vercel`), kết nối **Neon Postgres** (Vercel Marketplace, vùng `sin1`).

## Quy trình vừa code vừa deploy

- Push lên nhánh phụ (ví dụ `feat/...`) hoặc tạo Pull Request → Vercel tự build một **Preview URL** riêng để anh kiểm tra trước khi gộp.
- Push hoặc merge vào `main` → Vercel tự build và cập nhật **Production URL**.
- Chạy `powershell.exe -NoProfile -File backend/cloud-init.ps1 -Migrate` từ máy local sau khi thêm migration EF Core mới. Áp dụng `20261217095128_PaymentReversals` trước khi phát hành API đảo thanh toán để tạo bảng `VendorPaymentReversals` và bổ sung `Kind`, `ReversesSequence` cho `VendorPayments`.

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

## Khôi phục Neon, xoay khóa `AUTH_SECRET` và khôi phục Admin

- **Kiểm thử sao lưu và phục hồi cô lập trên Neon** bằng lệnh dưới đây. Công cụ giữ bản sao trong bộ nhớ, lọc phần `public` và `cloud_admin` do Neon quản lý, đối chiếu bản phục hồi với nguồn rồi xóa database tạm. Sau migration `PaymentReversals`, kết quả dự kiến là 14 bảng (kể cả `__EFMigrationsHistory`), 13 bảng `FORCE RLS`, 18 chính sách, 7 trigger và 10 migration. Công cụ cũng đối chiếu số yêu cầu đảo và kiểm tra quyền hạn chế của `vendorcheck_app` khi có `VC_APP_DATABASE_URL`.
  ```powershell
  powershell.exe -NoProfile -File backend/cloud-init.ps1 -VerifyRestore
  ```
- **Xoay khóa hoặc dựng lại dự án Vercel với `AUTH_SECRET` mới**: bảng `DataProtectionKeys` trên Neon chỉ mã hóa khóa cookie phiên đăng nhập. Khi dựng lại môi trường với `AUTH_SECRET` mới, `CloudKeyRepository` tự bỏ qua khóa cũ không giải mã được, ghi cảnh báo và tạo vòng khóa mới thay vì làm lỗi đăng nhập; các phiên trình duyệt cũ sẽ được yêu cầu đăng nhập lại. Dữ liệu nghiệp vụ không bị ảnh hưởng.
- **Khôi phục tài khoản Admin khi quên mật khẩu sau lần đổi đầu tiên hoặc bị khóa** (chỉ chạy cục bộ bằng quyền chủ migration, không mở API web, yêu cầu gõ xác nhận `RESET-ADMIN`):
  ```powershell
  powershell.exe -NoProfile -File backend/cloud-init.ps1 -ResetAdmin
  powershell.exe -NoProfile -File backend/cloud-init.ps1 -ShowAdmin
  ```
  Thao tác lập tức thu hồi mọi phiên Admin đang mở, đặt mật khẩu tạm mới (lưu mã hóa Windows DPAPI), ghi sự kiện `"Khôi phục mật khẩu quản trị"` trong `AdminEvents` và bắt buộc đổi mật khẩu kèm xác minh OTP ở lần đăng nhập kế tiếp.
- **Dự phòng kênh nhận mã OTP**: Production nên cấu hình thêm kênh SMS Twilio (`VC_TWILIO_*`, `VC_ADMIN_PHONE`) song song Gmail để nếu hộp thư chính gặp sự cố vẫn đăng nhập khôi phục được.

## Lưu ý vận hành

- Không đưa dữ liệu nhân sự thật lên môi trường thử khi chưa bật 2FA cho tài khoản Vercel, cấu hình kênh OTP dự phòng, diễn tập `-VerifyRestore` định kỳ và rà soát chính sách lưu giữ.
- Giới hạn thân yêu cầu (request body) của Vercel Functions là **4,5 MB**. Các tệp Excel được đọc ngay trên trình duyệt, chỉ gửi JSON dòng đã rút gọn lên API; khi dữ liệu lưu ≥ 256 KB, trình duyệt tự nén `Content-Encoding: gzip` (và kiểm tra dung lượng sau nén dưới 4,4 MB trước khi gửi). Backend chỉ giải nén sau khi xác thực/phân quyền và giới hạn tối đa **10 MB** sau giải nén (chống nén phình bằng mã `413`).
