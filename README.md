# VendorCheck

**Đối soát chi phí lao động thuê ngoài theo nhà thầu và tháng** · Dự án cá nhân của Le Van Tuc

Cuối tháng, bộ phận đối soát nhận bảng kê thanh toán của nhà thầu và bảng công từ nhà máy. VendorCheck ghép hai bảng theo mã nhân viên, tính lại tiền theo hợp đồng và ghi nhận ai đã xác nhận, duyệt và thanh toán từng kỳ.

Nếu một nhà thầu kê cao 10.000 đ cho người thứ nhất và kê thấp 5.000 đ cho người thứ hai, tổng lệch chỉ còn 5.000 đ. VendorCheck hiển thị riêng hai khoản để người kiểm tra biết cần mở dòng nào và yêu cầu nhà thầu giải thích điều gì.

[Thử bằng Excel mẫu](#thử-một-kỳ-với-bốn-mã-nhân-viên) · [Cài trên Windows](#cài-trên-windows) · [Vận hành và API](docs/van-hanh.md) · [Vercel Cloud](docs/vercel.md) · [OTP](docs/otp.md) · [HTTPS](docs/https.md) · [Sao lưu](docs/backup.md)

> VendorCheck chạy cục bộ trên Windows hoặc trên Vercel với Neon Postgres. Dùng dữ liệu giả hoặc đã ẩn danh khi thử. Kế toán ghi nhận khoản đã trả bên ngoài ứng dụng. VendorCheck chưa chuyển tiền qua ngân hàng.

## Trang giới thiệu và dùng thử

Khách chưa đăng nhập mở trang chủ để xem video, chọn từng mã trong kỳ mẫu hoặc đăng ký tư vấn. [Đăng nhập](https://vendorcheck-theta.vercel.app/#dang-nhap) vẫn dùng tài khoản Admin cấp và OTP. Khách đã có phiên hợp lệ vào thẳng khu vực làm việc.

**Khách tiềm năng** trong Admin cho phép lọc nguồn, đánh dấu đã liên hệ, duyệt Trial 14 ngày, đóng hoặc xóa yêu cầu. Bấm duyệt sau khi đã xác minh đúng người đại diện. Xem [quy trình xử lý](docs/van-hanh.md#khách-tiềm-năng) và [bộ nội dung giới thiệu](docs/marketing/README.md).

## Một kỳ đối soát diễn ra thế nào?

```mermaid
flowchart TD
    A["Admin tạo doanh nghiệp, tài khoản và nhà thầu"] --> B["Chủ doanh nghiệp thiết lập đơn giá theo tháng"]
    B --> C["Nhân viên chọn nhà thầu và kỳ, nhập hai tệp Excel"]
    C --> D["Lưu phiên mới · Chờ kiểm tra"]
    D --> E["Kiểm tra từng dòng, giải trình và xác nhận số chốt"]
    D --> R["Yêu cầu điều chỉnh kèm lý do"]
    E --> R
    R --> C
    E --> F["Người khác duyệt, đặt hạn và khóa kỳ"]
    F --> G["Quản lý công nợ · Trả từng phần hoặc tất toán, theo dõi quá hạn, xuất Excel"]
```

### Ai làm gì?

| Vai trò | Thao tác chính | Điểm kiểm soát |
| --- | --- | --- |
| Admin hệ thống | Tạo doanh nghiệp, cấp tài khoản, đổi vai trò, quản lý gói, nhà thầu và hỗ trợ hợp đồng | Xem chi tiết cần lý do và nhật ký. Không duyệt hoặc thanh toán thay khách |
| Chủ doanh nghiệp | Thiết lập hợp đồng và kiêm nhiệm các bước nghiệp vụ | Không tự duyệt phiên mình lập hoặc xác nhận |
| Nhân viên đối soát | Nhập bảng, tra chênh lệch, lưu phiên và xác nhận số chốt | Chỉ xử lý phiên mới nhất cùng nhà thầu và kỳ |
| Trưởng phòng | Kiểm tra căn cứ, trả về hoặc duyệt, đặt hạn thanh toán, xử lý yêu cầu đảo | Duyệt đối soát sẽ khóa kỳ và tạo khoản công nợ phải trả |
| Kế toán | Theo dõi công nợ, đặt hạn, ghi nhận thanh toán và đề xuất đảo đợt ghi sai | Bắt buộc mã chứng từ, chặn trả vượt số dư và chặn ghi trùng |

Bốn vai trò khách có thể xem lịch sử và chi phí trong doanh nghiệp của mình. Với gói Trial, dùng hai tài khoản riêng. Nhân viên vừa lập vừa xác nhận, chủ doanh nghiệp duyệt rồi ghi nhận thanh toán. Với gói Basic có thể tách thành bốn người.

### 1. Cấp tài khoản và đăng nhập

1. Admin mở **Doanh nghiệp**, chọn gói và hạn dùng. Trong **Tài khoản**, chọn đúng doanh nghiệp, nhập email duy nhất, số điện thoại và vai trò. Mật khẩu tạm hiển thị một lần. Chuyển mật khẩu cho người nhận qua kênh riêng.
2. Khách nhập email và mật khẩu tạm, đặt mật khẩu mới dài 15–128 ký tự rồi chọn kênh OTP đã cấu hình. Nhập mã 6 chữ số trong 5 phút. Mật khẩu mới chỉ được lưu sau khi xác minh thành công.
3. Admin thêm mã và tên tại **Nhà thầu**. Chủ doanh nghiệp vào **Hợp đồng**, chọn nhà thầu, mã hợp đồng, tháng bắt đầu, tháng kết thúc và bốn đơn giá.

Khách cần cấp tài khoản có thể chọn **Liên hệ quản trị viên** trên màn hình đăng nhập để soạn thư trong Gmail. Chọn địa chỉ email ngay bên dưới để dùng ứng dụng thư mặc định. Hai liên kết chỉ điền sẵn người nhận và tiêu đề. Khách tự viết nội dung và bấm gửi. Không gửi mật khẩu, mã OTP hoặc bảng công qua email hỗ trợ.

Khách không tự đăng ký. Khóa một tài khoản, thay số nhận OTP hoặc đổi quyền sẽ làm mất hiệu lực phiên liên quan. Khóa doanh nghiệp chặn toàn bộ tài khoản khách. Khi chỉ hết hạn, Chủ doanh nghiệp qua OTP được vào riêng trang gia hạn.

### Mua và gia hạn gói

- **Admin** mở **Gói dịch vụ** → **Đặt giá** hoặc **Sửa** ở từng kỳ 1, 3, 6, 12 tháng của Basic và Pro. Nhập tổng giá VND của kỳ. Trial miễn phí. Các kỳ chưa đặt giá đều đóng. Xem [thiết lập SePay](docs/vercel.md#thanh-toán-gói-qua-sepay) trước khi mở bán.
- **Chủ doanh nghiệp** vào **Gói dịch vụ**, chọn kỳ, kiểm tra giá và hạn dự kiến, xác nhận tạo đơn rồi quét VietQR. Giữ nguyên số tiền và nội dung. Máy chủ xác nhận tiền vào qua webhook. Theo dõi kết quả trong **Lịch sử đơn hàng**.
- Khi chờ thanh toán, trang tự cập nhật ngay sau xác nhận từ máy chủ. Nếu thiếu webhook, có thể bật [đối soát dự phòng qua SePay API v2](docs/vercel.md#đối-soát-qua-sepay-api-v2) bằng token riêng phía máy chủ.
- Khi Basic còn hạn, chọn **Nâng cấp lên Pro** và thanh toán đủ giá Pro của kỳ đã chọn. Pro có hiệu lực ngay khi hệ thống xác nhận thanh toán. Toàn bộ thời gian Basic còn lại chuyển thành thời gian dùng Pro và được cộng thêm kỳ vừa mua.
- Mua từ Trial cũng giữ số ngày còn lại. Khách có thể tự gia hạn cùng gói. Để chuyển xuống Basic khi Pro còn hạn, chọn **Liên hệ quản trị viên**. Khi hết hạn, có thể chọn lại Basic hoặc Pro. Xem [cách tính hạn và xử lý khoản cần đối chiếu](docs/van-hanh.md#mua-gói-và-đối-chiếu-sepay).

### Tổng quan công việc

Sau khi đăng nhập, khách hàng thấy **Tổng quan** theo vai trò. Chọn một ô để lọc danh sách, chọn từng dòng để mở đúng phiên trong **Phê duyệt** hoặc **Công nợ**. Chỉ phiên mới nhất của mỗi nhà thầu trong từng tháng được tính. Một kỳ có thể thuộc nhiều nhóm.

| Vai trò | Các nhóm trên Tổng quan |
| --- | --- |
| Chủ doanh nghiệp | Chờ kiểm tra, chờ bạn duyệt, đã quá hạn, chưa đặt hạn |
| Nhân viên đối soát | Chờ kiểm tra, cần điều chỉnh, đang chờ duyệt, tất cả các kỳ |
| Trưởng phòng | Chờ bạn duyệt, chờ duyệt đảo, đã quá hạn, chưa đặt hạn |
| Kế toán | Còn phải trả, đã quá hạn, đến hạn từ hôm nay đến 7 ngày tới, chưa đặt hạn |

**Chờ bạn duyệt** loại các kỳ do chính người xem lập hoặc xác nhận. **Chưa đặt hạn** chỉ đếm khoản đã duyệt còn dư. Nếu bỏ trống hạn lúc duyệt, hệ thống cảnh báo và cho phép tiếp tục. Chọn **Chưa đặt hạn** rồi chọn khoản cần cập nhật. Hạn mới sẽ được xét từ lần nhắc tiếp theo nếu người dùng đã đăng ký.

Admin mở thẳng **Doanh nghiệp**. Trên máy tính, chọn mục ở thanh bên trái. Trên điện thoại, dùng thanh dưới cùng hoặc **Menu** để xem tài khoản và tất cả mục được phép truy cập.

### 2. Nhập hai bảng và kiểm tra

1. Chọn **Nhập dữ liệu**, nhà thầu và tháng. Kiểm tra lại tháng khi hệ thống cảnh báo tên tệp, tên trang tính hoặc cột kỳ không khớp.
2. Tải lên **Bảng công nhà máy** và **Bảng kê nhà thầu**. Kiểm tra các cột được ghép, nhất là mã có số 0 ở đầu, giờ tăng ca và đơn giá. Bấm **Đối soát và lưu**.
3. Ở **Kết quả**, chọn nhóm khớp, lệch, mã trùng hoặc mã thiếu. Trong **Chi tiết**, nhấn mã nhân viên để tra lại dòng của từng nguồn. Có thể xuất cả kỳ hoặc các mã đang lọc.
4. Nếu mạng bị ngắt khi lưu, kiểm tra **Lịch sử** trước khi gửi lại. Nếu kỳ đã có phiên mới kể từ lúc mở màn hình nhập, hệ thống chặn lần lưu từ dữ liệu cũ. Mở lại **Nhập dữ liệu** để cập nhật và kiểm tra trước khi chủ động lập phiên tiếp theo.
5. Nếu chưa có giá hiệu lực, vẫn đối chiếu được hai tệp. Kết quả theo hợp đồng để trống và có cảnh báo. Khi sửa giá, các phiên đã lưu tiếp tục dùng bộ giá gắn với phiên đó.

**Quy ước Excel**

- Mỗi tệp `.xlsx` tối đa 5 MB. Trang tính đầu tiên có tiêu đề ở dòng 1, tối đa 10.000 dòng dữ liệu và 80 cột. Dùng một dòng tổng hợp cho mỗi nhân viên trong tháng.
- Mã nhân viên là văn bản, phân biệt hoa thường và bỏ khoảng trắng hai đầu. Mã trùng được đánh dấu trước mã thiếu. Hệ thống không tự chọn một trong các dòng trùng để tính tiền.
- Giờ thường, tăng ca và lễ là các nhóm giờ chính. Giờ đêm nằm trong các nhóm đó và hưởng phụ cấp. Ví dụ làm 8 giờ thường, trong đó có 2 giờ đêm, nhập 8 giờ thường và 2 giờ đêm.
- Chênh tiền hai tệp bằng **tiền kê trừ tiền công**. Chỉ cộng các mã có đúng một dòng mỗi bên và đủ tiền. Giá trị thiếu hiển thị trống hoặc dấu gạch ngang.

### 3. Xác nhận, duyệt và ghi nhận thanh toán

Từ kết quả đã lưu, chọn **Xem phê duyệt**. Đối chiếu tiền nhà thầu đề nghị, số theo hợp đồng và số chốt.

| Trạng thái | Bước tiếp theo |
| --- | --- |
| Chờ kiểm tra | Nhân viên nhập số chốt nguyên dương. Khi có cảnh báo, thiếu căn cứ hoặc đổi số gợi ý, nhập giải trình 5–300 ký tự |
| Yêu cầu điều chỉnh | Đọc lý do, sửa tệp và lưu thành phiên mới. Phiên trước vẫn có trong lịch sử |
| Đã xác nhận | Người đủ quyền khác kiểm tra, yêu cầu điều chỉnh hoặc bấm **Duyệt và khóa kỳ** (có thể đặt hạn thanh toán) |
| Đã duyệt | Kỳ đã khóa và tạo khoản công nợ. Đặt/cập nhật hạn thanh toán, ghi nhận thanh toán từng phần hoặc tất toán |
| Đã thanh toán | Tra cứu số tiền, các đợt thanh toán, chứng từ, người thao tác, thời gian và ghi chú trong nhật ký |

Hệ thống chặn tự duyệt kể cả khi người lập vừa đổi vai trò. Mục **Công nợ** tổng hợp tổng tiền phải trả, đã thanh toán, còn phải trả, công nợ quá hạn (so hạn thanh toán với ngày hiện tại theo giờ Việt Nam), cho phép ghi nhận nhiều đợt thanh toán kèm mã chứng từ và xuất báo cáo công nợ Excel 4 trang tính. Chưa hỗ trợ hoàn tiền, mở lại kỳ đã duyệt hay chuyển khoản ngân hàng. Phiên cũ thiếu nhật ký người lập chỉ dùng để tra cứu.

**Khi ghi nhận thanh toán**

- Nhập ngày đã trả theo giờ Việt Nam, từ hôm nay trở về trước. Hạn thanh toán có thể ở tương lai.
- Mã chứng từ phải duy nhất trong các đợt còn hiệu lực của cùng khoản công nợ. `PC-01` và `pc-01` được xem là cùng mã. Có thể dùng lại mã ở khoản khác hoặc sau khi đợt gốc đã được duyệt đảo.
- Nếu người khác vừa ghi thêm một đợt, bấm **Tải lại**, kiểm tra lịch sử và xác nhận lại số dư. Ví dụ, nếu khoản 240.000 đ đã được trả 100.000 đ, người tất toán cần xác nhận lại 140.000 đ trên màn hình mới.

**Khi ghi sai một đợt thanh toán**

1. Trong **Công nợ**, Kế toán hoặc Chủ doanh nghiệp tìm đợt ghi sai trong lịch sử, chọn **Yêu cầu hủy/đảo đợt này** và nhập lý do 5–300 ký tự. Có thể đề xuất cả khi đã tất toán.
2. Mỗi kỳ chỉ có một yêu cầu chờ duyệt. Trong lúc chờ, cả **Công nợ** và **Phê duyệt** đều tạm khóa ghi thêm tiền và tất toán kỳ đó. Người đề xuất có thể **Rút lại yêu cầu**.
3. Trưởng phòng hoặc Chủ doanh nghiệp lọc **Chờ duyệt đảo**, đối chiếu chứng từ và chọn **Duyệt đảo** hoặc **Từ chối đảo**. Khi từ chối, cần nhập lý do 5–300 ký tự. Người quyết định phải khác cả người đề xuất và người ghi đợt gốc, kể cả sau khi đổi vai trò.
4. Khi được duyệt, hệ thống giữ đợt gốc, ghi thêm số tiền âm bằng toàn bộ đợt đó và tính lại số dư. Nếu đã tất toán, khoản công nợ mở lại nhưng số chốt và kỳ đối soát vẫn khóa. Chọn **Tất cả kỳ công nợ** để xem kết quả và ghi lại số đúng nếu cần.

Với hai tài khoản Trial ở ví dụ trên, nếu Chủ doanh nghiệp đã ghi đợt gốc thì cả hai tài khoản đều chưa thể duyệt đảo. Để thử bằng dữ liệu giả, Admin có thể đổi vai trò Nhân viên đối soát thành Trưởng phòng. Tài khoản này cần đăng nhập lại sau khi đổi quyền.

**Nhắc hạn qua email**

Trong **Công nợ → Nhắc hạn qua email**, Chủ doanh nghiệp, Trưởng phòng và Kế toán có thể xem số kỳ cần nhắc rồi chọn **Bật nhắc hạn** cho email đăng nhập của mình. Mặc định tính năng tắt. Chọn **Tắt nhắc hạn** để ngừng nhận.

Mỗi sáng khoảng 8 giờ theo giờ Việt Nam, hệ thống tổng hợp các kỳ còn số dư đã quá hạn, đến hạn hôm nay hoặc trong 7 ngày tiếp theo. Thư chỉ có số kỳ theo nhóm. Kỳ đã tất toán, chưa đặt hạn hoặc còn hơn 7 ngày sẽ được bỏ qua. Nếu không có kỳ phù hợp, hệ thống không gửi thư. Trên máy local, cần mở VendorCheck trong khung 8–9 giờ sáng và đã cấu hình Gmail qua `otp.bat`. Xem [hướng dẫn vận hành](docs/van-hanh.md#nhắc-hạn-qua-email) và [cấu hình Vercel](docs/vercel.md#lịch-nhắc-hạn-công-nợ).

### 4. Tra cứu và theo dõi chi phí

- **Lịch sử** nhóm phiên theo nhà thầu và tháng. Chọn hai phiên để xem riêng thay đổi của bảng công và bảng kê, rồi xuất Excel. Admin cần ghi lý do khi xem chi tiết hoặc so sánh. Yêu cầu xuất so sánh cũng được ghi nhật ký.
- **Chi phí** hiển thị 3, 6 hoặc 12 tháng. Mỗi nhà thầu chỉ đóng góp phiên mới nhất của từng tháng. Cảnh báo dựa trên tổng các khoản kê cao vượt ngưỡng người xem chọn. Ngưỡng này sẽ đặt lại khi tải lại trang.
- **Công nợ** hiển thị toàn bộ các kỳ đã duyệt: tổng phải trả, đã thanh toán, còn phải trả, công nợ quá hạn, sắp đến hạn (≤ 7 ngày), tổng hợp theo từng nhà thầu, lịch sử các đợt thanh toán từng phần và xuất báo cáo Excel 4 trang tính. Admin xem tổng hợp, cần lý do để mở chi tiết đợt trả hoặc xuất Excel.
- **Gói dịch vụ** giới hạn số tài khoản và nhà thầu đang hoạt động. Trial cho phép 2 tài khoản và 3 nhà thầu, Basic là 5 và 10, Pro không giới hạn. Hạ gói giữ dữ liệu hiện có và chặn thêm khi đã đạt giới hạn.
- Ứng dụng cảnh báo từ 7 ngày trước hạn. Trong **Lưu trữ**, admin xem được doanh nghiệp đã hết hạn và ngày có thể duyệt xóa. Sau ít nhất 90 ngày kể từ khi hết hạn, admin có thể xác nhận xóa bằng tên doanh nghiệp và OTP riêng. Khóa thủ công không bắt đầu thời gian chờ xóa.

## Thử một kỳ với bốn mã nhân viên

Với quyền lập phiên, chọn **Nhập dữ liệu → Thử dữ liệu mẫu** để xem nhanh mà không lưu. Để thử đầy đủ quy trình, dùng một doanh nghiệp thử, tạo nhà thầu và hợp đồng có hiệu lực trong tháng đang chọn.

| Đơn giá | Giờ thường | Tăng ca | Ngày lễ | Phụ cấp đêm |
| --- | ---: | ---: | ---: | ---: |
| Đồng/giờ | 30.000 | 45.000 | 90.000 | 10.000 |

Nhập [bảng công mẫu](docs/mau-hop-dong/Bang-cong.xlsx) và [bảng kê mẫu](docs/mau-hop-dong/Bang-ke.xlsx). Hệ thống lấy giờ nhà máy nhân từng đơn giá, cộng phụ cấp đêm và làm tròn từng nhân viên đến đồng gần nhất. Ví dụ CT01 có 8 giờ thường và 2 giờ đêm nên tiền hợp đồng là 8 × 30.000 + 2 × 10.000 = **260.000 đ**.

| Mã | Hợp đồng | Nhà thầu đề nghị | Cần chú ý |
| --- | ---: | ---: | --- |
| CT01 | 260.000 | 270.000 | Sai phụ cấp đêm |
| CT02 | 390.000 | 385.000 | Đơn giá khớp, đề nghị thấp hơn 5.000 đ |
| CT03 | 240.000 | 240.000 | Đơn giá thường sai dù tổng tiền khớp |
| CT04 | 120.000 | 120.000 | Thiếu đơn giá thường |
| **Tổng** | **1.010.000** | **1.015.000** | **Kê cao ròng 5.000 đ** |

Xem [báo cáo hợp đồng mẫu](docs/mau-hop-dong/Kiem-tra-hop-dong.xlsx). Để thử chức năng so sánh, dùng hai cặp tệp sau trong **cùng một kỳ chưa khóa**. Lưu cả hai phiên trước khi xác nhận.

| Phiên | Bảng công | Bảng kê | Chênh ròng |
| --- | --- | --- | ---: |
| 1 | [Tải bảng công V1](docs/mau-so-sanh/V1-Bang-cong.xlsx) | [Tải bảng kê V1](docs/mau-so-sanh/V1-Bang-ke.xlsx) | −30.000 đ |
| 2 | [Tải bảng công V2](docs/mau-so-sanh/V2-Bang-cong.xlsx) | [Tải bảng kê V2](docs/mau-so-sanh/V2-Bang-ke.xlsx) | +100.000 đ |

[Báo cáo so sánh mẫu](docs/mau-so-sanh/So-sanh-V1-V2.xlsx) ghi nhận 6 mã thay đổi, 2 ở bảng công và 4 ở bảng kê.

## Cài trên Windows

### Máy đã cấu hình

Mở [start.bat](start.bat) hoặc chạy `npm.cmd run dev` rồi truy cập [https://127.0.0.1:5187](https://127.0.0.1:5187). Nếu đúng ứng dụng đang chạy, mở lại `start.bat` sẽ đưa người dùng về trang hiện có. Sau khi sửa C#, dừng tiến trình cũ bằng Ctrl+C và mở lại.

### Máy mới

Chuẩn bị Git, Node.js 24, .NET SDK 10 và bộ công cụ PostgreSQL 18 trên Windows. Đặt `dotnet`, `initdb`, `pg_ctl`, `psql`, `createdb`, `dropdb`, `pg_dump`, `pg_restore` trong PATH của PowerShell. Cụm riêng của VendorCheck cần cổng 55432 trống.

```powershell
git clone https://github.com/LeDuc2103/VendorCheck.git
Set-Location VendorCheck
Copy-Item -LiteralPath .env.example -Destination .env
npm.cmd ci --ignore-scripts
dotnet restore backend
dotnet tool restore
dotnet dev-certs https --check --trust
```

Nếu chứng chỉ chưa được tin cậy, đọc [hướng dẫn HTTPS](docs/https.md) trước khi chạy `dotnet dev-certs https --trust`. Bước sau chỉ dành cho máy chưa có cụm VendorCheck. Dừng tại lệnh báo lỗi và kiểm tra trước khi tiếp tục.

```powershell
powershell.exe -NoProfile -File backend/local-db.ps1 init
dotnet ef database update --project backend
dotnet build backend --configuration Release
powershell.exe -NoProfile -File backend/admin.ps1 -Init
.\otp.bat
.\admin.bat
.\start.bat
```

- `otp.bat` cho phép bật Gmail trước và bổ sung SMS sau. Gmail dùng mật khẩu ứng dụng Google. Xem [hướng dẫn OTP](docs/otp.md).
- `admin.bat` cho tài khoản Windows khởi tạo máy xem mật khẩu tạm của `admin@vendorcheck.local` trước lần đổi đầu tiên. Repo không kèm tài khoản khách hay mật khẩu dùng sẵn.
- Nếu máy đã có dữ liệu, bỏ qua bước khởi tạo cụm và admin. [Sao lưu và thử phục hồi](docs/backup.md) trước khi nâng cấp lược đồ. Ứng dụng không tự chạy migration.

### Cấu hình riêng trên máy

Sao chép [`.env.example`](.env.example) thành `.env` ở thư mục gốc. Mỗi dòng có dạng `TÊN_BIẾN=tên-tệp`. Cấu hình chỉ tham chiếu tên tệp trong `%LOCALAPPDATA%\VendorCheck`. Giữ mặc định trên máy đã cài đặt. Thay tên trong cấu hình không tự đổi tên tệp trên đĩa.

| Biến | Nơi sử dụng |
| --- | --- |
| `VC_APP_PASSWORD_FILE` | API và công cụ xem bảng PostgreSQL |
| `VC_OWNER_PASSWORD_FILE` | EF Core khi thay đổi lược đồ |
| `VC_ADMIN_PASSWORD_FILE` | Khởi tạo cụm, sao lưu và kiểm thử tách biệt |
| `VC_OTP_CONFIG_FILE` | Cấu hình gửi mã đã mã hóa |
| `VC_FIRST_ADMIN_FILE` | Mật khẩu tạm của admin được bảo vệ theo tài khoản Windows |

Không chép mật khẩu vào README, biến `VITE_*`, mã giao diện hoặc tệp mẫu. Git bỏ qua `.env`, tệp xác thực, bản sao cơ sở dữ liệu và bảng tính phát sinh. Chỉ tám tệp Excel giả lập được đưa vào tài liệu. Dữ liệu và khóa cục bộ cần quy trình sao lưu riêng khi đổi máy.

## Kiến trúc và kiểm thử

| Thành phần | Công nghệ và trách nhiệm |
| --- | --- |
| [frontend](frontend) | React 19, TypeScript, Vite và ExcelJS. Đọc tệp, ghép cột, hiển thị và xuất báo cáo |
| [backend](backend) | ASP.NET Core 10 Web API, C#, EF Core và Npgsql. Xác thực, kiểm tra dữ liệu, áp giá, khóa kỳ và lưu lịch sử |
| [Migrations](backend/Migrations) | PostgreSQL 18. Dùng chung schema, phân tách doanh nghiệp theo TenantId, khóa ngoại ghép và chính sách theo dòng |
| [tests](tests) | Kiểm thử dữ liệu, tệp Excel, quyền API, OTP giả lập, tranh chấp ghi và tính toàn vẹn |

Trình duyệt đọc hai tệp gốc. Khi lưu, API nhận các dòng đã chuẩn hóa, xác định doanh nghiệp từ phiên đăng nhập và ghi tổng hợp cùng các dòng trong một giao dịch. Tệp Excel gốc ở lại máy người dùng. Tệp đã xuất ra ngoài cần được bảo vệ riêng.

```powershell
npm.cmd test
npm.cmd run build
node --test tests/reminders.browser.mjs tests/workspace.browser.mjs
dotnet build backend --configuration Release --no-restore
npm.cmd run test:api
```

Hai bài kiểm thử trình duyệt dùng bản vừa build trong `dist`, Chrome hoặc Edge ẩn và API giả trên máy. Có thể đặt `CHROME_PATH` nếu trình duyệt nằm ở vị trí khác. Bài `tests/reminders.browser.mjs` thử tải chậm, lỗi kết nối sau khi lưu và tắt nhắc hạn khi kênh email gặp sự cố. Bài `tests/workspace.browser.mjs` kiểm tra các màn hình theo vai trò ở 15 kích thước, điều hướng, ghép cột, bỏ bản nháp, cảnh báo khi duyệt và mở đúng khoản chưa đặt hạn.

Bài API cần cụm PostgreSQL local đang chạy và các cổng 5191–5194 trống. Nó tạo database tạm, dùng SMTP, SMS và SePay API v2 giả lập, sau đó dọn dữ liệu thử. Kiểm tra [tiến trình API](https://127.0.0.1:5189/api/health) và [kết nối database](https://127.0.0.1:5189/api/health/database) khi chạy ứng dụng.

Để [kiểm thử tải trên máy với dữ liệu giả](docs/kiem-thu-tai.md), chạy riêng `npm.cmd run test:load`. Bài thử tăng tới 40 người thuộc 10 doanh nghiệp, gồm 10 người cùng lưu hai bảng 10.000 dòng mỗi bên. Hướng dẫn giải thích cách đọc p95, kiểm tra sai lệch khi ghi đồng thời và giới hạn khi đánh giá bản triển khai.

Xem [sổ tay vận hành](docs/van-hanh.md) để tra cứu hợp đồng API, cách mở bảng PostgreSQL, giới hạn nhập tệp và các tình huống đối soát. Bản phát triển dùng HTTPS cục bộ và Vite. Xem [cấu hình Vercel và Neon](docs/vercel.md) khi chạy trên cloud. Chưa kiểm thử tải sản xuất.
