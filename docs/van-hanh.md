# Sổ tay vận hành VendorCheck

Dùng Node.js 24 và .NET SDK 10. Trên Windows, nhấn đúp `start.bat` hoặc chạy `npm.cmd run dev` trong thư mục VendorCheck để build API, sau đó khởi động cả API và giao diện. Mở https://127.0.0.1:5187. Dừng bằng Ctrl+C. Nếu đổi máy, chạy `npm.cmd ci --ignore-scripts` trước. Trình khởi động tìm SDK trong `%USERPROFILE%\tools\dotnet` rồi mới tìm trên PATH.

Xem [quy trình từng vai trò và cấu hình .env](../README.md). Các lệnh chạy từ thư mục gốc. Ví dụ bên dưới dùng tên tệp mặc định.

## Khách tiềm năng

Khách chưa đăng nhập có thể chọn **Dùng thử 14 ngày**, **Đặt lịch demo** hoặc yêu cầu báo giá Basic, Pro. Biểu mẫu nhận tên doanh nghiệp, người liên hệ, email và số điện thoại khi khách đồng ý. Gửi biểu mẫu chưa cấp quyền đăng nhập, chưa đặt giờ hẹn và chưa gửi OTP. Nếu cùng email còn yêu cầu mới hoặc đã liên hệ, hệ thống giữ bản đầu tiên.

1. Đăng nhập Admin bằng OTP. Mở **Khách tiềm năng** hoặc bấm thông báo yêu cầu mới trong **Doanh nghiệp**. Lọc theo nguồn hoặc trạng thái. Mỗi trang hiển thị tối đa 20 yêu cầu.
2. Xác minh tên nhà máy, người có quyền nhận tài khoản và email, điện thoại qua kênh khách đồng ý. Với yêu cầu demo, hẹn giờ và dùng dữ liệu mẫu. Bấm **Đánh dấu đã liên hệ** để theo dõi.
3. Khi khách đồng ý dùng thử, chọn **Duyệt và cấp Trial**. Hệ thống tạo doanh nghiệp cùng một tài khoản Chủ doanh nghiệp, miễn phí 14 ngày gồm ngày cấp theo giờ Việt Nam. Lưu mật khẩu tạm ngay khi hiển thị và chuyển riêng qua kênh đã xác minh. Chủ doanh nghiệp nhập mật khẩu tạm, đặt mật khẩu mới rồi xác minh OTP theo hướng dẫn trên màn hình.
4. Nếu tên doanh nghiệp hoặc email đã có, kiểm tra trong **Doanh nghiệp** và **Tài khoản** trước khi xử lý tiếp. Không giao tài khoản đã tồn tại cho người mới chỉ dựa vào thông tin gửi qua biểu mẫu. Nếu không tiếp tục, chọn **Đóng yêu cầu**. Yêu cầu đã đóng không thể duyệt.
5. Khi khách yêu cầu xóa, xác minh đúng người rồi bấm **Xóa yêu cầu**. Việc này giữ nguyên doanh nghiệp và tài khoản đã cấp. Yêu cầu hết hiệu lực sau 90 ngày kể từ lúc gửi. Hệ thống dọn khi chạy lịch nhắc hằng ngày hoặc mở danh sách. Bản sao lưu có thể chứa dữ liệu cũ, cần đối chiếu lại các yêu cầu xóa sau khi phục hồi.

Trang công khai ghi **Liên hệ báo giá** cho Basic và Pro. Kiểm tra giá đang mở bán trong **Gói dịch vụ** trước khi báo cho khách. Dùng [liên kết từng kênh](marketing/README.md) để phân biệt nguồn. Hệ thống lưu tên kênh hợp lệ từ `utm_source` hoặc trang giới thiệu, mặc định là **Trực tiếp / khác**.

## OTP cho admin và khách

