# HTTPS trên máy phát triển

Mở `start.bat`. Giao diện ở https://127.0.0.1:5187/ và API ở https://127.0.0.1:5189/api/health. Luôn dùng cùng địa chỉ IP khi mở ứng dụng. Nếu đang chạy bản HTTP cũ, dừng cửa sổ chạy VendorCheck trước. Nhấn đúp lại `start.bat` sẽ mở lại trang có sẵn khi kiểm tra được chứng chỉ và nhận diện đúng ứng dụng.

## Chuẩn bị máy Windows mới

Cần Node.js 24 và .NET SDK 10. Trong PowerShell của người dùng sẽ chạy ứng dụng, kiểm tra chứng chỉ HTTPS.

```powershell
dotnet dev-certs https --check --trust
```

Nếu thiếu chứng chỉ hoặc chưa được tin cậy, chạy `dotnet dev-certs https --trust` rồi xác nhận chứng chỉ phát triển ASP.NET Core trong hộp thoại Windows. Khi SDK chỉ cài ở thư mục cá nhân, thay `dotnet` bằng `& "$env:USERPROFILE\tools\dotnet\dotnet.exe"`. Chứng chỉ cần có địa chỉ 127.0.0.1 trong danh sách tên thay thế. Không bỏ qua cảnh báo trình duyệt. Nếu dùng chứng chỉ cũ không có địa chỉ này, kiểm tra phiên bản SDK trước khi thay chứng chỉ vì dự án .NET khác có thể dùng chung.

`backend/https.ps1` lấy chứng chỉ phát triển từ kho chứng chỉ của người dùng Windows. Khóa riêng được chuyển trong bộ nhớ tới Vite bằng PFX mã hóa với mật khẩu ngẫu nhiên cho từng lần chạy. Không xuất khóa ra thư mục dự án. Proxy xác thực chứng chỉ HTTPS của API và giữ nguyên Host để API kiểm tra nguồn gửi yêu cầu.

`dev.mjs` chỉ phục vụ các đường dẫn cần cho giao diện, mô-đun Vite và API. Chỉ chạy bản này trên máy phát triển. Không công khai Vite hay dùng chứng chỉ phát triển cho máy chủ của khách hàng.

## Kiểm tra

```powershell
Invoke-RestMethod https://127.0.0.1:5187/api/health
Invoke-RestMethod https://127.0.0.1:5189/api/health/database
```

Cả hai trả `status` là `ok` khi hệ thống sẵn sàng. Có thể dùng `node --use-system-ca` cho ứng dụng Node cục bộ cần xác thực chứng chỉ đã được Windows tin cậy.
