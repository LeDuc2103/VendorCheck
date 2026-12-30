# Sao lưu và thử khôi phục VendorCheck trên Windows

Chỉ dùng trên máy chủ của anh, bằng tài khoản Windows đã cài cụm PostgreSQL local. Không gửi file sao lưu hay thông tin đăng nhập database cho khách.

## Lịch và nơi lưu

- Khi khởi động VendorCheck trên Windows, `dev.mjs` gọi `backend/backup.ps1 daily` sau bước mở PostgreSQL rồi kiểm tra lại mỗi giờ trong lúc ứng dụng chạy. Mỗi ngày theo giờ Việt Nam chỉ tạo một bản tự động hợp lệ. Khi máy hoặc ứng dụng tắt, lịch dừng. Lần mở tiếp theo tạo bản cho ngày hiện tại.
- Mở `%LOCALAPPDATA%\VendorCheck\backups` để xem các bản `vc-daily-*.dpapi` và `vc-now-*.dpapi`. Bản sao gồm cả bảng phân quyền theo dòng, tài khoản và lịch sử quản trị. Bản sao không chứa file Excel nguồn, mã nguồn, thông tin xác thực của cụm PostgreSQL hay khóa ứng dụng lưu riêng trên máy.
- Mặc định giữ tối đa 14 bản tự động và 5 bản thủ công. Sau mỗi lần xuất thành công, chương trình cũng dọn bản đã đủ 30 ngày theo lịch, cho cả hai loại. Nếu ứng dụng ngừng chạy hoặc sao lưu lỗi, bản cũ còn lại cho đến lần sao lưu thành công tiếp theo. Thời gian này độc lập với chính sách giữ dữ liệu của khách trong database chính.
- Sau khi xóa dữ liệu khách ở ứng dụng, các bản đã tạo trước đó có thể vẫn chứa dữ liệu ấy. Trước khi dùng bản phục hồi cho dịch vụ thật, đối chiếu và thực hiện lại các yêu cầu xóa đã duyệt phát sinh sau mốc sao lưu. Bản phục hồi giữ lại thủ công không tự hết hạn.

## Tạo bản sao và kiểm tra

Nhấn đúp `backup.bat` để mở cụm PostgreSQL, tạo bản sao thủ công và thử phục hồi vào database tạm. Khi thành công, dòng cuối báo `Backup and isolated restore succeeded`. Nếu thất bại, kiểm tra dung lượng ổ đĩa, trạng thái PostgreSQL, quyền Windows và công cụ PostgreSQL 18 trên máy. Không tự xóa bản sao cũ khi chưa có bản thay thế đã kiểm tra.

Có thể chạy riêng từng lệnh trong PowerShell tại thư mục gốc dự án khi PostgreSQL đã hoạt động.

```powershell
powershell.exe -NoProfile -NonInteractive -File backend\backup.ps1 daily
powershell.exe -NoProfile -NonInteractive -File backend\backup.ps1 now
powershell.exe -NoProfile -NonInteractive -File backend\backup.ps1 verify
```

`verify` đọc bản gần nhất, khôi phục bằng một giao dịch trên database riêng và kiểm tra có đúng một tài khoản Admin. Từ migration `20261224033337_TrialRequests`, công cụ kiểm tra 17 bảng ứng dụng, gồm cả yêu cầu tư vấn và dùng thử. Ở mốc `20261222083725_SubscriptionBilling`, công cụ kiểm tra 16 bảng ứng dụng gồm bảng giá, đơn hàng và biên nhận. Ở mốc `20261217095128_PaymentReversals`, công cụ kiểm tra 13 bảng ứng dụng có Row Level Security, gồm cả `VendorPaymentReversals` lưu yêu cầu đảo và `VendorPayments` lưu các đợt thanh toán cùng bút toán đảo. Với bản sao cũ, công cụ tự nhận diện mốc 12 bảng (CloudRuntime), 10 bảng (công nợ), 8 bảng (phê duyệt), 7 bảng (hợp đồng) hoặc 6 bảng ban đầu. Sau đó công cụ dọn đúng database tạm. Muốn chỉ định bản cũ, thêm `-Archive` và tên file trong thư mục sao lưu.

Từ mốc `TrialRequests`, cả hai quy trình phục hồi đều kiểm tra bốn chính sách của bảng mới và việc bắt buộc áp dụng phân quyền theo dòng. Khi có kết nối ứng dụng, bước thử phục hồi Neon còn xác minh vai trò ứng dụng chưa đăng nhập không đọc được yêu cầu nào.

Khi phục hồi, rà soát các yêu cầu đã được xóa sớm sau ngày sao lưu để tránh liên hệ lại. Mở **Khách tiềm năng** bằng tài khoản Admin để dọn các yêu cầu đã quá 90 ngày trước khi sử dụng danh sách.

