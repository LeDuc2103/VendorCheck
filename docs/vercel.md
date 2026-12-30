# Triển khai VendorCheck lên Vercel

VendorCheck hỗ trợ hai chế độ độc lập trong cùng một mã nguồn:
- **Local Windows** (mặc định khi không có biến `DATABASE_URL`): giữ nguyên PostgreSQL 18 cổng `55432`, HTTPS nội bộ cổng `5187`/`5189`, DPAPI và `start.bat`.
- **Vercel Cloud** (tự kích hoạt khi có `DATABASE_URL` hoặc `VC_APP_DATABASE_URL`): chạy **Vercel Services (Beta)** gồm `frontend` (Vite tĩnh trên CDN) và `backend` (container ASP.NET Core 10 từ `backend/Dockerfile.vercel`), kết nối **Neon Postgres** (Vercel Marketplace, vùng `sin1`).

## Quy trình vừa code vừa deploy

- Push lên nhánh phụ (ví dụ `feat/...`) hoặc tạo Pull Request → Vercel tự build một **Preview URL** riêng để anh kiểm tra trước khi gộp.
- Push hoặc merge vào `main` → Vercel tự build và cập nhật **Production URL**.
- Sau khi kiểm tra phục hồi, chạy `powershell.exe -NoProfile -File backend/cloud-init.ps1 -Migrate` từ máy local trước khi phát hành API dùng lược đồ mới. Bản quản lý gói cần `20261222083725_SubscriptionBilling` trên Neon trước khi push main. Migration tạo 8 kỳ giá trống và hai bảng đơn hàng, biên nhận.

## Trang giới thiệu và đăng ký

