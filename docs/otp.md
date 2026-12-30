# Cài OTP cho VendorCheck local

Admin và khách đều đăng nhập bằng email, mật khẩu rồi mã 6 chữ số. Mỗi lần đăng nhập chỉ cần chọn một kênh. Có thể bật Gmail trước và thêm SMS sau.

Kênh Gmail này cũng phục vụ [nhắc hạn công nợ](van-hanh.md#nhắc-hạn-qua-email) cho người đã tự bật. Tắt Gmail sẽ dừng cả gửi mã qua email và gửi nhắc hạn. Cấu hình SMS chỉ áp dụng cho mã xác thực.

## Bật Gmail

1. Trên tài khoản Gmail dùng để gửi, bật Xác minh 2 bước và tạo [mật khẩu ứng dụng Google](https://myaccount.google.com/apppasswords) cho VendorCheck. Nếu tài khoản không có mục này, xem [điều kiện của Google](https://support.google.com/accounts/answer/185833?hl=vi). Không nhập mật khẩu đăng nhập Gmail vào tiện ích.
2. Mở `otp.bat` trong thư mục VendorCheck bằng tài khoản Windows đang chạy ứng dụng. Chọn **1**. Nhập Gmail dùng để gửi và địa chỉ email thật nhận mã quản trị. Nhấn Enter ở ô nhận nếu dùng chung hộp thư. Tên đăng nhập admin vẫn là `admin@vendorcheck.local`.
3. Nhập mật khẩu ứng dụng 16 ký tự vào cửa sổ cài đặt. Khi gõ hoặc dán, ký tự được ẩn. Gõ `LUU` rồi nhấn Enter. Không gửi mật khẩu, ảnh chụp khóa hoặc OTP qua chat.
4. Mở [trang đăng nhập](https://127.0.0.1:5187/) hoặc tải lại bằng Ctrl+F5. Nhập tài khoản, chọn **Gửi mã qua email** rồi kiểm tra thư đến và thư rác. Cửa sổ cài đặt chỉ lưu cấu hình. Lần bấm gửi trên trang mới liên hệ Gmail qua [SMTP có STARTTLS, cổng 587](https://support.google.com/mail/answer/7104828).

## Thêm SMS

1. Chuẩn bị tài khoản Twilio có quyền gửi SMS đến quốc gia đích. Với số tại Việt Nam, kiểm tra [yêu cầu đăng ký tên người gửi](https://www.twilio.com/en-us/guidelines/vn/sms) và cấu hình dịch vụ gửi phù hợp. Nên dùng Messaging Service đã gắn tên người gửi được duyệt. Phí và khả năng chuyển tin phụ thuộc tài khoản, nhà mạng và quốc gia.
2. Chạy lại `otp.bat`, chọn **2**. Nhập số di động nhận mã admin, Twilio Account SID, Messaging Service SID bắt đầu bằng MG hoặc số gửi quốc tế do Twilio cấp nếu tuyến gửi hỗ trợ, rồi nhập Auth Token. Gõ `LUU`. Lựa chọn này giữ cấu hình Gmail hiện có. Xem [Twilio Messages API](https://www.twilio.com/docs/messaging/api/message-resource).
3. Khi cấp tài khoản khách, nhập cả email và số di động. Dùng số Việt Nam 10 chữ số hoặc dạng quốc tế bắt đầu bằng dấu +. Ví dụ đầu 09 sẽ lưu dạng +849. Khách cũ chưa có số dùng email nếu đã bật, admin vào **Tài khoản → Thêm số** để bổ sung. Xác minh số với khách trước khi lưu. Khách không tự đổi nơi nhận tại màn hình đăng nhập.

## Khi không nhận được mã

- **Chưa có kênh nhận mã** — Kiểm tra tài khoản Windows đang chạy máy chủ, mở lại `otp.bat` để xem kênh đã bật và kiểm tra thông tin người nhận. Sau khi lưu hãy quay lại màn hình đăng nhập. Nếu cấu hình bị mất hoặc sai, hệ thống giữ nguyên trạng thái chưa xác thực.
- **Chưa gửi được mã** — Kiểm tra Internet, dịch vụ, quyền gửi, kết nối SMTP hoặc hạn mức SMS. Sau khi thay mật khẩu Google có thể cần tạo lại mật khẩu ứng dụng. Dịch vụ chấp nhận yêu cầu gửi chưa đảm bảo tin đã tới thiết bị.
- **Mã sai hoặc hết hạn** — Chỉ nhập mã mới nhất trong 5 phút. Sau 5 lần sai cần yêu cầu mã mới. Gửi lại sau 60 giây, tối đa 8 yêu cầu gửi mỗi giờ cho mỗi tài khoản, tính chung đăng nhập và duyệt xóa. Bộ đếm giới hạn đăng nhập hoạt động độc lập với thời gian gửi lại mã.
- **Đã đạt giới hạn đăng nhập** — Chờ số giây hiển thị rồi thử lại. Tối đa 12 yêu cầu mỗi email và 240 yêu cầu mỗi địa chỉ IP trong một phút trên từng tiến trình. Đăng nhập thành công bằng OTP chỉ đặt lại bộ đếm email. Các bước đổi mật khẩu, lấy lựa chọn, gửi mã và xác nhận đều tính lượt.
- **Mất thiết bị** — Admin xác minh danh tính khách trước khi đổi số. Thao tác đổi số được ghi nhật ký, ngắt phiên và vô hiệu hóa mã cũ. Nếu admin mất kênh nhận, chủ máy có thể chạy lại `otp.bat`. Dùng lựa chọn 4 hoặc 5 để tắt một kênh và giữ ít nhất một kênh.

## Dữ liệu và phạm vi bảo vệ

- PostgreSQL lưu địa chỉ đăng nhập và số khách. API che một phần nơi nhận sau khi mật khẩu đúng. Khi gửi, nhà cung cấp nhận địa chỉ email hoặc số điện thoại và nội dung mã. Mã duyệt xóa có thêm 8 ký tự đầu của định danh doanh nghiệp. Bảng công, tệp Excel và mật khẩu VendorCheck không đi kèm.
- Cấu hình dịch vụ và nơi nhận admin mặc định lưu riêng trong `%LOCALAPPDATA%\VendorCheck\otp.config.protected`. Biến `VC_OTP_CONFIG_FILE` trong `.env` chỉ định tên tệp trong thư mục này. ASP.NET Core Data Protection mã hóa dữ liệu, khóa trên máy Windows này được bảo vệ bằng DPAPI. Giữ riêng quyền truy cập Windows vì chủ hồ sơ này có thể thay đổi cấu hình. Khi chuyển máy cần cài đặt lại kênh gửi.
- Mã chờ xác thực được giữ dưới dạng HMAC trong bộ nhớ một tiến trình API. Khởi động lại API làm mất mã chờ và bộ đếm gửi. Nếu triển khai nhiều máy, cần kho lưu trạng thái và giới hạn dùng chung.
- Duyệt xóa yêu cầu tên doanh nghiệp, thời hạn lưu đủ 90 ngày, mã riêng cho đúng doanh nghiệp và xác nhận cuối. Mã đăng nhập không có hiệu lực cho thao tác này.
- Email phụ thuộc bảo mật hộp thư. SMS có rủi ro chiếm SIM. Trước khi phục vụ dữ liệu lao động thật, ưu tiên phương thức chống lừa đảo như passkey cho admin và thao tác nhạy cảm. Xem [khuyến nghị xác thực của OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html).
