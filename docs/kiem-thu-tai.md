# Kiểm thử tải VendorCheck trên Windows

Chạy `npm.cmd run test:load` để kiểm tra luồng từ đăng nhập đến tất toán với **10 doanh nghiệp Basic, mỗi doanh nghiệp 4 tài khoản**. Mức tải cao nhất có 40 phiên người dùng cùng hoạt động. Trong một đợt lưu lớn, 10 nhân viên đối soát cùng lưu, 30 người còn lại đọc chi phí, hồ sơ duyệt và công nợ.

Bài này chạy riêng trên máy phát triển. Chương trình không nhận URL đích, tài khoản thật hay tệp của khách. Chương trình in chỉ số ra terminal. Giữ kết quả ở máy riêng, tránh đưa log lên GitHub hoặc đính kèm trong issue công khai.

## Chạy một lượt

1. Dùng máy đã [cấu hình VendorCheck trên Windows](../README.md#cài-trên-windows) với Node.js 24, .NET SDK 10, công cụ EF Core của repo, PostgreSQL 18 và chứng chỉ HTTPS local đã được tin cậy. Cần có sẵn thư viện Node và gói .NET vì bài kiểm thử build với `--no-restore`.
2. Mở PowerShell ở thư mục gốc repo. Dùng cửa sổ không đặt biến kết nối cloud, `VC_TEST_DATABASE`, `PGHOSTADDR`, `PGSERVICE` hoặc `PGSERVICEFILE`. Dành riêng các cổng 5191, 5192, 5193. Không chạy đồng thời với `test:api` hay một lượt tải khác.
3. Để trống ít nhất 5 GiB trên ổ chứa cụm PostgreSQL và 1,5 GiB RAM trước khi bắt đầu tạo dữ liệu. Nên dành thêm RAM cho Windows và các ứng dụng khác. Đóng các ứng dụng nặng nếu máy sắp hết bộ nhớ.

```powershell
powershell.exe -NoProfile -File backend/local-db.ps1 start
npm.cmd run test:load
```

Khi thấy lỗi ở lệnh đầu, dừng và kiểm tra cụm local. Máy đã mở PostgreSQL của VendorCheck chỉ cần chạy lệnh thứ hai. Không cần mở giao diện web, đăng nhập sẵn hay cấu hình gửi OTP thật.

[Trình chạy PowerShell](../tests/api.ps1) kiểm tra vị trí cụm tại `127.0.0.1:55432`, build API Release, tạo database riêng dạng `vendorcheck_test_<guid>` và áp dụng migration trên bản tạm. API thử chỉ nghe HTTPS trên cổng 5191. [Dịch vụ OTP giả](../tests/mock-delivery.ts) nhận thư trong bộ nhớ. Bài thử không chuyển tiền.

Khi lệnh thành công hoặc báo lỗi thông thường, khối `finally` dừng API thử, xóa đúng database tạm và tệp đăng nhập tạm. Không tắt cưỡng bức cửa sổ khi đang chạy. Nếu bị ngắt điện hoặc có lỗi dọn dẹp, kiểm tra tên database và tệp tạm còn sót trước lần sau. Không xóa theo ký tự đại diện. Chỉ dừng PostgreSQL bằng `powershell.exe -NoProfile -File backend/local-db.ps1 stop` nếu chính mình vừa mở cụm và không còn người hoặc ứng dụng nào sử dụng.

## Kiểm tra riêng đăng nhập

Chạy `npm.cmd run test:load -- -LoginOnly` với cùng điều kiện local. Bước này dừng trước khi tạo Excel. API dùng cùng [chính sách đăng nhập](../backend/Services/LoginLimits.cs) như bản chính. Bốn yêu cầu của admin và 160 yêu cầu của 40 tài khoản chạy từ cùng IP.

Chế độ này còn kiểm tra 12 lượt tiếp theo của một email vừa đăng nhập, lượt 13 khi đổi chữ hoa, khả năng truy cập của email khác và ngưỡng 240 lượt trên IP chung. Yêu cầu sai định dạng dùng để kiểm tra lớp giới hạn IP, không gửi OTP. Trong giai đoạn `login-limits`, HTTP 400 và 429 là phản hồi dự kiến. Phải có `Retry-After` và không cấp cookie khi bị chặn. Dùng tiến trình mới cho mỗi lượt để bộ đếm bắt đầu từ đầu.

## Dữ liệu và kịch bản

[Bộ sinh dữ liệu](../tests/load-data.ts) tạo hai tệp Excel trong bộ nhớ cho từng cỡ 1.000 và 10.000 dòng **mỗi bên**. Mỗi mã có giờ thường, tăng ca, lễ và phụ cấp đêm. Bảng kê có 10% dòng kê cao, 10% kê thấp. Bài thử dùng chính hàm đọc Excel, ghép cột, so sánh và nén của frontend. Mỗi cặp tệp được xử lý một lần rồi dùng lại nội dung gửi API để tách chi phí chuẩn bị dữ liệu khỏi thời gian lưu.

| Bước trong [kịch bản](../tests/load.ts) | Nội dung được kiểm tra |
| --- | --- |
| `setup`, `login-40`, `contracts` | Admin chuẩn bị riêng 10 doanh nghiệp, mỗi nơi một nhà thầu. Bốn vai trò đăng nhập lần đầu, đổi mật khẩu và xác thực OTP giả. Chủ doanh nghiệp tạo hợp đồng. |
| `seed-1000`, `read-*` | Lưu kỳ nhỏ cho mỗi doanh nghiệp rồi tăng từ 4 lên 20 và 40 người đọc, mỗi mức khoảng 5 giây. |
| `preview-40` | 10 lượt xem trước cùng 30 người đọc. Gửi đủ hai bảng lớn đến API xem trước, kiểm tra chênh lệch. Bước chẩn đoán này bỏ qua áp giá hợp đồng và ghi phiên. |
| `large-*` | Tăng lần lượt 1, 2, 5, 10 người lưu, mỗi người có 3 người đọc cùng doanh nghiệp. Ở mức 40 người, lặp lại 3 kỳ độc lập để thu 30 mẫu lưu lớn. |
| `confirm`, `approve-race`, `payment-race`, `settle`, `verify` | Xác nhận theo hợp đồng, thử hai người duyệt cùng lúc, hai người trả đợt đầu cùng lúc rồi trả nốt. Đối chiếu trạng thái, tiền đã trả, số dư và từng chứng từ. |
| `detail-40`, `sustained-40` | Đọc lại từng phiên đủ 20.000 dòng nguồn và 10.000 dòng hợp đồng. Duy trì 40 người đọc khoảng 30 giây, kiểm tra phiên định kỳ. |
| `save-race`, `audit` | Hai tài khoản cùng gửi kỳ nhỏ mới trong mỗi doanh nghiệp. Kiểm tra phiên duy nhất, số tháng, tổng chi phí và 10 lần từ chối truy cập chéo doanh nghiệp. |

Mỗi tài khoản chỉ có một yêu cầu đang chờ trả lời. Người đọc nghỉ 750 ms giữa các vòng. Khi API chậm, số yêu cầu mỗi giây có thể giảm. Đây là tải theo số người đang làm việc, với tối đa 10 thao tác lưu tệp lớn cùng lúc.

## Đọc kết quả

- `BEGIN` ghi tên giai đoạn trước khi đo. Nếu bộ tạo tải dừng đột ngột, xem dòng `BEGIN` cuối cùng, mã thoát của Node và trạng thái API. Lượt thiếu `PASS` hoặc chưa dọn xong phải được ghi nhận riêng, không dùng để tính p95.
- `FILES` ghi thời gian chuẩn bị tệp trong Node, dung lượng Excel, JSON và phần thân thực gửi. Các số đo thời gian có đơn vị mili giây, dung lượng tính bằng byte trừ khi ghi MiB.
- `LOGIN` đo trọn bốn bước đăng nhập mỗi tài khoản. `LOAD` đo từng giai đoạn, từ khi gọi HTTP đến khi đọc và phân tích xong phản hồi. `ms` là thời gian toàn giai đoạn, gồm cả thời gian nghỉ. `reqSec` là số yêu cầu hoàn tất mỗi giây. `peak` là số yêu cầu tối đa cùng chờ phản hồi phía máy tạo tải.
- `detail` tách từng thao tác. Đọc `detail.save` để xem thời gian lưu. Chỉ số toàn đợt trộn cả lượt đọc nhanh. `p95` là giá trị ở hạng làm tròn lên của 95% số mẫu đã sắp xếp. Với 10 mẫu, p95 trùng giá trị chậm nhất.
- `TOTAL` cộng số yêu cầu và thời gian các giai đoạn, không gồm build, tạo tệp hay dọn dẹp. `saves` gộp 30 lượt lưu ở mức 40 người. `readsDuringSaves` gộp các lượt đọc cùng ba đợt đó. Không lấy trung bình các p95.
- `minFree` là bộ nhớ trống thấp nhất lấy mẫu trên máy theo MiB. Bài thử ngừng phát yêu cầu mới khi phát hiện dưới 768 MiB, đợi yêu cầu đang chạy kết thúc rồi dọn dẹp. Mỗi yêu cầu có giới hạn 60 giây. Dòng cuối ghi đỉnh bộ nhớ thường trú và số giây CPU cộng các lõi của riêng tiến trình API.

**Mốc hiệu năng của bài đầy đủ** là `TOTAL.saves.p95 < 10000` ms. Với 30 mẫu, sắp xếp từ nhanh đến chậm và lấy mẫu thứ 29. Lệnh in `TOTAL` rồi trả mã lỗi nếu chạm hoặc vượt 10 giây. Mốc này đo riêng thời gian API lưu hai bảng 10.000 dòng khi 10 người cùng ghi và 30 người cùng đọc. Thời gian mở Excel và hiển thị trên trình duyệt cần đo riêng.

Chỉ coi một lượt hoàn thành khi có `PASS`, mọi giai đoạn có `complete=true`, `errors=0` và lệnh kết thúc với mã 0. HTTP 428 khi đổi mật khẩu lần đầu, 202 trong luồng OTP, 30 phản hồi 409 khi tranh chấp ghi và 10 phản hồi 404 khi kiểm tra quyền là kết quả kỳ vọng. Lỗi mạng, HTTP bất ngờ, sai số tiền, thiếu dòng hoặc sai trạng thái làm lệnh thất bại. Một lượt thành công xác nhận các điều kiện này, chưa chứng minh đáp ứng thời gian cam kết với khách.

## Giới hạn khi suy ra năng lực phục vụ

- Mỗi bước [đăng nhập](../backend/Controllers/AuthController.cs) tiêu thụ một lượt. Giới hạn email và IP áp dụng theo từng tiến trình. Một lần chạy local chưa đo việc phân phối yêu cầu trên nhiều tiến trình Vercel.
- Bài tải dùng 40 phiên HTTP riêng, không mở 40 trình duyệt. Để đo giao diện, dùng dữ liệu giả trên môi trường tách biệt rồi đo riêng thời gian chọn đủ hai tệp, hiển thị kết quả, mở lại lịch sử và xuất Excel.
- API, bộ tạo tải và PostgreSQL dùng chung máy. Vercel, Neon, đường truyền, gửi OTP thật, thời gian khởi động khi chưa có lưu lượng và tải kéo dài nhiều giờ nằm ngoài phạm vi. Trước khi cam kết với khách, lặp lại trên môi trường thử tương đương vận hành, xác định trước ngưỡng cho từng thao tác và đối chiếu nhiều lượt trong cùng điều kiện.
