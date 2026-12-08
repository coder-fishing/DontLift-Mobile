# Hướng dẫn sử dụng DontLift

Ngày đối chiếu: 16/11/2026. Hướng dẫn dựa trên màn hình và hợp đồng trong repository. Premium và OCR cần dịch vụ bên ngoài được cấu hình.

## Mục lục

- [Chuẩn bị](#chuẩn-bị)
- [Quên mật khẩu](#quên-mật-khẩu)
- [Tập trung cá nhân](#tập-trung-cá-nhân)
- [Tập trung cùng nhóm](#tập-trung-cùng-nhóm)
- [Hóa đơn và thanh toán](#hóa-đơn-và-thanh-toán)
- [Xử lý sự cố](#xử-lý-sự-cố)

## Chuẩn bị

Đăng ký hoặc đăng nhập bằng tài khoản của bạn. Cho phép quyền cần thiết khi ứng dụng yêu cầu. Mở phần chẩn đoán phần cứng nếu cảm biến chưa sẵn sàng.

Đặt điện thoại trên mặt phẳng ổn định. Hệ điều hành có thể giới hạn việc theo dõi khi ứng dụng chuyển nền hoặc bị đóng.

## Quên mật khẩu

1. Ở tab Sign In trên mobile, chọn **Quên mật khẩu?**. Tính năng này không nằm trong màn hình đăng ký hoặc hoàn thiện hồ sơ.
2. Nhập email đã dùng để đăng ký rồi chọn **Gửi liên kết**. Email đang nhập ở màn hình đăng nhập được điền sẵn; kiểm tra lại trước khi gửi.
3. Nếu yêu cầu được tiếp nhận, ứng dụng hiển thị cùng thông báo cho cả địa chỉ đã đăng ký và địa chỉ không có tài khoản: “Nếu email này đã được đăng ký, bạn sẽ nhận được hướng dẫn đặt lại mật khẩu. Hãy kiểm tra cả thư mục spam.” Thông báo này không xác nhận thư đã đến hộp thư.
4. Mở email, tự đặt mật khẩu mới trên trang Firebase, sau đó quay lại DontLift để đăng nhập. Không chia sẻ mật khẩu hoặc liên kết reset.
5. Nếu link hết hạn hoặc đã sử dụng, yêu cầu một link mới. Có thể sửa email hoặc chọn **Gửi lại liên kết** sau khi yêu cầu trước hoàn tất.

Khi đang gửi, ô email và nút gửi được khóa để tránh yêu cầu trùng. **Quay lại đăng nhập** hoặc nút Back trên Android đóng form; thao tác này không thu hồi email mà Firebase đã nhận xử lý. Dữ liệu đăng nhập trước đó được giữ lại. Lỗi kết nối cho phép thử lại; nếu gửi quá nhiều yêu cầu, chờ trước khi gửi tiếp.

### Cấu hình và kiểm thử dành cho nhóm

- Dùng đúng project Firebase đang cấu hình cho mobile và kiểm tra Email/Password provider đã bật.
- Trong Firebase Console, mở Authentication → Templates → Password reset; kiểm tra tên ứng dụng, địa chỉ người gửi, ngôn ngữ và trang xử lý mặc định. Không cần thêm backend, Firestore Rules hoặc URL tiếp tục cho luồng này.
- Môi trường emulator không gửi thư thật. Test tự động dùng fake/mock, không xác nhận khả năng nhận email ngoài thực tế.
- Sau khi có sự cho phép, người kiểm thử dùng một tài khoản thử nghiệm để yêu cầu email, kiểm tra hộp thư và spam, tự đặt mật khẩu mới rồi xác nhận đăng nhập bằng mật khẩu mới được và mật khẩu cũ bị từ chối. Không đưa link, mật khẩu hoặc token vào log/báo cáo.
- Chức năng chỉ yêu cầu gửi email, không cấp quyền admin hoặc sửa hồ sơ người dùng. Web admin giữ nguyên luồng hiện tại.

Luồng reset mobile được người dùng duyệt ngày 08/12/2026, bổ sung sau phạm vi MVP ban đầu.

## Tập trung cá nhân

1. Mở chế độ Solo.
2. Chọn bộ đếm và thời lượng phù hợp.
3. Bắt đầu phiên.
4. Đặt điện thoại úp xuống.
5. Xem thời gian, vi phạm và điểm phạt khi kết thúc.
6. Mở lịch sử để xem các phiên trước.

Ứng dụng áp dụng khoảng chờ ba giây cho trạng thái không hợp lệ theo quy tắc phiên. Chuyển nền và khôi phục phiên còn phụ thuộc nền tảng.

Tổng kết được giữ cục bộ trước khi đồng bộ. Khi mạng trở lại, kiểm tra trạng thái đồng bộ. Dùng thao tác thử lại khi giao diện cung cấp.

## Tập trung cùng nhóm

### Dành cho Host

1. Tạo phòng.
2. Chia sẻ PIN hoặc QR mời.
3. Kiểm tra danh sách trong phòng chờ.
4. Bắt đầu khi nhóm sẵn sàng.
5. Theo dõi phiên và xử lý yêu cầu rời sớm.
6. Xem tổng kết khi phiên kết thúc.

### Dành cho Member

1. Nhập PIN hoặc quét QR mời.
2. Kiểm tra đúng phòng trước khi tham gia.
3. Chờ Host bắt đầu.
4. Đặt điện thoại úp xuống trong phiên.
5. Gửi yêu cầu rời sớm nếu cần.

Rời sớm cần Host xử lý. Biểu quyết kết thúc là luồng riêng. Đóng ứng dụng không thay thế hai thao tác này.

## Hóa đơn và thanh toán

Host nhập thông tin nhận tiền và tổng hóa đơn theo luồng ứng dụng. Khi quét ảnh, kiểm tra số tiền gợi ý trước khi xác nhận. Ảnh mờ hoặc hóa đơn có nhiều tổng phụ có thể cho kết quả sai.

Host kiểm tra phần chia trước khi công bố. Sau khi có thanh toán, ứng dụng giới hạn chỉnh sửa theo quy tắc hóa đơn.

Thành viên mở phần tiền của mình. Kiểm tra tên người nhận, số tài khoản, số tiền và nội dung chuyển khoản. Hoàn tất giao dịch trong ứng dụng ngân hàng.

Trạng thái đánh dấu đã trả chỉ là ghi nhận trong DontLift. Host đối chiếu tiền nhận thực tế. DontLift không giữ tiền của nhóm.

Với Premium, chờ backend xác nhận thanh toán và ứng dụng cập nhật quyền. Quay lại từ trang thanh toán chưa có nghĩa giao dịch đã được xác minh.

## Xử lý sự cố

| Tình huống | Cách xử lý |
| --- | --- |
| Không vào được phòng | Kiểm tra mã mời, mạng và trạng thái phòng với Host |
| Cảm biến chưa sẵn sàng | Kiểm tra quyền và mục chẩn đoán phần cứng |
| Lịch sử chưa đồng bộ | Kiểm tra mạng, tài khoản và trạng thái thử lại |
| OCR không hoạt động | Nhập tổng tiền thủ công |
| Đã chuyển khoản nhưng chưa ghi nhận | Cung cấp thông tin giao dịch cho Host để đối chiếu |
| Premium chưa cập nhật sau khi mua | Kiểm tra trạng thái đơn bằng đúng tài khoản đã mua |

Khi báo lỗi, ghi thao tác, thời điểm và thông báo hiển thị. Che thông tin ngân hàng và dữ liệu cá nhân trước khi chia sẻ ảnh chụp.