1. Trước lần đăng nhập đầu tiên, mở [otp.bat](../otp.bat) bằng tài khoản Windows chạy VendorCheck. Chọn **1** cho Gmail, **2** cho SMS Twilio hoặc **3** cho cả hai. Nhập thông tin gửi và nơi nhận mã admin, sau đó gõ `LUU`. Xem [cài đặt OTP và xử lý lỗi](otp.md).
2. Mở [VendorCheck](https://127.0.0.1:5187/) bằng `start.bat`. Tên đăng nhập quản trị vẫn là `admin@vendorcheck.local`. Tài khoản đã đổi mật khẩu dùng mật khẩu hiện tại. Khi cài lần đầu, dùng `admin.bat` dưới tài khoản Windows khởi tạo máy chủ để xem thông tin tạm và đặt mật khẩu riêng dài 15–128 ký tự.
3. Chọn **Gửi mã qua email** hoặc **Gửi mã qua SMS**. Trang chỉ hiện kênh có cấu hình và thông tin nhận. Nhập 6 chữ số và chọn **Xác nhận**. Mật khẩu mới chỉ được lưu sau khi xác thực thành công. Nếu chưa bật dịch vụ, máy chủ chặn đăng nhập. Khóa Authenticator cũ và mã khôi phục cũ đã ngừng sử dụng.
4. Mỗi mã có hiệu lực 5 phút và được nhập sai tối đa 5 lần. Sau 60 giây có thể gửi lại. Mã cũ hết hiệu lực khi yêu cầu gửi mới được chấp nhận. Duyệt xóa cần mã riêng cho doanh nghiệp đã chọn.
5. Đăng nhập quản trị mới sẽ vô hiệu hóa phiên quản trị cũ. Đăng xuất thu hồi mọi phiên đang dùng của cùng tài khoản. Việc đổi mật khẩu, đổi gói, đổi hạn hoặc khóa cũng làm mất hiệu lực phiên liên quan.

## HTTPS và sao lưu

Đọc [cấu hình HTTPS](https.md) trước khi đổi máy. Không dùng chứng chỉ phát triển hoặc Vite cho mạng công cộng. [Hướng dẫn sao lưu và khôi phục](backup.md) mô tả chế độ tự động và cách chạy `backup.bat`. Chương trình kiểm tra lúc mở cụm PostgreSQL qua trình khởi động và mỗi giờ khi ứng dụng chạy, tạo tối đa một bản tự động hợp lệ mỗi ngày. Sao lưu ngừng khi tắt ứng dụng. Bản sao mã hóa trong hồ sơ Windows, giới hạn 256 MiB sau nén. Cần phương án ngoài máy và sao lưu khóa ASP.NET Core Data Protection có kiểm soát trước khi dùng dữ liệu thật. Bản sao PostgreSQL không chứa cấu hình gửi mã của máy.

## Gói dịch vụ và thời gian lưu giữ

| Gói | Tài khoản hoạt động | Nhà thầu hoạt động |
|---|---:|---:|
| Trial | 2 | 3 |
| Basic | 5 | 10 |
| Pro | Không giới hạn | Không giới hạn |

Chọn gói khi tạo doanh nghiệp hoặc vào **Gói dịch vụ** để đổi. Doanh nghiệp trước nâng cấp bắt đầu ở Trial, giữ nguyên dữ liệu và hạn hiện có. Hạ gói giữ những mục đang hoạt động. Hệ thống chặn thêm hoặc kích hoạt lại từng loại khi đạt giới hạn. Admin có thể đổi gói và cập nhật hạn riêng. Khách tự thanh toán từng đơn QR khi dịch vụ đã mở bán. Không trích tiền định kỳ.

- Từ 7 ngày trước hạn, trang quản trị và màn hình khách hiển thị cảnh báo. Trong 3 ngày cuối, màu cảnh báo thay đổi. Ngày cuối cùng dùng được đến hết ngày theo giờ Việt Nam. Đây là thông báo trong ứng dụng, chưa gửi email hay SMS.
- Hết hạn sẽ khóa nghiệp vụ và bắt đầu thời gian giữ dữ liệu. Chủ doanh nghiệp có thể qua OTP để vào trang gia hạn. **Lưu trữ** hiển thị doanh nghiệp đã hết hạn, ngày đủ điều kiện xóa và nút duyệt khi đủ ít nhất 90 ngày trọn vẹn. Lùi ngày hết hạn về quá khứ cũng phải chờ đủ 90 ngày kể từ ngày thay đổi. Khóa thủ công không bắt đầu đếm. Gia hạn về tương lai hủy điều kiện xóa.
- Xóa luôn cần thao tác quản trị. Nhập đúng tên doanh nghiệp, chọn kênh gửi mã duyệt xóa, nhập mã 6 số mới và xác nhận lần cuối. Hệ thống kiểm tra lại doanh nghiệp, thời hạn, phiên bản quyền và mã xác thực rồi xóa trong một giao dịch. Tên doanh nghiệp, tài khoản, nhà thầu, các lần đối soát, nhật ký phê duyệt, chứng từ, đơn mua gói, biên nhận SePay và dòng nguồn bị xóa vĩnh viễn khỏi database hoạt động. Nhật ký giữ mã định danh, thời điểm và tên thao tác, bỏ nội dung lý do cũ. Không ghi thông tin nhân sự vào lý do hỗ trợ.
- Bản sao cũ có thể chứa dữ liệu đã xóa đến lần dọn sau khi sao lưu thành công. Tối đa 14 bản tự động và 5 bản thủ công, dọn bản từ 30 ngày. Nếu ngừng chạy hoặc gặp lỗi, bản cũ còn lại. Trước khi đưa bản phục hồi vào sử dụng phải áp dụng lại các quyết định xóa phát sinh sau mốc sao lưu. Tệp đã tải về bên ngoài ứng dụng do khách quản lý.
- Chốt chính sách với khách trước khi nhận dữ liệu thật. Mốc 90 ngày là lựa chọn vận hành của VendorCheck.

## Mua gói và đối chiếu SePay

### Đặt giá và quản lý hạn

Admin vào **Gói dịch vụ** → **Hướng dẫn cấu hình SePay** để xem các điều kiện còn thiếu. Mỗi dòng giá thuộc một cặp gói và số tháng. Nhấn **Đặt giá**, nhập số nguyên dương theo VND cho cả kỳ, nhấn **Lưu giá** và xác nhận. Chọn **Sửa** để thay giá hoặc **Ngừng bán**. Đơn đã lập giữ giá cũ cho tới khi hết hiệu lực. Tải lại bảng giá nếu người khác vừa sửa cùng kỳ.

**Gói của từng doanh nghiệp** cho phép cập nhật hạn hoặc đổi gói thủ công. Kiểm tra khoản chênh lệch, lịch sử chuyển khoản và ngày dự kiến với khách trước khi xác nhận. Thao tác này kết thúc phiên cũ và hủy đơn đang chờ. Khóa thủ công vẫn có hiệu lực cho tới khi Admin mở khóa.

### Thanh toán

1. Dùng tài khoản Chủ doanh nghiệp do Admin cấp và xác minh OTP. Mở **Gói dịch vụ** hoặc vào thẳng **Gia hạn dịch vụ** khi hết hạn. Chọn kỳ 1, 3, 6 hoặc 12 tháng. Xem tổng tiền và ngày kết thúc trước khi xác nhận.
2. Mỗi doanh nghiệp có tối đa một đơn chờ. Trong 30 phút, quét VietQR hoặc sao chép số tài khoản và mã đơn. Kiểm tra tên người nhận, số tiền và mã đơn trong ứng dụng ngân hàng. Chỉ hủy khi chưa chuyển tiền.
3. Máy chủ kiểm tra webhook đã ký và ghi nhận giao dịch một lần. Khi còn đơn chờ, trang đang mở giữ kết nối chờ thông báo. Trang đọc lại trạng thái từ máy chủ trước khi báo thành công. Sau khi chuyển khoản, quay lại trang hoặc nhấn **Kiểm tra giao dịch**. Nếu chưa có kết quả, giữ chứng từ, gửi mã đơn cho quản trị viên và không chuyển lại.
4. Khi Basic còn hạn, chọn **Nâng cấp lên Pro**. Giá đơn bằng toàn bộ giá Pro đã đặt cho kỳ đó. Đơn chờ vẫn giữ gói Basic. Khi xác nhận thanh toán thành công, hệ thống chuyển ngay sang Pro, giữ toàn bộ số ngày Basic còn lại và cộng thêm kỳ mới. Ví dụ Basic dùng đến hết 31/01, nâng lên Pro 3 tháng trong tháng 1 thì dùng Pro ngay đến hết 30/04. Các tài khoản khác trong doanh nghiệp đăng nhập lại để nhận quyền mới.
5. Gia hạn cùng gói và mua từ Trial cũng giữ thời gian còn lại. Kỳ mới bắt đầu từ ngày sau ngày hết hạn hiện tại. Nếu đã hết hạn, khách có thể chọn Basic hoặc Pro và kỳ mới bắt đầu từ ngày kích hoạt theo giờ Việt Nam. Hệ thống cộng số tháng lịch vào ngày bắt đầu rồi trừ một ngày. Muốn chuyển xuống Basic khi Pro còn hạn, khách liên hệ quản trị viên.

### Thông báo và đối soát dự phòng

- Trang đang hiển thị chỉ theo dõi đơn đang chờ của chính doanh nghiệp. Mục tiêu dưới 1 giây tính từ khi máy chủ nhận xác nhận hợp lệ đến khi trang hiện kết quả, với kết nối ổn định. Thời gian quét mã và chờ ngân hàng báo có nằm ngoài khoảng này.
- `POST /api/v1/subscriptions/watch` chờ tối đa khoảng 14 giây mỗi lượt. Máy chủ báo ngay sau khi lưu. Nếu webhook đến máy chủ khác, hệ thống kiểm tra trạng thái trong cơ sở dữ liệu mỗi 400 ms. Khi kết nối chờ lỗi, trang đọc lại trạng thái và thử kết nối lại sau 2 giây. Tab ẩn dừng theo dõi và kiểm tra lại khi hiện ra.
- Khi đã có [token riêng](vercel.md#thanh-toán-gói-qua-sepay), trang tự gọi `POST /api/v1/subscriptions/check` lần đầu sau 5 giây từ lúc tạo đơn. Trong phút đầu, khoảng cách giữa hai lượt tra cùng đơn là 3 giây. Trong phút thứ hai và thứ ba, khoảng cách tăng lên 10 giây, sau đó là 30 giây. Đóng trang thì đối soát API dừng, webhook vẫn hoạt động.
- Máy chủ chỉ nhận mã đơn và dùng thông tin đã lưu để tra cứu. Tất cả các tab dùng chung mốc tra tiếp theo của từng đơn. Bấm **Kiểm tra giao dịch** hoặc quay lại trang sẽ cập nhật trạng thái ngay và chỉ tra SePay khi đến lượt. Nếu SePay yêu cầu chờ lâu hơn qua `Retry-After`, hệ thống dời lịch tra API theo yêu cầu đó. Webhook vẫn có thể xác nhận ngay trong lúc chờ.
- API chỉ được tự cộng hạn khi có đúng một khoản vào tài khoản chính, đúng ngân hàng, mã, số tiền và thời gian, có UUID và mã tham chiếu. Nhiều khoản khớp, danh sách chưa đủ có khoản khớp hoặc thiếu tham chiếu sẽ chuyển đối chiếu. Lỗi API, chưa có giao dịch hay sai tài khoản đều không xác nhận đơn. Admin xem nguồn giao dịch trong **Đơn hàng và giao dịch SePay**.

### Đơn cần kiểm tra

Phản hồi HTTP 201 xác nhận máy chủ đã nhận và xử lý thông báo. Kiểm tra riêng trạng thái đơn và hạn mới để biết gói đã được gia hạn chưa. Một số giao dịch có mốc giây `00` ngay đầu phút tạo đơn. Khi webhook đến trong hạn, hệ thống chấp nhận đúng mốc đầu phút đó dù đơn được tạo sau vài giây. Mã đơn, chữ ký, tài khoản, số tiền và quyền mua vẫn phải khớp. Mỗi mã giao dịch chỉ xử lý một lần.

Trong **Gói dịch vụ** → **Đơn hàng và giao dịch SePay**, đối chiếu mã đơn, số tiền, thời gian và mã giao dịch với sao kê. Khi nhận sai số tiền hoặc sai thời điểm trên đơn đang chờ, hệ thống tạm ngưng lập đơn mới cho đến khi hoàn tất đối chiếu. Khoản vào đơn đã hủy, hết hạn hoặc đã trả cũng cần kiểm tra riêng. Giao dịch không có mã khớp hoặc sai tài khoản không được gán cho khách. Tra cứu trực tiếp ở SePay nếu không thấy giao dịch.

Chỉ **Đánh dấu đã đối chiếu** sau khi xử lý với khách. Nhập kết quả 5–300 ký tự, tránh dữ liệu cá nhân và bí mật. Thao tác này ghi nhật ký và chuyển đơn **Cần đối chiếu** thành **Đã hủy** khi đã xử lý hết các khoản liên quan. Hệ thống không tự cộng hạn hoặc hoàn tiền khi ghi chú. Hoàn tiền thực hiện qua ngân hàng. Nếu cần cấp hạn thủ công, kiểm tra hạn hiện tại trước khi cập nhật. Trước khi xóa doanh nghiệp hết hạn, đối chiếu hết giao dịch và xử lý nhu cầu lưu chứng từ.

## Nghiệm thu tổng quan và giao diện

1. Dùng doanh nghiệp thử với người lập và người duyệt riêng. Sau đăng nhập, kiểm tra [các nhóm việc theo vai trò](../README.md#tổng-quan-công-việc). Danh mục `GET /api/v1/reconciliations` trả ngày Việt Nam `today`, cờ người xem từng lập hoặc xác nhận `preparedByMe` và yêu cầu đảo đang chờ `hasPendingReversal`. Máy chủ vẫn kiểm tra quyền khi ghi. Phase 6 dùng lược đồ hiện có.
2. Xác nhận một kỳ và mở lại bằng tài khoản đủ quyền duyệt. Để trống hạn, thử hủy ở hộp xác nhận rồi kiểm tra kỳ vẫn chờ duyệt. Duyệt lại và tiếp tục khi đã đọc cảnh báo. Đăng nhập bằng Kế toán, chọn **Chưa đặt hạn** và so mã nhà thầu, kỳ, phiên, số dư. Đặt hạn hôm nay, quay về **Tổng quan** và kiểm tra kỳ đã chuyển nhóm. Sau khi trả đủ, kỳ phải rời nhóm còn dư. **Tải lại** để xem thay đổi của người khác.
3. Khi nhập hai bảng, thử chọn trùng cột. Nút lưu chỉ mở khi có nhà thầu, tháng, hai bảng hợp lệ và kỳ được phép lập phiên. Nếu đang có tệp chưa lưu, thử **Làm mới** rồi hủy để kiểm tra tệp và cách ghép cột vẫn còn. Tệp nháp chỉ tồn tại trong bộ nhớ của trang. Trình duyệt có thể bỏ qua cảnh báo khi đóng ứng dụng trên điện thoại.
4. Sau khi build, chạy `node --test tests/workspace.browser.mjs tests/reminders.browser.mjs`. Đo chiều rộng vùng hiển thị từ 320 đến 1920 px. Trang cần đọc được mà không kéo ngang. Bảng đối chiếu nhiều cột có thể cuộn trong vùng riêng theo [hướng dẫn WCAG 2.2 về bố cục](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html). Kiểm tra thêm trên Safari iPhone, iPad và Chrome Android thực tế với bàn phím ảo, xoay màn hình, chọn tệp và xuất báo cáo.

### Các điểm nên chốt trước khi mở rộng cho nhiều doanh nghiệp

- Nếu dùng thêm ứng dụng khác để nhập dữ liệu, yêu cầu ứng dụng gửi `expectedLatestRunId` như giao diện web. Giá trị là mã phiên mới nhất đã xem của đúng nhà thầu và tháng, hoặc GUID toàn số 0 khi chưa có phiên. Sau khi khóa nhà thầu, API trả 409 với mã `latest_changed` nếu đã có phiên mới. Ứng dụng cũ bỏ qua tham số này vẫn có thể lập thêm phiên. Khi mất phản hồi, kiểm tra **Lịch sử** trước khi nhập lại.
- Kiểm tra việc phân quyền bằng tài khoản thật của doanh nghiệp thử. Chủ doanh nghiệp cần bố trí người duyệt độc lập, kể cả khi người lập được đổi quyền hoặc khi cần đảo một khoản do chính chủ doanh nghiệp ghi nhận.
- Với doanh nghiệp có nhiều năm dữ liệu, đo thời gian mở tổng quan và kích thước danh mục. Hiện trình duyệt nhận lịch sử rồi chọn phiên cuối. Nếu danh mục lớn, ưu tiên tổng hợp tại máy chủ và phân trang lịch sử, đối chiếu lại số dư và số kỳ trước khi chuyển.

## Quản trị và cấp quyền

**Cấp quyền cho khách**

1. Trong **Doanh nghiệp**, nhập tên và ngày hết hạn. Mặc định 14 ngày tính cả ngày tạo, sử dụng đến hết ngày đã chọn theo giờ Việt Nam. Mỗi doanh nghiệp có mã riêng dù trùng tên.
2. Trong **Tài khoản**, chọn đúng doanh nghiệp theo tên và mã, nhập email, số điện thoại, chọn vai trò rồi nhấn **Cấp tài khoản**. Tài khoản cũ có thể dùng **Thêm số**. Thay số bằng **Đổi số** sẽ ngắt phiên của khách và ghi nhật ký. Mật khẩu tạm của khách hiển thị một lần. Gửi riêng cho khách qua kênh phù hợp. Nếu mất, dùng **Cấp lại mật khẩu**. Mật khẩu mới buộc đổi khi đăng nhập lần đầu. Email duy nhất trên hệ thống.
3. Trong **Nhà thầu**, thêm mã và tên nhà thầu. Ngừng sử dụng sẽ chặn lần ghi mới cho nhà thầu đó và giữ các phiên cũ. Có thể kích hoạt lại.
4. Chủ doanh nghiệp hoặc Nhân viên đối soát mở **Nhập dữ liệu**, chọn nhà thầu và tháng, ghép cột hai tệp rồi bấm **Đối soát và lưu**. Trong **Lịch sử**, chọn phiên để mở lại chi tiết và xuất. Các tài khoản đang hoạt động trong cùng doanh nghiệp dùng chung lịch sử. Hai file gốc, các cột ngoài phạm vi và bản nháp chưa đối soát không được lưu. **Thử dữ liệu mẫu** chỉ chạy minh họa.
5. Admin mở **Đối soát** để xem tổng hợp. Xem từng dòng cần lý do dài 5–300 ký tự. Việc ghi nhật ký phải thành công trước khi API trả chi tiết, cả khi đã khóa doanh nghiệp. Không nhập tên nhân viên hay thông tin nhạy cảm vào lý do. **Nhật ký** hiển thị 100 thao tác quản trị mới nhất.

**Khóa và gia hạn**

- Khóa tài khoản chỉ chặn người đó. Khóa doanh nghiệp chặn cả trang gia hạn. Nếu chỉ hết hạn, Chủ doanh nghiệp vẫn đăng nhập được để mua gói. Mở khóa thủ công và gia hạn là hai thao tác độc lập. Nếu đã bị khóa thủ công và đã hết hạn, cần làm cả hai.
- Mỗi lần đổi hạn, khóa, mở khóa hoặc cấp lại mật khẩu làm mất hiệu lực các phiên liên quan. Máy chủ kiểm tra ở mỗi yêu cầu. Trang đang mở kiểm tra khi lấy lại tiêu điểm và định kỳ mỗi 10 giây. Tệp hay bản sao khách đã lưu ra ngoài nằm ngoài khả năng thu hồi của hệ thống.
- Khi gia hạn, khách đăng nhập lại để xem các phiên cũ còn lưu. Chỉ dùng dữ liệu giả lập khi chạy local. Không cấp quyền Windows, mật khẩu PostgreSQL hoặc mã nguồn máy chủ cho khách.

### Xem bảng PostgreSQL

Nhấn đúp `database.bat` tại thư mục gốc. Cửa sổ psql mở ở chế độ chỉ đọc mặc định bằng vai trò ứng dụng. Gõ từng lệnh ở dấu nhắc rồi nhấn Enter.

| Lệnh | Kết quả |
|---|---|
| `\dt` | Liệt kê các bảng |
| `\d "Users"` | Xem cột, khóa, chỉ mục và chính sách tài khoản |
| `\d "Tenants"` | Xem cấu trúc doanh nghiệp |
| `\q` | Thoát |

**Dùng pgAdmin 4 trên máy đã cài bản portable**

1. Nhấn Win + R và mở `%USERPROFILE%\tools\pgsql\pgAdmin 4\runtime\pgAdmin4.exe`. Nhấn chuột phải **Servers → Register → Server**. Đặt Name là **VendorCheck Local**.
2. Trong **Connection**, nhập Host `127.0.0.1`, Port `55432`, Maintenance database `vendorcheck`, Username `vendorcheck_app`. Để trống Password.
3. Trong **Parameters**, thêm **Password File**. Chọn đường dẫn đầy đủ tới file `app.pgpass` trong thư mục `%LOCALAPPDATA%\VendorCheck`. Chọn đúng file trong hộp thoại, tránh sao chép nội dung. File này khác với mật khẩu tài khoản đăng nhập web.
4. Nhấn **Save**, mở **Databases → vendorcheck → Schemas → public → Tables**. Mở **Columns** dưới từng bảng hoặc xem **Properties**. Nếu chưa thấy bảng mới, chuột phải **Tables → Refresh**.

Các bảng gồm doanh nghiệp `Tenants`, tài khoản `Users`, nhà thầu `Vendors`, hợp đồng `VendorContracts`, phiên bản đối soát `ReconciliationRuns`, dòng đã chuẩn hóa `ReconciliationRows`, nhật ký phê duyệt `ApprovalEvents`, công nợ nhà thầu `VendorPayables`, lịch sử thanh toán và bút toán đảo `VendorPayments`, yêu cầu đảo `VendorPaymentReversals`, khóa bảo vệ `DataProtectionKeys`, phiên mã xác thực `OtpChallenges`, nhật ký quản trị `AdminEvents` và lịch sử migration `__EFMigrationsHistory`. Row Level Security giới hạn các hàng nhìn thấy. Phiên xem trực tiếp mặc định không có phạm vi tài khoản hoặc doanh nghiệp nên có thể thấy danh sách cột mà không thấy bản ghi. Tránh chia sẻ thông tin kết nối và cột PasswordHash.

## Cấu trúc dự án

- `backend/Program.cs` cấu hình Kestrel, JSON, đăng ký dịch vụ và ánh xạ controller.
- `backend/Controllers/` định nghĩa đường dẫn, nhận yêu cầu và trả mã HTTP.
- `backend/Models/` mô tả dữ liệu yêu cầu, phản hồi và kiểm tra từng dòng đầu vào.
- `backend/Services/ReconciliationService.cs` ghép mã và tính chênh lệch độc lập với HTTP.
- `frontend/` chứa giao diện React và phần xử lý Excel trên máy. React đảm nhận phần hiển thị của ứng dụng.
- `tests/` chứa kiểm thử Excel và kiểm thử HTTP. Chạy các lệnh npm ở thư mục gốc.

Khi sửa nghiệp vụ đối soát, chạy lại cả hai bộ kiểm thử. Dừng và mở lại `start.bat` sau khi sửa C# để nạp bản build mới. Các thư mục `backend/bin`, `backend/obj` và `dist` chứa kết quả build tự sinh.

## Backend ASP.NET Core 10

- Biểu mẫu công khai gọi `POST /api/v1/trial-requests`. Phản hồi 202 giống nhau cho yêu cầu hợp lệ và email đang chờ để giữ kín thông tin liên hệ. API giới hạn 20 lượt mỗi phút trên mỗi tiến trình. Khi gặp 429, chờ rồi thử lại. Chỉ Admin đã xác minh OTP có thể xem `GET /api/v1/admin/trial-requests` và xử lý qua `POST /api/v1/admin/trial-requests/{id}`. Mã 409 khi duyệt yêu cầu có thể do trạng thái đã thay đổi hoặc trùng tên doanh nghiệp, email.
- API chỉ lắng nghe ở https://127.0.0.1:5189. Mở [/api/health](https://127.0.0.1:5189/api/health) để kiểm tra. Vite chuyển tiếp các đường dẫn `/api/` từ cổng 5187.
- Giao diện cần API và PostgreSQL để xác thực. Có thể chạy `npm.cmd run dev:web` khi đã khởi động API riêng. Nút lưu gửi các dòng đã chuẩn hóa tới API và giữ tệp gốc tại trình duyệt. Nó kiểm tra lại tài khoản khi mở trang, khi quay lại cửa sổ và mỗi 10 giây trong phiên.
- `POST /api/v1/auth/login` nhận email và password. Mã 428 yêu cầu đổi mật khẩu tạm qua newPassword. Mã 202 trả danh sách kênh đã che địa chỉ. Gửi tiếp cùng thông tin và channel (email hoặc sms) để lấy challengeId. Ở bước xác nhận gửi challengeId và code thay cho channel. API tự xác định nơi nhận. Máy chủ chỉ cấp cookie HttpOnly, Secure, SameSite Strict khi hoàn tất mọi bước. Phiên tối đa 8 giờ. `GET /api/v1/auth/me` kiểm tra phiên. `POST /api/v1/auth/logout` tăng phiên bản phía máy chủ và gỡ cookie.
- Chỉ Admin dùng được `/api/v1/admin`. Chỉ khách dùng `/api/v1/reconciliations`. GET trả nhà thầu hoạt động và lịch sử. POST với vendorId và month là ngày đầu tháng trong query lưu một phiên. GET theo runId trả chi tiết trong phạm vi tài khoản. Admin có đường dẫn riêng, bắt buộc ghi lý do trước khi xem từng dòng.
- API quản lý kỳ giá dùng `POST /api/v1/contracts/{vendorId}` cho chủ doanh nghiệp và `POST /api/v1/admin/companies/{id}/contracts/{vendorId}` cho admin. Danh mục đối soát trả thêm `contracts`. Khi lưu, server chọn giá theo kỳ, đối chiếu `expectedContractId` nếu giao diện gửi và trả kết quả trong `review`. Thêm `?includeContract=true` khi xem chi tiết để nhận cả dòng nguồn và kiểm tra hợp đồng. API preview cũ chỉ so hai file, không áp giá.
- Tổng hợp chi phí dùng `GET /api/v1/reconciliations/costs?through=2026-12-01` cho khách, `GET /api/v1/admin/companies/{id}/costs?through=2026-12-01` cho admin. Truyền ngày đầu tháng kết thúc. `backend/Services/Costs.cs` truy vấn tối đa 12 tháng trong doanh nghiệp, trả số tiền dạng chuỗi hoặc null, không trả mã nhân viên. `frontend/costs.ts` dùng BigInt để cộng và xếp hạng.
- Khách so sánh qua `GET /api/v1/reconciliations/compare/{before}/{after}`. Admin dùng `POST /api/v1/admin/companies/{id}/compare/{before}/{after}` kèm reason, thêm `/export` để kiểm tra và ghi nhận yêu cầu xuất. Máy chủ xác minh cặp phiên theo doanh nghiệp, nhà thầu, tháng và thứ tự. Trình duyệt tính thay đổi từ dòng chuẩn hóa và kết xuất Excel sau khi kiểm tra lại quyền.
- Mọi POST từ giao diện dùng cùng origin và header `X-VendorCheck: 1`. Gửi JSON khi có dữ liệu. API đối soát yêu cầu cookie hợp lệ và kiểm tra quyền thành viên. Hai API health cho phép kiểm tra khi chưa đăng nhập.
- [Giới hạn đăng nhập](../backend/Services/LoginLimits.cs) áp dụng giống nhau cho local, kiểm thử và cloud. Mỗi tiến trình đếm tối đa 240 yêu cầu `POST /api/v1/auth/login` mỗi phút theo IP, kể cả yêu cầu sai định dạng. Sau khi kiểm tra định dạng, mỗi email chuẩn hóa có 12 yêu cầu trong cửa sổ một phút, kể cả email chưa đăng ký. Thành công qua OTP đặt lại riêng cửa sổ email đó. Khi bị giới hạn, API trả HTTP 429 với `Retry-After` theo giây và `X-VendorCheck-Limit: login`. Giới hạn gửi mã OTP có bộ đếm riêng.
- Các bộ đếm đăng nhập ở bộ nhớ từng tiến trình, đặt lại khi khởi động và không chia sẻ qua Neon. Tối đa 8.192 email trong bộ đếm, khi đầy tạm từ chối email mới. Vercel là đầu vào duy nhất của container và [ghi lại địa chỉ chuyển tiếp](https://vercel.com/docs/headers/request-headers#x-forwarded-for). API dùng địa chỉ kết nối sau khi xử lý một lớp proxy. Khi đổi hạ tầng, cấu hình proxy tin cậy trước khi mở lưu lượng và chặn truy cập trực tiếp vào container.
- Chạy riêng API từ thư mục dự án bằng PowerShell nếu chưa chạy cả hai dịch vụ. Khi dùng SDK từ PATH, thay đường dẫn file thực thi bằng `dotnet`.

```powershell
& "$env:USERPROFILE\tools\dotnet\dotnet.exe" run --project backend
```

- `POST /api/v1/reconciliations/preview` nhận JSON đã chuẩn hóa và trả tổng hợp mà không lưu dữ liệu. Ví dụ sau có một mã lệch 2 giờ OT và tiền kê cao hơn 50.000 đ.

```json
{
  "factory": [{"id":"001","hours":8,"ot":0,"amount":200000}],
  "vendor": [{"id":"001","hours":8,"ot":2,"amount":250000}]
}
```

API nhận từ 1 đến 10.000 dòng mỗi bên, hỗ trợ giải nén `Content-Encoding: gzip` sau bước xác thực với giới hạn tối đa 10 MB sau giải nén (vượt ngưỡng trả HTTP 413, nén hỏng trả HTTP 400). Trước khi lưu, giao diện tự kiểm tra dấu hiệu lệch kỳ từ tên tệp, tên trang tính, cột kỳ, tháng hiện tại theo giờ Việt Nam và hợp đồng hiệu lực, đồng thời cảnh báo dung lượng và tự nén gzip cho bộ dữ liệu lớn. Mã cần là chuỗi tối đa 128 ký tự. Dùng `amount: null` ở mọi dòng để bỏ qua tiền. Tổng tiền `higher`, `lower`, `net` trả về dạng chuỗi nguyên đồng để giữ độ chính xác hoặc null nếu không có cặp so tiền. `paired` đếm riêng cặp đủ tiền. Mã trùng ưu tiên trước mã thiếu. Dữ liệu sai trả HTTP 400. Bản HTTPS này chỉ dùng trên máy local với dữ liệu thử.

[Phân quyền theo OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) được áp dụng bằng chính sách mặc định từ chối, phân vai tại controller, xác nhận quyền từng yêu cầu và đối chiếu doanh nghiệp trong giao dịch. Cả admin và khách đều cần mật khẩu và OTP. Định danh trong URL không cấp quyền truy cập. Trang quản trị chỉ mở chi tiết khi ghi được lý do. Mọi lần duyệt xóa thành công có bản ghi nhật ký. Đường dẫn ứng dụng được giới hạn, trang không phục vụ file cấu hình hay mã backend. Xem thêm [xác thực đa yếu tố](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html) và [quản lý phiên](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

Chạy `npm.cmd run test:api` trên Windows. `tests/api.ps1` dựng một database thử riêng trên cụm local, thử API cổng 5191, dùng máy chủ SMTP và SMS giả lập tại cổng 5192 và 5193 rồi dọn database thử. Kiểm thử không gửi ra bên ngoài. Cần psql, công cụ EF và các file xác thực cục bộ. Không cần mật khẩu admin của trang web.

## PostgreSQL local và EF Core 10

Cụm PostgreSQL riêng chỉ lắng nghe trên `127.0.0.1:55432`, database `vendorcheck`, schema `public`. Dữ liệu và file xác thực riêng của từng vai trò nằm ở `%LOCALAPPDATA%\VendorCheck`, ngoài thư mục web. Không đưa thư mục này vào Git, gói hỗ trợ hoặc tài liệu chia sẻ.

### Máy đã cài

- `start.bat` khởi động lại cụm nếu thư mục dữ liệu đã tồn tại, sau đó chạy API và Vite. Khi đóng ứng dụng, PostgreSQL vẫn chạy. Dùng PowerShell ở gốc dự án để dừng riêng cụm này bằng `powershell.exe -NoProfile -File backend/local-db.ps1 stop` hoặc mở lại bằng `powershell.exe -NoProfile -File backend/local-db.ps1 start`.
- [Kiểm tra database](https://127.0.0.1:5189/api/health/database) kiểm tra kết nối bằng quyền ứng dụng và truy cập cấu trúc của 17 bảng ứng dụng. Nếu mất kết nối, API này trả 503. [Kiểm tra tiến trình](https://127.0.0.1:5189/api/health) hoạt động độc lập.
- `powershell.exe -NoProfile -File backend/local-db.ps1 test` chạy `tests/database.sql` bằng tài khoản ứng dụng trong giao dịch rollback. Dữ liệu giả kiểm tra phạm vi tenant, khóa ngoại ghép, mã trùng, độ chính xác giờ và đánh số phiên bản.
- Khi cần xem cấu trúc trong psql, dùng tài khoản ứng dụng. Lệnh sau chỉ đặt đường dẫn file xác thực trong phiên PowerShell hiện tại.

```powershell
$env:PGPASSFILE = Join-Path $env:LOCALAPPDATA 'VendorCheck\app.pgpass'
psql -X -w -h 127.0.0.1 -p 55432 -U vendorcheck_app -d vendorcheck -c '\dt'
```

### Máy Windows mới

Cài PostgreSQL 18 và đặt thư mục bin vào PATH. Yêu cầu cổng 55432 trống, chưa có thư mục dữ liệu VendorCheck. Chỉ chạy init một lần. Từ gốc dự án dùng PowerShell với .NET SDK 10 trên PATH. Nếu dùng bản SDK portable, thêm thư mục chứa dotnet.exe vào PATH của phiên làm việc trước khi chạy.

```powershell
powershell.exe -NoProfile -File backend/local-db.ps1 init
if ($LASTEXITCODE -ne 0) { throw 'Không thể khởi tạo cụm' }
dotnet tool restore
if ($LASTEXITCODE -ne 0) { throw 'Thiếu dotnet-ef' }
dotnet ef database update --project backend
if ($LASTEXITCODE -ne 0) { throw 'Migration chưa hoàn tất' }
powershell.exe -NoProfile -File backend/local-db.ps1 test
```

Sau khi tạo schema trên máy mới, chạy `dotnet build backend --configuration Release` rồi `powershell.exe -NoProfile -File backend/admin.ps1 -Init` một lần để cấp admin đầu tiên. Không chạy lại trên máy đã có admin. Khi nâng cấp, kiểm tra migration và chạy `dotnet ef database update --project backend`. Ứng dụng không tự chạy migration. Chỉ nâng cấp tiến để giữ lịch sử.

### Hợp đồng lưu trữ

- `backend/Data/` chứa entity, DbContext và cấu hình local. `backend/Migrations/` chứa migration. EF dùng vai trò owner riêng khi thay đổi schema. Ứng dụng dùng vai trò hạn chế với quyền đọc, thêm và chỉ cập nhật các cột quản lý được cấp quyền.
- Tenants → Vendors → ReconciliationRuns → ReconciliationRows. Khóa ngoại bao gồm TenantId. Mỗi lần ghi một kỳ tạo một run. Dùng ngày đầu tháng, để DB tự cấp Version theo từng doanh nghiệp, nhà thầu và tháng. Khóa theo giao dịch bảo vệ bước cấp số. Chênh lệch ròng tính lại từ Higher trừ Lower.
- [API lưu phiên](../backend/Controllers/ReconciliationsController.cs) khóa nhà thầu, kiểm tra quyền, kỳ và hợp đồng, ghi phiên cùng sự kiện `Pending` rồi [chèn các dòng đã chuẩn hóa](../backend/Services/History.cs) bằng một lệnh `INSERT … SELECT` với các mảng tham số. Lệnh chạy trong cùng giao dịch và giữ nguyên phân quyền theo dòng. Nếu ghi thiếu hoặc có dòng bị từ chối, toàn bộ giao dịch phải hoàn tác. Tệp Excel gốc vẫn ở máy người dùng.
- Dòng chi tiết lưu nguồn factory hoặc vendor, số dòng Excel, mã nhân viên, giờ thường, tăng ca, lễ, đêm, đơn giá kê và số tiền đã chuẩn hóa. Không lưu file gốc. Nhiều dòng có thể cùng mã nhân viên.
- Row Level Security dùng `vendorcheck.tenant_id` trong giao dịch. Khi chưa đặt phạm vi, ứng dụng không đọc được bản ghi nghiệp vụ. API xác thực thành viên, lấy doanh nghiệp từ phía máy chủ và giới hạn theo giao dịch ghi cả phiên lẫn các dòng. Không tin TenantId tự khai từ trình duyệt. Tài khoản có quyền kết nối trực tiếp có thể tự đặt phạm vi, nên cơ chế này cần đi cùng kiểm soát quyền ở API.
- Đường dẫn quản trị chỉ thiết lập phạm vi quản lý sau khi xác thực vai trò Admin. Khi đăng nhập, máy chủ lấy doanh nghiệp theo email đã chuẩn hóa. Khi dùng dữ liệu nghiệp vụ, khóa khách luôn dựa trên tài khoản, trạng thái doanh nghiệp, hạn dùng và phiên bản quyền hiện hành.

## Hợp đồng và kiểm tra đề nghị thanh toán

1. Chọn **Hợp đồng**. Chủ tài khoản khách chỉ quản lý nhà thầu của doanh nghiệp mình. Admin chọn doanh nghiệp trước. Mỗi lần admin thêm, thay, ngừng một bộ giá đều ghi vào **Nhật ký**.
2. Chọn nhà thầu, nhập số hợp đồng hoặc phụ lục, tháng đầu và tháng cuối. Cả hai tháng đều được tính. Nhập giá giờ thường, tăng ca, ngày lễ và phụ cấp đêm bằng đồng/giờ, số nguyên dương tối đa 12 chữ số. Nhấn **Thêm bộ giá**.
3. Một nhà thầu chỉ có một bộ giá hiệu lực trong từng tháng. Muốn đổi từ tháng 7, dùng **Thay bộ giá** để kết thúc kỳ cũ vào tháng 6 rồi thêm kỳ mới từ tháng 7. Thay bộ giá sẽ thay cả khoảng đã chọn cho các lần lưu sau. **Ngừng** dừng sử dụng bộ giá cho các lần lưu mới, kể cả khi làm lại tháng cũ. Các phiên đã lưu giữ nguyên bộ giá gốc.
4. Vào **Nhập dữ liệu**, chọn nhà thầu và tháng. Kiểm tra số hợp đồng, giá hiển thị trước khi lưu. Nếu chưa có giá hiệu lực, hệ thống cảnh báo và chỉ đối chiếu hai file. Nếu giá thay đổi trong lúc nhập, ứng dụng chặn lưu. Chọn lại **Nhập dữ liệu** để tải giá hiện tại.
5. Khi tháng có hợp đồng, dùng **Tải mẫu hợp đồng** trên từng bảng để lấy tệp trống hoặc chọn file hiện có. Kiểm tra cột được ghép tự động. Sau khi **Đối soát và lưu**, mở từng cảnh báo để xem giờ và giá từng bên. Lọc theo mã, sai đơn giá hoặc lệch đề nghị thanh toán. Admin mở chi tiết qua **Đối soát** kèm lý do.
6. **Xuất tất cả** tạo báo cáo cả kỳ. Tệp có thêm trang *Kiểm tra hợp đồng* khi phiên có giá. Bộ lọc trong bảng hợp đồng chỉ dùng trên màn hình. Nút xuất ở **Chi tiết** áp dụng cho các mã thuộc bộ lọc hai file. Trang *Nguồn* tính tổng theo đúng tập mã xuất.

### Quy tắc tính

- Giờ thường, tăng ca và ngày lễ là ba nhóm tách biệt. Giờ đêm nằm trong ba nhóm trên và chỉ cộng phụ cấp theo giờ. Ví dụ 8 giờ thường, trong đó làm đêm 2 giờ, nhập 8 giờ thường và 2 giờ đêm. Với giá 30.000 đ/giờ và phụ cấp 10.000 đ/giờ, tiền là 260.000 đ.
- Dùng giờ nhà máy nhân đơn giá từng nhóm, cộng phụ cấp đêm rồi làm tròn một lần mỗi mã đến đồng gần nhất, phần lẻ từ 0,5 đ làm tròn lên. Hệ thống chỉ tính trên mã có đúng một dòng mỗi bên. Kiểm tra riêng mã thiếu hoặc trùng trước khi thanh toán.
- Cột giờ lễ và giờ đêm có thể bỏ qua nếu không phát sinh, khi đó tính 0 giờ. Nếu đã chọn cột giờ thì phải điền số cho mọi dòng. Giờ đêm không được lớn hơn tổng ba nhóm.
- **Thành tiền** ở bảng kê là số tiền đề nghị thanh toán. Có thể bỏ cột tiền từng bảng. Nếu bảng kê thiếu cột này thì không có mức lệch thanh toán. Bảng kê có bốn cột giá tùy chọn. Chỉ so đơn giá khi loại giờ tương ứng có phát sinh trên bảng kê. Thiếu giá thì đánh dấu chưa đủ thông tin, không suy ngược giá từ tổng tiền.
- Số tiền đề nghị trừ số tiền tính theo hợp đồng cho ra khoản lệch. Tổng kê cao và tổng kê thấp được tách riêng. Mục **Chi phí** tiếp tục so sánh tiền trên hai file. Đơn giá và kết quả hợp đồng xem ở từng phiên, kể cả trong lịch sử.

### Thử với bốn mã giả

Dùng nhà thầu thử và tháng có hiệu lực. Nhập lần lượt 30000, 45000, 90000 và 10000 vào bốn ô đơn giá. Chọn [bảng công](mau-hop-dong/Bang-cong.xlsx) và [bảng kê](mau-hop-dong/Bang-ke.xlsx). Lưu phiên sẽ tạo lịch sử thật trong doanh nghiệp được chọn. Nếu chỉ muốn xem kết quả, mở [báo cáo đã xuất](mau-hop-dong/Kiem-tra-hop-dong.xlsx).

| Mã | Theo hợp đồng | Đề nghị | Kết quả |
|---|---:|---:|---|
| CT01 | 260.000 | 270.000 | Sai phụ cấp đêm, cao hơn 10.000 |
| CT02 | 390.000 | 385.000 | Đúng giá, thấp hơn 5.000 |
| CT03 | 240.000 | 240.000 | Sai đơn giá thường dù tổng khớp |
| CT04 | 120.000 | 120.000 | Thiếu đơn giá thường |
| Tổng | 1.010.000 | 1.015.000 | Chênh ròng +5.000 đ |

## Phê duyệt và thanh toán

### Phân quyền và thử với hai tài khoản

Trong **Quản trị → Tài khoản**, chọn doanh nghiệp và đặt vai trò khi cấp tài khoản. Để đổi quyền, chọn vai trò ngay cạnh người dùng và xác nhận. Thao tác được ghi vào nhật ký quản trị và yêu cầu đăng nhập lại. Tài khoản khách có từ trước khi nâng cấp vẫn là **Chủ doanh nghiệp**. Rà lại từng tài khoản trước khi dùng thực tế.

| Vai trò | Thao tác được phép trong doanh nghiệp |
| --- | --- |
| Nhân viên đối soát | Nhập bảng, lưu phiên và xác nhận số chốt |
| Trưởng phòng | Yêu cầu điều chỉnh hoặc duyệt và khóa kỳ, duyệt hoặc từ chối đảo thanh toán |
| Kế toán | Đặt hạn thanh toán, ghi nhận từng đợt hoặc tất toán theo chứng từ, đề xuất đảo đợt ghi sai |
| Chủ doanh nghiệp | Quản lý hợp đồng và kiêm nhiệm các bước trên. Không tự duyệt phiên mình lập hoặc xác nhận |
| Admin hệ thống | Quản lý quyền và hỗ trợ hợp đồng. Xem nhật ký từng phiên qua **Đối soát → Xem chi tiết** sau khi nhập lý do. Không duyệt hay ghi nhận thanh toán thay khách |

Bốn vai trò khách đều tra cứu lịch sử, so sánh, xem chi phí và nhật ký trong doanh nghiệp mình. Mỗi phiên chỉ có một người lập. Quy tắc tách người duyệt dựa vào tài khoản lập và xác nhận trên chính phiên đó, kể cả khi được đổi vai trò về sau. Cần cấp tài khoản riêng cho từng người.

1. Với Trial, cấp một tài khoản **Nhân viên đối soát** và một **Chủ doanh nghiệp**. Tài khoản nhân viên thực hiện cả lập và xác nhận để còn một người đủ quyền duyệt. Đăng xuất trước khi chuyển người dùng hoặc dùng hai hồ sơ trình duyệt riêng.
2. Nhân viên chọn **Nhập dữ liệu** và **Đối soát và lưu** với hai tệp thử. Mở **Xem phê duyệt** từ kết quả. Nút **Thử dữ liệu mẫu** không lưu phiên.
3. Ví dụ, nhà máy có 8 giờ thường với giá 30.000 đ/giờ, nhà thầu đề nghị 250.000 đ. Hệ thống gợi ý 240.000 đ nếu đủ căn cứ. Kiểm tra cảnh báo, giải trình chênh lệch và bấm **Xác nhận số chốt**.
4. Chủ doanh nghiệp mở **Phê duyệt**, chọn đúng nhà thầu và tháng, mở **Xem đối soát** để kiểm tra từng dòng. Nếu cần sửa, nhập lý do và chọn **Yêu cầu điều chỉnh**. Nhân viên nộp bản sửa thành phiên mới. Kỳ đã xác nhận chỉ nhận phiên mới sau khi được trả về.
5. Khi thống nhất, chọn **Duyệt và khóa kỳ** (có thể nhập **Hạn thanh toán** ngay lúc duyệt hoặc cập nhật sau tại mục **Công nợ**). Từ thời điểm này hệ thống chặn trả về và nộp phiên mới cho cùng nhà thầu, tháng và doanh nghiệp, đồng thời tạo khoản công nợ phải trả tương ứng. Sau khi trả một phần hoặc trả đủ ngoài ứng dụng, kế toán hoặc chủ doanh nghiệp vào **Công nợ** để ghi nhận từng đợt thanh toán kèm mã chứng từ, ngày thanh toán thực tế và ghi chú (hoặc tất toán phần còn lại trực tiếp từ **Phê duyệt**). Khi tổng các đợt bằng số đã duyệt, trạng thái tự chuyển sang **Đã thanh toán**. Chưa hỗ trợ hoàn tiền hay chuyển khoản ngân hàng.

### Quản lý công nợ nhà thầu

- Mở mục **Công nợ** (khách xem trong doanh nghiệp mình; admin chọn doanh nghiệp trước). Hệ thống chỉ tổng hợp các kỳ đã duyệt và khóa kỳ, hiển thị bốn chỉ tiêu: **Tổng tiền phải trả**, **Đã thanh toán**, **Còn phải trả** và **Công nợ quá hạn**.
- **Hạn thanh toán và quá hạn**: Kỳ chưa trả đủ có hạn thanh toán nhỏ hơn ngày hiện tại theo giờ Việt Nam (`Asia/Ho_Chi_Minh`) được tính là **Quá hạn** cùng số ngày quá hạn. Hạn bằng ngày hiện tại là **Đến hạn hôm nay**, trong vòng 7 ngày tới là **Sắp đến hạn**, chưa có hạn là **Chưa đặt hạn**. Chủ doanh nghiệp, Trưởng phòng và Kế toán có thể đặt hoặc cập nhật hạn thanh toán trước khi tất toán.
- Chủ doanh nghiệp và kế toán ghi nhận **từng đợt thanh toán** theo số tiền nguyên đồng dương, tối đa bằng số dư. Có thể nhập `500000` hoặc `500.000`. Ngày đã trả phải từ 01/01/2000 đến hôm nay theo giờ Việt Nam. Nếu bỏ qua ngày trong API, máy chủ dùng ngày hiện tại ở Việt Nam.
- Khi đổi bộ lọc nhà thầu, tình trạng hoặc từ khóa, nếu kỳ đã chọn không còn trong danh sách, hệ thống đóng phần chi tiết và biểu mẫu thanh toán. Chọn lại một kỳ trong danh sách để tiếp tục.
- Mỗi đợt cần **mã chứng từ** dài 1–80 ký tự. Khi so mã, hệ thống bỏ khoảng trắng ở hai đầu, chuẩn hóa Unicode và bỏ qua khác biệt hoa thường. Nếu đợt 1 dùng `UNC-001` và còn hiệu lực, cả **Công nợ** và **Phê duyệt** đều từ chối `unc-001` ở đợt sau của cùng khoản công nợ. Có thể dùng lại mã sau khi duyệt đảo đợt 1 hoặc dùng cho khoản khác.
- Nếu một người khác vừa ghi thêm đợt, hãy bấm **Tải lại** và đối chiếu số còn phải trả trước khi xác nhận lần nữa. Yêu cầu bị từ chối giữ nguyên số dư và lịch sử.
- **Xuất báo cáo công nợ Excel**: File `.xlsx` gồm 4 trang tính (*Tổng quan công nợ*, *Tổng hợp nhà thầu*, *Chi tiết công nợ*, *Lịch sử thanh toán*). Khách có thể xuất toàn bộ hoặc theo bộ lọc đang xem. Admin mặc định chỉ thấy số tổng hợp (không hiện mã chứng từ, ghi chú hay email người ghi nhận); khi mở chi tiết đợt trả hoặc xuất Excel, admin phải nhập lý do 5–300 ký tự để ghi vào **Nhật ký** trước khi trả dữ liệu.
- **API công nợ**: Khách dùng `GET /api/v1/payables` (thêm `?includePayments=true` khi xuất), `GET /api/v1/payables/{runId}`, `POST /api/v1/payables/{runId}/due-date` và `POST /api/v1/payables/{runId}/payments`. Admin dùng `GET /api/v1/admin/companies/{id}/payables`, `POST /api/v1/admin/companies/{id}/payables/{runId}` và `POST /api/v1/admin/companies/{id}/payables/export` (hai POST yêu cầu `reason`).

### Nhắc hạn qua email

1. Trước khi chạy API mới, sao lưu và thử khôi phục, rồi áp dụng migration `20261218060943_PayableReminders`. Migration bổ sung bốn cột vào `Users`. Tất cả tài khoản bắt đầu với nhắc hạn tắt. Ở local, dùng `otp.bat` để cấu hình Gmail. Xem [cấu hình lịch Vercel](vercel.md#lịch-nhắc-hạn-công-nợ) khi chạy trên Cloud.
2. Đăng nhập bằng Chủ doanh nghiệp, Trưởng phòng hoặc Kế toán. Vào **Công nợ → Nhắc hạn qua email** và kiểm tra địa chỉ nhận cùng số kỳ dự kiến. Bấm **Bật nhắc hạn** hoặc **Tắt nhắc hạn**. Không cần nhập mật khẩu ứng dụng Gmail ở giao diện này. Mỗi tài khoản chỉ thay đổi cài đặt của mình. Không gửi cho Admin hoặc Nhân viên đối soát.
3. Lịch dùng giờ Việt Nam. Ở local, tiến trình API kiểm tra lịch trong khung 8–9 giờ sáng. Máy tắt hoặc API không chạy cả khung giờ đó sẽ bỏ qua ngày đó. Trên Vercel, lịch chạy độc lập với máy cá nhân. Mỗi môi trường dùng dữ liệu và cài đặt riêng.
4. Xem trước tính trên toàn bộ doanh nghiệp, độc lập với bộ lọc đang mở. Chỉ đếm kỳ có hạn và còn số dư, kể cả khoản đã trả một phần hoặc được mở lại sau duyệt đảo. Ba nhóm gồm quá hạn, đến hạn hôm nay và ngày mai đến hết ngày thứ 7. Thư không chứa tên nhà thầu, tiền, chứng từ hay tệp đính kèm. Hệ thống bỏ qua doanh nghiệp đã hết quyền truy cập, tài khoản hoặc doanh nghiệp bị khóa, người chưa đổi mật khẩu tạm và người không còn đúng vai trò.
5. Bấm **Tải lại** để xem lần gửi thành công gần nhất hoặc cảnh báo lỗi. Thành công nghĩa là SMTP đã nhận thư. Nếu gửi lỗi hoặc bị gián đoạn khi chưa xác nhận được kết quả, hệ thống không tự thử lại trong cùng ngày để tránh gửi trùng. Kiểm tra Gmail và lịch trước lần chạy kế tiếp.
6. Nếu mất kết nối sau khi bấm bật hoặc tắt, máy chủ có thể đã lưu thay đổi. Bấm **Tải lại** để xác nhận trạng thái. Trong lúc chờ, giao diện ẩn trạng thái và nút thay đổi. Khi Gmail gặp sự cố, người đang nhận vẫn có thể tắt nhắc hạn.

API `GET /api/v1/payables/reminders` trả cài đặt và số kỳ dự kiến. `POST` cùng đường dẫn nhận duy nhất trường boolean `enabled`. Máy chủ lấy danh tính từ phiên đăng nhập. Không có API nhập địa chỉ khác hoặc gửi thử cho khách. `npm.cmd run test:api` dùng database tạm và SMTP giả để thử tám lượt chạy đồng thời, đổi quyền, cấp lại mật khẩu, hết hạn gói, đổi hạn thanh toán, đảo thanh toán và chuyển ngày. Bài thử còn kiểm tra máy chủ thư từ chối hoặc đóng kết nối ngay sau khi nhận nội dung.

### Đảo đợt thanh toán ghi sai

1. Kế toán hoặc Chủ doanh nghiệp vào **Công nợ**, mở lịch sử của kỳ cần sửa và chọn **Yêu cầu hủy/đảo đợt này**. Nhập lý do 5–300 ký tự. Mỗi đợt chỉ được đảo toàn bộ một lần, kể cả khi đã tất toán. Không được đảo một bút toán đảo.
2. Mỗi kỳ chỉ có một yêu cầu chờ duyệt. Trong lúc chờ, hệ thống chặn ghi thêm đợt và tất toán kỳ đó trên cả **Công nợ** và **Phê duyệt**. Chỉ người đề xuất được **Rút lại yêu cầu**.
3. Trưởng phòng hoặc Chủ doanh nghiệp chọn bộ lọc **Chờ duyệt đảo**, kiểm tra chứng từ và bấm **Duyệt đảo** hoặc **Từ chối đảo**. Người quyết định phải khác cả người đề xuất và người ghi đợt gốc, xét theo mã tài khoản kể cả khi đã đổi vai trò. Từ chối cần lý do 5–300 ký tự. Rút lại hoặc từ chối đều giữ nguyên số dư.
4. Khi duyệt, hệ thống giữ nguyên đợt gốc và ghi thêm một bút toán âm tham chiếu đợt đó. Nếu khoản đã tất toán, nhật ký phê duyệt giữ bước **Đã thanh toán** và thêm bước **Đã duyệt**. Hệ thống tính lại số đã trả, số còn phải trả và tình trạng quá hạn. Số chốt và kỳ đối soát vẫn khóa.
5. Đổi bộ lọc về **Tất cả kỳ công nợ** để xem lại lịch sử và **Nhật ký yêu cầu hủy/đảo**. Trong Excel, trang *Lịch sử thanh toán* ghi rõ đợt gốc đã đảo, bút toán âm, người đề xuất, người duyệt và ghi chú. Cộng cả dòng gốc lẫn dòng âm để đối chiếu với tổng đã thanh toán.

Ví dụ, kỳ 570.000 đ đã trả 250.000 đ và 320.000 đ. Sau khi duyệt đảo đợt đầu, đợt 3 ghi −250.000 đ. Số đã trả còn 320.000 đ. Kế toán ghi lại 200.000 đ với mã chứng từ cũ và tất toán 50.000 đ bằng mã khác. Tổng năm dòng lịch sử bằng 570.000 đ.

API khách dùng `POST /api/v1/payables/{runId}/reversals` với `targetSequence` và `reason`. Gửi `POST /api/v1/payables/{runId}/reversals/{reversalId}/decide` với `action` là `approve`, `reject` hoặc `cancel`. Trường `note` bắt buộc khi từ chối. Chi tiết công nợ trả các bút toán trong `payments` và lịch sử yêu cầu trong `reversals`.

### Căn cứ, lưu trữ và tra soát

- **Phê duyệt** liệt kê phiên mới nhất của từng nhà thầu theo tháng. **Lịch sử** cho mở lại trạng thái của cả phiên đã bị thay thế. Phiên cũ thiếu nhật ký người lập được giữ để tra cứu. Cần nộp lại hai bảng thành phiên mới nếu muốn duyệt.
- Tiền đề nghị cộng tất cả dòng kê nếu có đủ cột tiền. Giá hợp đồng lấy theo bộ giá gắn với phiên lúc lưu. Không gợi ý tổng theo hợp đồng khi thiếu hợp đồng hoặc có mã trùng, thiếu một bên. Khác với bảng kiểm tra hợp đồng chỉ cộng các mã đủ điều kiện.
- Số chốt là số đồng nguyên dương, tối đa 22 chữ số. Nhập 240000 hoặc 240.000. Cần giải trình 5–300 ký tự nếu đổi số gợi ý, có sai khác từng dòng, thiếu giá, thiếu tiền hay thiếu căn cứ. Trả về luôn cần lý do. Mã chứng từ dài 1–80 ký tự, nhật ký lưu thời điểm ghi nhận theo giờ máy chủ và hiển thị theo giờ Việt Nam. Tránh ghi thông tin cá nhân của lao động hoặc bí mật vào ghi chú.
- API khách dùng `GET` và `POST /api/v1/reconciliations/{runId}/approval`. Khi ghi, gửi trạng thái đang xem trong `from` và thao tác trong `action`. Dùng `confirm` với `amount` dạng chuỗi chữ số, `return` để trả về, `approve` với `dueDate` tùy chọn, hoặc `pay` với `reference` và `expectedSequence` để tất toán.
- Khi ghi một đợt qua `POST /api/v1/payables/{runId}/payments` hoặc tất toán qua `pay`, gửi `expectedSequence` bằng `ledgerCount` tại thời điểm xem số dư. Trường này đếm mọi dòng lịch sử, gồm cả bút toán đảo. Sau hai đợt trả và một lần đảo, `ledgerCount` là 3 còn `paymentCount` chỉ đếm 1 đợt còn hiệu lực. Lần đầu dùng 0. Nếu bỏ qua `expectedSequence` khi gọi `pay`, máy chủ dùng 0 và chỉ cho tất toán khi lịch sử còn trống.

| Phản hồi | Cách xử lý |
| --- | --- |
| `409 stale_sequence` | Tải lại danh sách, kiểm tra số dư và yêu cầu người dùng xác nhận lại. Không tự gửi lại |
| `409 duplicate_reference` | Đối chiếu chứng từ với các đợt còn hiệu lực của đúng khoản công nợ |
| `409 pending_reversal` | Xử lý yêu cầu đang chờ duyệt trong **Công nợ**, tải lại và đối chiếu số dư |
| `409 already_reversed` hoặc `409 already_resolved` | Tải lại lịch sử để xem đợt đã đảo hoặc quyết định đã ghi |
| `400 future_paid_date` | Kiểm tra ngày thanh toán thực tế. Dùng hạn thanh toán để ghi ngày dự kiến |

- Đổi vai trò qua `POST /api/v1/admin/users/{id}/work-role`. Chỉ admin được cấp một trong bốn giá trị `Owner`, `Reconciler`, `Manager`, `Accountant` trong `workRole`. Trường `role` cũ phân biệt khách với admin. Quyền nghiệp vụ của khách dựa trên `workRole`.

## Chi phí theo tháng

1. Mở **Chi phí**. Admin chọn doanh nghiệp, khách chỉ thấy doanh nghiệp của mình. Nếu chưa có dữ liệu, cần một phiên đã lưu ở **Nhập dữ liệu**. Nút **Thử dữ liệu mẫu** không ghi vào lịch sử.
2. Chọn nhà thầu, khoảng 3, 6 hoặc 12 tháng và tháng kết thúc. Mặc định biểu đồ hiển thị 6 tháng đến kỳ mới nhất có trong lịch sử. Nhấn một tháng để đổi các số tổng hợp, cảnh báo và xếp hạng. Dấu chấm cam báo tháng có ít nhất một nhà thầu vượt ngưỡng.
3. Nhập số đồng nguyên vào **Ngưỡng mỗi nhà thầu**. Có thể nhập **100000** hoặc **100.000**. Ngưỡng mặc định 0 đ. Trang chỉ cảnh báo khi phần kê cao của riêng một nhà thầu trong tháng lớn hơn ngưỡng. Chọn **Chỉ hiện vượt ngưỡng** để thu gọn bảng. Cảnh báo hiện trên màn hình, không gửi tin nhắn. Ngưỡng được nhớ theo doanh nghiệp trong lần mở trang và đặt lại khi tải lại trang hoặc đăng xuất.
4. Chọn **Xem #** ở một nhà thầu để mở đúng phiên đã tính. Admin cần nhập lý do trước khi xem từng dòng, kể cả với doanh nghiệp bị khóa. Thao tác mở chi tiết được ghi vào **Nhật ký**.

**Cách tính**

- Mỗi nhà thầu trong mỗi tháng chỉ góp phiên có số cao nhất, kể cả nhà thầu đã ngừng sử dụng. Chỉ cộng tiền của mã ghép đúng một dòng mỗi bên và đủ tiền. Nếu phiên mới nhất chỉ đối chiếu giờ, màn hình hiển thị dấu gạch ngang và không dùng lại số tiền phiên cũ.
- Xếp hạng theo tổng phần kê cao hơn của từng mã. Chênh ròng bằng tổng tiền kê trừ tổng tiền công. Ví dụ một mã kê cao 100.000 đ, một mã kê thấp 80.000 đ thì phần kê cao là 100.000 đ, chênh ròng là +20.000 đ. Với ngưỡng 100.000 đ sẽ không có cảnh báo, hạ xuống 99.999 đ sẽ có. Cảnh báo là dấu hiệu cần kiểm tra, chưa phải kết luận về số tiền phải trả.

**Tự thử** với [bộ Excel hai phiên](#so-sánh-hai-phiên-bản) dưới đây. Sau khi lưu V1 rồi V2 cùng nhà thầu và tháng, chỉ V2 được tính. Phần kê cao và chênh ròng cùng bằng 100.000 đ. Cột phiên mới nhất phải dẫn đến V2 nếu đây là hai lần lưu đầu tiên.

## So sánh hai phiên bản

1. Khách mở **Lịch sử**. Admin vào **Đối soát** và chọn doanh nghiệp. Ở một nhà thầu có từ hai lần lưu trong cùng tháng, nhấn **So sánh**.
2. Chọn **Phiên trước** và **Phiên sau**, có thể bỏ qua các phiên giữa. Hệ thống so theo số phiên. Nếu chọn dòng đầu tiên theo thời gian, ứng dụng gợi ý hai phiên đầu. Các dòng khác mặc định so với lần lưu ngay trước đó.
3. Admin nhập lý do từ 5 đến 300 ký tự. Khi mở so sánh, hệ thống ghi lý do cho từng phiên. Khi yêu cầu xuất, hệ thống dùng lại lý do đó và ghi thêm hai dòng nhật ký. Quy tắc áp dụng cả khi khóa doanh nghiệp. Khách chỉ được mở lịch sử của doanh nghiệp mình trong thời gian còn quyền.
4. Lọc theo **Bảng công**, **Bảng kê**, loại thay đổi hoặc tìm mã nhân viên. Nhấn vào mã để xem giờ, OT, tiền và số dòng nguồn của cả hai phiên. Một mã có thể thay đổi ở cả hai bảng nhưng chỉ tính một lần trong tổng số mã thay đổi.
5. Chọn **Xuất Excel chênh lệch**. File có năm trang tính gồm tổng quan, mã thay đổi, thay đổi riêng từng bảng và dòng nguồn của các mã thay đổi. Các bộ lọc chỉ áp dụng cho màn hình. File xuất luôn bao gồm toàn bộ thay đổi của cặp phiên đã chọn.

**Cách đọc kết quả**

- So sánh từng nguồn theo mã nhân viên, giữ nguyên hoa thường và số 0 đầu. Đổi thứ tự hay số dòng không làm phát sinh thay đổi. Nếu mã trùng, so số lượng và nội dung các dòng nhưng không tự ghép từng dòng để tính tiền.
- Phiên sau có thêm mã hoặc thiếu hẳn một mã được ghi là **Thêm mã** hoặc **Bỏ mã**. Mã còn tồn tại ở ít nhất một nguồn trong cả hai phiên được ghi là **Điều chỉnh** khi nội dung thay đổi.
- Mức thay đổi bằng số liệu phiên sau trừ phiên trước. Chênh ròng mỗi phiên tính tiền kê trừ tiền công trên mã ghép 1–1 có tiền. Khi có mã bắt đầu hoặc ngừng đủ điều kiện, màn hình chỉ rõ số mã này. Chênh ròng tổng có thể bao gồm khác biệt chưa thể tính ở cấp từng mã.
- Dấu gạch ngang trên web hoặc ô trống trong cột tiền Excel biểu thị thiếu dữ liệu hoặc không thể so trực tiếp. Không mặc định tiền thiếu là 0. Tổng vượt 15 chữ số lưu dạng văn bản trong Excel để bảo toàn số nguyên.

**Thử với dữ liệu giả**

Mở [báo cáo mẫu](mau-so-sanh/So-sanh-V1-V2.xlsx) để xem ngay. Để tự thử, dùng doanh nghiệp thử và cùng một nhà thầu, cùng tháng cho cả hai lần lưu. Mỗi lần bấm **Đối soát và lưu** tạo một phiên trong database. Nút **Thử dữ liệu mẫu** không tạo lịch sử.

| Lần lưu | Bảng công | Bảng kê | Chênh ròng |
|---|---|---|---:|
| 1 | [V1 công](mau-so-sanh/V1-Bang-cong.xlsx) | [V1 kê](mau-so-sanh/V1-Bang-ke.xlsx) | −30.000 đ |
| 2 | [V2 công](mau-so-sanh/V2-Bang-cong.xlsx) | [V2 kê](mau-so-sanh/V2-Bang-ke.xlsx) | +100.000 đ |

Kết quả mong đợi là 6 mã thay đổi, trong đó 2 mã đổi bảng công và 4 mã đổi bảng kê. Chênh ròng tăng 130.000 đ. Đây là mức thay đổi của kết quả đối soát, chưa phải khoản tiết kiệm hay thiệt hại.

## Thử đối soát

1. Sau khi đăng nhập bằng Chủ doanh nghiệp hoặc Nhân viên đối soát, chọn **Nhập dữ liệu → Thử dữ liệu mẫu**. Kết quả gồm 7 mã, 2 khớp, 2 lệch, 1 trùng, 1 thiếu bảng công và 1 thiếu bảng kê. Chênh lệch ròng của 4 mã ghép được là âm 30.000 đồng.
2. Nhấn **Tải mẫu** ở từng thẻ, chọn lại hai file vừa tải và kiểm tra các cột. Chọn nhà thầu thử, chọn kỳ và nhấn **Đối soát và lưu** để so với kết quả bước 1. Thao tác này tạo phiên thật trong doanh nghiệp được chọn.
3. Lọc **Trùng mã**. NV005 xuất hiện ở dòng 6 và 7 của bảng kê. **Xuất tất cả** luôn xuất đầy đủ 7 mã, kể cả khi đang lọc.
4. Đổi một mã thành ô trống trong bản sao file rồi nhập lại. Ứng dụng cần báo đúng dòng lỗi và không hiển thị kết quả cũ.

## Giới hạn

- Dùng file mẫu hoặc file thử đáng tin cậy đã ẩn danh. Mỗi file .xlsx tối đa 5 MB, sheet đầu tối đa 10.000 dòng dữ liệu và 80 cột. Dòng 1 chứa tiêu đề. Chưa kiểm tra tải lớn hay file độc hại.
- Hai file phải thuộc cùng nhà thầu và kỳ. Mã là văn bản, phân biệt hoa thường và bỏ khoảng trắng hai đầu. Dùng một dòng tổng hợp mỗi mã. Dán giá trị, bỏ dòng tổng cộng. Giờ không âm, tối đa 2 số lẻ và dưới 10.000. Tiền nguyên đồng không âm tối đa 12 chữ số, không phân nhóm hàng nghìn.
- Hợp đồng áp dụng theo tháng, chưa chia đơn giá theo ngày hoặc theo vị trí lao động. Hệ thống dựa trên số giờ và nhóm giờ đã tổng hợp trong Excel. Người dùng kiểm tra cách phân loại giờ và kỳ trước khi lưu. Cảnh báo là căn cứ để đối chiếu.
- File xuất lưu trên máy người dùng. Thư mục dist cần có API được chuyển tiếp cùng origin để đăng nhập. Mở file HTML trực tiếp sẽ không chạy được tính năng này.

## Kiểm tra

Chạy `npm.cmd test` và `npm.cmd run build` trong thư mục VendorCheck. Thư mục dist chứa bản build tĩnh.

## Kết quả và chi tiết

Chọn nhà thầu và kỳ đối soát trước khi lưu. Ứng dụng cảnh báo khi nhận ra dấu hiệu lệch kỳ. Người lập vẫn cần đối chiếu tháng. Chọn một loại trên **Kết quả** để lọc **Chi tiết**. Nhấn mã nhân viên để mở các dòng nguồn. Với dữ liệu mẫu, kê cao hơn 150.000 đ và kê thấp hơn 180.000 đ. Chọn Trùng mã và mở NV005 để xem cả hai dòng bảng kê.

Xuất tất cả lấy cả kỳ. Xuất theo bộ lọc lấy mọi trang thỏa điều kiện. Sheet Nguồn tổng hợp theo phạm vi xuất và lưu tổng tiền dạng văn bản để giữ độ chính xác. Sheet Dòng gốc chứa các giá trị đã chuẩn hóa của các cột đã ghép. Khi thay một file mẫu tích hợp bằng file ngoài, ứng dụng bỏ cả hai file mẫu để tránh ghép lẫn. Nếu có nhiều cột cùng nghĩa, kiểm tra và chọn thủ công. Không dùng một cột OT theo hệ số thay cho tổng OT.