- Sao lưu và thử phục hồi trước khi áp dụng `20261224033337_TrialRequests`. Migration thêm bảng yêu cầu cùng bốn chính sách phân quyền. Giá bán và dữ liệu thuê bao được giữ nguyên.
- Truy cập `/` ở cửa sổ chưa đăng nhập, mở video mẫu và kiểm tra `/#dang-nhap`. Kiểm tra `GET /api/v1/admin/trial-requests` trả 401 khi chưa đăng nhập. Dùng dữ liệu giả trên môi trường thử nghiệm để kiểm tra duyệt và xóa.
- Lịch nhắc công nợ hiện có cũng dọn yêu cầu hết hiệu lực sau 90 ngày. Xem [quy trình của Admin](van-hanh.md#khách-tiềm-năng).
- Nếu đổi tên miền chính, cập nhật đường dẫn chuẩn và ảnh chia sẻ trong `index.html`, `public/marketing/sitemap.xml` và liên kết trong [bộ bài giới thiệu](marketing/README.md).

## Biến môi trường trên Vercel

Các biến cơ sở dữ liệu (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`) do tích hợp **Neon** tự bơm. Ứng dụng sử dụng thêm các biến bảo mật (kiểu **Secret**):

| Biến | Bắt buộc | Vai trò |
| --- | --- | --- |
| `AUTH_SECRET` | Có | Khóa đối xứng (>= 32 ký tự) mã hóa khóa Data Protection và ký mã OTP trên PostgreSQL |
| `VC_APP_DATABASE_URL` | Khuyên dùng | Chuỗi kết nối pooled dùng vai trò `vendorcheck_app` (`NOBYPASSRLS`) để ép Row Level Security |
| `VC_GMAIL_SENDER` | Khi bật OTP email hoặc nhắc hạn | Địa chỉ Gmail gửi thư |
| `VC_GMAIL_APP_PASSWORD` | Khi bật OTP email hoặc nhắc hạn | Mật khẩu ứng dụng Google 16 ký tự |
| `VC_ADMIN_EMAIL` | Tùy chọn | Email thật nhận OTP của `admin@vendorcheck.local` (mặc định dùng `VC_GMAIL_SENDER`) |
| `CRON_SECRET` | Khi bật nhắc hạn | Khóa ngẫu nhiên riêng cho Production, tối thiểu 32 ký tự, dùng xác thực yêu cầu chạy lịch |
| `VC_TWILIO_ACCOUNT_SID` / `VC_TWILIO_AUTH_TOKEN` / `VC_TWILIO_FROM` / `VC_ADMIN_PHONE` | Khi bật OTP SMS | Cấu hình gửi SMS qua Twilio |
| `VC_ALLOWED_HOSTS` | Tùy chọn | Danh sách domain được phép (phân tách bằng dấu phẩy) nếu muốn giới hạn theo tên miền riêng |

Cài biến OTP trên Vercel Dashboard (**Project → Settings → Environment Variables**, chọn **Secret**) rồi redeploy để kích hoạt đăng nhập bằng OTP.

## Lịch nhắc hạn công nợ

- Cấu hình Gmail như trên. Tạo `CRON_SECRET` bằng bộ sinh số ngẫu nhiên an toàn, ví dụ 32 byte mã hóa hex, lưu dưới dạng biến nhạy cảm chỉ ở Production. Không dùng lại khóa OTP hoặc `AUTH_SECRET`. Không đặt khóa vào URL, frontend hoặc Git. Triển khai lại sau khi cấu hình.
- `vercel.json` đặt [Vercel Cron](https://vercel.com/docs/cron-jobs/manage-cron-jobs) gọi `GET /api/cron/payable-reminders` với lịch `0 1 * * *` (01 giờ UTC, 08 giờ Việt Nam). [Gói Hobby](https://vercel.com/docs/cron-jobs/usage-and-pricing) có thể chạy bất kỳ lúc nào trong giờ này. Kiểm tra mục Cron Jobs của dự án sau khi triển khai.
- Máy chủ cần header `Authorization: Bearer <CRON_SECRET>` do Vercel gửi. Thiếu khóa hoặc chỉ có cookie đăng nhập sẽ trả 401. Không dùng yêu cầu có khóa để kiểm thử Production vì có thể gửi email thật. Mã 503 báo chưa có kênh Gmail, mã 502 báo có lần gửi thất bại. Phản hồi khi chạy chỉ có số lượt gửi thành công và thất bại.
- Kiểm tra `/api/health/database` để xác nhận ứng dụng đọc được các cột mới. Sau `20261225093958_GoogleTrialSource`, bản phục hồi cần có 18 bảng gồm lịch sử EF, 17 bảng FORCE RLS, 31 chính sách, 7 trigger và 15 migration. Xem [hướng dẫn sử dụng](van-hanh.md#nhắc-hạn-qua-email) để kiểm tra trạng thái gửi theo tài khoản.

## Tài khoản quản trị đầu tiên trên Cloud

Tài khoản `admin@vendorcheck.local` được khởi tạo một lần từ máy local qua `backend/cloud-init.ps1 -InitAdmin` (không có đường dẫn đăng ký trên web). Mật khẩu tạm được bảo vệ bằng Windows DPAPI tại `%LOCALAPPDATA%\VendorCheck\cloud-first-admin.dpapi`.

```powershell
powershell.exe -NoProfile -File backend/cloud-init.ps1 -ShowAdmin
```

Sau khi cấu hình biến OTP email trên Vercel, mở trang Vercel bằng `admin@vendorcheck.local` cùng mật khẩu tạm để đổi mật khẩu mới (15–128 ký tự) và xác minh OTP.

## Thanh toán gói qua SePay

Mặc định tắt. Dùng tài khoản nhận tiền VND thông thường đã kết nối SePay. Chỉ cấu hình trên máy chủ đúng môi trường. Tách biệt dữ liệu, tài khoản và khóa giữa thử nghiệm và production. Giữ giá trống đến khi xác minh xong.

1. Trong SePay, bật [nhận diện mã thanh toán](https://developer.sepay.vn/vi/sepay-webhooks/cau-hinh-ma-thanh-toan), đặt tiền tố `VCK`, hậu tố **Số và chữ** với độ dài tối thiểu và tối đa đều bằng 16.
2. [Tạo webhook](https://developer.sepay.vn/vi/sepay-webhooks/tao-webhook) cho tiền vào tài khoản nhận, POST JSON tới `https://vendorcheck-theta.vercel.app/api/webhooks/sepay`. Bật gửi lại khi lỗi. Chọn [xác thực HMAC-SHA256](https://developer.sepay.vn/vi/sepay-webhooks/xac-thuc). Không đặt khóa trong URL.
3. Trong Vercel → Settings → Environment Variables ở **Production**, điền các biến sau. Không dùng tiền tố VITE cho bí mật.

| Biến | Giá trị |
|---|---|
| `VC_SEPAY_BANK` | Tên gateway đúng theo payload SePay |
| `VC_SEPAY_BIN` | BIN NAPAS 6 chữ số của ngân hàng nhận |
| `VC_SEPAY_ACCOUNT` | Số tài khoản nhận, giữ số 0 đầu, 4–19 ký tự chữ hoặc số, không dùng tài khoản ảo |
| `VC_SEPAY_HOLDER` | Tên chủ tài khoản để khách so khớp |
| `VC_SEPAY_HMAC_SECRET` | Khóa giống webhook SePay, 32–512 ký tự, lưu dạng bí mật |
| `VC_SEPAY_API_TOKEN` | Tùy chọn. Token API SePay riêng để đối soát dự phòng. Để trống nếu chỉ dùng webhook. |
| `VC_SEPAY_ENABLED` | Chỉ đặt `1` khi đã kiểm tra đầy đủ các giá trị trên |

4. Triển khai lại và kiểm tra **Gói dịch vụ** → **Hướng dẫn cấu hình SePay**. Kiểm tra này chỉ xác nhận biến máy chủ. Thử sự kiện có chữ ký từ SePay và kiểm tra phản hồi HTTP 201. Sự kiện mẫu có id 0 không cộng hạn. Thử đầy đủ luồng quét mã, tên người nhận và cộng hạn trên môi trường riêng trước khi mở bán. Admin đặt giá riêng cho từng kỳ.
5. QR được tạo trong trình duyệt. Máy chủ kiểm tra chữ ký trên timestamp và thân JSON nguyên bản, giới hạn lệch 5 phút. Đơn giữ giá 30 phút, một mã giao dịch chỉ ghi nhận một lần. Tiền đến sai thời điểm hoặc sai số tiền cần [đối chiếu](van-hanh.md#mua-gói-và-đối-chiếu-sepay). Khi ngừng nhận tiền, ngừng bán từng kỳ trước, đợi các đơn chờ kết thúc và đối chiếu sao kê rồi mới thay tài khoản hoặc tắt webhook. Thiếu cấu hình sẽ trả 503.

### Đối soát qua SePay API v2

- Trước khi triển khai, sao lưu, thử phục hồi rồi áp dụng migration `20261224023648_SePayReconciliation` theo quy trình ở trên. Giữ nguyên các biên nhận webhook cũ. Mã số dương thuộc webhook. Bản ghi tạo từ API dùng UUID SePay và khóa nội bộ âm khi Admin ghi chú.
- Tạo [API Token](https://developer.sepay.vn/vi/sepay-api/v2/tao-api-token) ở chế độ thật. Token có quyền rộng, lưu dưới dạng Sensitive cho Production, tách khỏi khóa HMAC. Không lưu trên trình duyệt, không gắn vào URL. Triển khai lại, mở **Gói dịch vụ** → **Hướng dẫn cấu hình SePay**. Trạng thái đã cấu hình chỉ kiểm tra sự hiện diện và định dạng. Xóa biến và triển khai lại để tắt riêng phần tra cứu.
- Máy chủ truy vấn [danh sách giao dịch](https://developer.sepay.vn/vi/sepay-api/v2/giao-dich/danh-sach) bằng mã đơn và khoảng thời gian, kiểm tra chính xác trường mã. Hai nguồn cùng khóa doanh nghiệp, so khớp mã tham chiếu ngân hàng và kiểm tra biên nhận trước khi ghi. Xem [quy trình tra cứu](van-hanh.md#thông-báo-và-đối-soát-dự-phòng).
- Khi nhận HTTP 429, tôn trọng [Retry-After](https://developer.sepay.vn/vi/sepay-api/v2/xac-thuc). Kiểm tra cấu hình máy chủ khi gặp 401. Không phát lại thanh toán bằng cách chuyển tiền lần nữa.

## Khôi phục Neon, xoay khóa `AUTH_SECRET` và khôi phục Admin

- **Kiểm thử sao lưu và phục hồi cô lập trên Neon** bằng lệnh dưới đây. Công cụ giữ bản sao trong bộ nhớ, lọc phần `public` và `cloud_admin` do Neon quản lý, đối chiếu bản phục hồi với nguồn rồi xóa database tạm. Xem [các mốc kiểm tra sau nâng cấp](#lịch-nhắc-hạn-công-nợ). Công cụ cũng đối chiếu số yêu cầu đảo và kiểm tra quyền hạn chế của `vendorcheck_app` khi có `VC_APP_DATABASE_URL`.
  ```powershell
  powershell.exe -NoProfile -File backend/cloud-init.ps1 -VerifyRestore
  ```
- Thêm `-SaveBackup` vào lệnh kiểm thử để lưu bản SQL gốc đã mã hóa bằng Windows DPAPI sau khi phục hồi thử thành công. Cần thư mục riêng `%LOCALAPPDATA%\VendorCheck\backups` của tài khoản vận hành. Tệp `vc-neon-*.sql.dpapi` được kiểm tra giải mã và so khớp hàm băm, quản lý riêng với bản sao local. Để khôi phục, dùng đúng tài khoản Windows trên máy đã sao lưu, giải mã bằng ProtectedData.Unprotect với CurrentUser trong bộ nhớ, lọc các lệnh do Neon quản lý như trong `backend/cloud-init.ps1` và phục hồi vào database cô lập. Kiểm tra dữ liệu và quyền trước khi chuyển dịch vụ.
- **Xoay khóa hoặc dựng lại dự án Vercel với `AUTH_SECRET` mới**: bảng `DataProtectionKeys` trên Neon chỉ mã hóa khóa cookie phiên đăng nhập. Khi dựng lại môi trường với `AUTH_SECRET` mới, `CloudKeyRepository` tự bỏ qua khóa cũ không giải mã được, ghi cảnh báo và tạo vòng khóa mới thay vì làm lỗi đăng nhập; các phiên trình duyệt cũ sẽ được yêu cầu đăng nhập lại. Dữ liệu nghiệp vụ không bị ảnh hưởng.
- **Khôi phục tài khoản Admin khi quên mật khẩu sau lần đổi đầu tiên hoặc bị khóa** (chỉ chạy cục bộ bằng quyền chủ migration, không mở API web, yêu cầu gõ xác nhận `RESET-ADMIN`):
  ```powershell
  powershell.exe -NoProfile -File backend/cloud-init.ps1 -ResetAdmin
  powershell.exe -NoProfile -File backend/cloud-init.ps1 -ShowAdmin
  ```
  Thao tác lập tức thu hồi mọi phiên Admin đang mở, đặt mật khẩu tạm mới (lưu mã hóa Windows DPAPI), ghi sự kiện `"Khôi phục mật khẩu quản trị"` trong `AdminEvents` và bắt buộc đổi mật khẩu kèm xác minh OTP ở lần đăng nhập kế tiếp. Nếu lệnh dừng và để lại tệp `.pending`, hãy [kiểm tra tệp khôi phục](backup.md#khi-còn-tệp-pending) trước khi chạy lại.
- **Dự phòng kênh nhận mã OTP**: Production nên cấu hình thêm kênh SMS Twilio (`VC_TWILIO_*`, `VC_ADMIN_PHONE`) song song Gmail để nếu hộp thư chính gặp sự cố vẫn đăng nhập khôi phục được.

## Lưu ý vận hành

- Không đưa dữ liệu nhân sự thật lên môi trường thử khi chưa bật 2FA cho tài khoản Vercel, cấu hình kênh OTP dự phòng, diễn tập `-VerifyRestore` định kỳ và rà soát chính sách lưu giữ.
- Giới hạn thân yêu cầu (request body) của Vercel Functions là **4,5 MB**. Các tệp Excel được đọc ngay trên trình duyệt, chỉ gửi JSON dòng đã rút gọn lên API; khi dữ liệu lưu ≥ 256 KB, trình duyệt tự nén `Content-Encoding: gzip` (và kiểm tra dung lượng sau nén dưới 4,4 MB trước khi gửi). Backend chỉ giải nén sau khi xác thực/phân quyền và giới hạn tối đa **10 MB** sau giải nén (chống nén phình bằng mã `413`).