Với bản sao từ `20261218060943_PayableReminders`, `verify` còn kiểm tra bốn cột nhắc hạn trên `Users`, quyền cập nhật của ứng dụng, phạm vi chính sách `reminder_scan` và quyền thực thi hai hàm chọn người nhận. Khi khôi phục, cả lựa chọn nhận thư và ngày đã thử gửi cũng trở về thời điểm sao lưu. Trước khi mở lại lịch, đối chiếu thời điểm sao lưu với lần gửi gần nhất để tránh gửi lặp.

## Giữ một bản phục hồi để điều tra

Chỉ thực hiện khi cần khôi phục. Chọn bản tin cậy do chính máy chủ tạo. Ví dụ dưới đây dùng bản gần nhất.

```powershell
powershell.exe -NoProfile -NonInteractive -File backend\backup.ps1 recover
```

Lệnh in tên một database riêng dạng `vc_recovery_…` sau khi kiểm tra. Database chính vẫn nguyên trạng. Anh cần đối chiếu phiên bản schema, quyền, các yêu cầu xóa, nhật ký và số liệu trước khi lên kế hoạch chuyển dữ liệu. Dọn database phục hồi khi đã xử lý xong để tránh lưu bản phụ quá lâu.

## Giới hạn

- `pg_dump` chạy với tài khoản quản trị của cụm local để bao gồm mọi doanh nghiệp. Công cụ kiểm tra đúng thư mục dữ liệu và giới hạn kết nối vào máy local. Khi sao lưu, dữ liệu đi qua bộ nhớ rồi được mã hóa bằng Windows DPAPI theo tài khoản hiện tại trước khi ghi ra đĩa. Script chỉ công bố bản sao đã giải mã và kiểm tra được bằng `pg_restore`. Giới hạn bản nén là 256 MiB. Vượt mức này, script báo lỗi và giữ các bản cũ.
- Cần đúng tài khoản và hồ sơ Windows có khóa DPAPI để giải mã. Hỏng ổ đĩa hoặc mất hồ sơ có thể làm mất cả dữ liệu và bản sao. Trước khi dùng cho khách thật, cần thêm bản sao mã hóa ngoài máy, kế hoạch giữ và phục hồi khóa, sao lưu cấu hình riêng, giám sát lỗi và diễn tập khôi phục định kỳ.

## Khôi phục tài khoản quản trị

Chỉ người vận hành được ủy quyền thực hiện trên đúng máy Windows. Dừng các lần đặt lại khác và xác nhận vẫn nhận được OTP trước khi tiếp tục. Khi đặt lại thành công, hệ thống thu hồi các phiên quản trị cũ.

- Với bản local, khởi động PostgreSQL, dùng bản build Release hiện tại và chạy `powershell.exe -NoProfile -File backend\admin.ps1 -Reset`. Gõ `RESET-ADMIN` khi được hỏi. Mở `admin.bat` để xem mật khẩu tạm trong phiên riêng tư.
- Với Neon, làm theo [hướng dẫn khôi phục trên Vercel](vercel.md#khôi-phục-neon-xoay-khóa-auth_secret-và-khôi-phục-admin). Dùng `-ShowAdmin` trên chính tài khoản Windows vừa đặt lại.
- Đăng nhập, đổi mật khẩu và hoàn tất OTP. Kiểm tra sự kiện khôi phục trong nhật ký. Không đưa tệp, mật khẩu hoặc ảnh màn hình vào Git hay chat.

### Khi còn tệp .pending

Hai lệnh lưu mật khẩu tạm bằng Windows DPAPI trong `%LOCALAPPDATA%\VendorCheck` trước khi gọi lệnh đổi mật khẩu trong database. Tên đích local do `VC_FIRST_ADMIN_FILE` chọn, mặc định là `first-admin.dpapi`. Tệp của Neon là `cloud-first-admin.dpapi`. Khi còn đuôi `.pending`, lệnh xem và đặt lại sẽ dừng để tránh dùng nhầm mật khẩu.

1. Nếu cửa sổ đặt lại còn chạy, chờ lệnh kết thúc. Đừng chạy lần thứ hai.
2. Nếu thấy `Admin password changed` kèm lỗi lưu tệp, DB đã đổi mật khẩu. Đóng chương trình đang giữ tệp đích. Trong đúng thư mục, giữ riêng tệp đích cũ bằng cách đổi tên nếu có, rồi bỏ phần đuôi `.pending` của tệp mới. Dùng lệnh xem mật khẩu đúng môi trường và đăng nhập như trên.
3. Nếu thấy `Admin reset NOT confirmed`, mất kết nối hoặc lệnh bị ngắt, giữ cả hai tệp. Đối chiếu sự kiện `Khôi phục mật khẩu quản trị` đúng thời điểm và đúng database với người vận hành. Chỉ làm bước 2 khi xác nhận giao dịch đã hoàn tất. Nếu đã xác minh DB chưa đổi, chuyển tệp `.pending` sang tên riêng trong thư mục bảo mật trước khi thử lại.
