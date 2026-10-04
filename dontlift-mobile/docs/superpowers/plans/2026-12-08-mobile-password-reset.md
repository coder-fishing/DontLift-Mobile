# Kế hoạch triển khai quên mật khẩu trên mobile

> **For agentic workers:** REQUIRED SUB-SKILL: Use qskill-executing-plans để thực hiện từng nhiệm vụ sau khi người dùng duyệt bản kế hoạch này.
> Kế hoạch mô tả hành vi, file và kiểm thử; không chứa phần cài đặt.

**Mục tiêu:** Cho phép người dùng mobile yêu cầu email đặt lại mật khẩu qua Firebase mà không thay đổi phiên đăng nhập hoặc hồ sơ.

**Kiến trúc:** Tái sử dụng Firebase Auth instance trong adapter hiện tại. Thao tác yêu cầu reset đi qua controller và context, trả kết quả riêng, không phát trạng thái phiên. LoginScreen giữ trạng thái form và loại bỏ phản hồi bất đồng bộ đã hết hiệu lực.

**Công nghệ:** React Native, Expo, TypeScript, Firebase JS Auth và Jest hiện có.

**Spec:** none (bounded task). Yêu cầu và thiết kế trong chat đã được người dùng duyệt: chỉ mobile, dùng trang reset mặc định Firebase, không thêm backend hoặc deep link.

**Plan slug:** `2026-12-08-mobile-password-reset`.

**Trạng thái:** Chờ người dùng duyệt bản kế hoạch trước khi triển khai.

## Ràng buộc chung

- Không commit, push, tạo PR hoặc deploy, kể cả các tài liệu kế hoạch và review.
- Chỉ sửa trong `dontlift-mobile/`, giữ nguyên công việc có sẵn; không sửa admin.
- Không thêm dependency, Cloud Function, Firestore Rules hoặc credentials.
- Không gửi email thật hoặc gọi Firebase cloud trong test tự động.
- Không ghi email, token hoặc liên kết reset vào log.
- Giữ giao diện, theme và ngôn ngữ hiện tại; dùng thông báo tiếng Việt nguyên văn do người dùng yêu cầu cho kết quả gửi.
- Không đăng nhập, đăng xuất, đọc/ghi hồ sơ hoặc thay đổi quyền khi yêu cầu reset.
- Áp dụng antislop trong quá trình thực hiện như người dùng đã duyệt; không cài thêm skill hoặc sửa AGENTS.md.
- Không đổi nhánh tự động. Nhánh khảo sát hiện tại là `main`; cần người dùng xác nhận cách làm việc trước bước thực thi.

## Hành vi đã thống nhất

1. Chỉ hiển thị lối vào quên mật khẩu khi đang đăng nhập, không ở đăng ký, hoàn thiện hồ sơ hoặc xem tài khoản đã đăng nhập.
2. Khi mở, sao chép email đang nhập sang form reset; không mang mật khẩu sang form này. Giữ dữ liệu đăng nhập khi quay lại.
3. Kiểm tra email trống và định dạng bằng quy tắc hiện có, bỏ khoảng trắng hai đầu, không ép chữ thường toàn bộ địa chỉ.
4. Khi email sai, báo lỗi tại trường và không gọi dịch vụ.
5. Khi gửi, chặn yêu cầu trùng ngay từ lần nhấn đầu, hiển thị tiến trình và khóa sửa email trong lúc chờ. Cho phép quay lại đăng nhập khi đang chờ.
6. Khi Firebase xác nhận hoặc báo không tìm thấy người dùng, hiển thị cùng thông báo: “Nếu email này đã được đăng ký, bạn sẽ nhận được hướng dẫn đặt lại mật khẩu. Hãy kiểm tra cả thư mục spam.” Không cam kết thư đã đến hộp thư.
7. Email không hợp lệ từ Firebase: báo lỗi trường email. Mất mạng: đề nghị kiểm tra kết nối. Gửi quá nhiều: đề nghị chờ rồi thử lại. Lỗi còn lại: thông báo dịch vụ tạm thời không khả dụng, cho phép thử lại.
8. Sau thành công có thao tác gửi lại; mỗi lần chỉ có một yêu cầu đang xử lý. Không tự động gửi hoặc tự động thử lại nền.
9. Đóng form, đổi email sau khi có kết quả, chuyển chế độ hoặc unmount phải làm phản hồi cũ hết hiệu lực. Phản hồi cũ không được thay đổi thông báo hoặc trạng thái chờ của lần mở/gửi mới. Việc bỏ qua phản hồi không hủy được email đã được Firebase nhận xử lý.
10. Người dùng mở email và đặt mật khẩu trên trang Firebase; sau đó tự quay lại app đăng nhập. Không cấu hình URL tiếp tục hoặc callback mới.

## Nhiệm vụ 1: Thao tác yêu cầu reset trong lớp Auth

**File dự kiến:**

- Sửa `src/features/auth/auth-validation.ts`: dùng chung kiểm tra email với đăng ký, giữ nguyên kết quả validation hiện có.
- Sửa `src/features/auth/auth-session-controller.ts`: thêm thao tác và kết quả reset riêng, không thay bộ đếm hoặc trạng thái phiên.
- Sửa `src/features/auth/firebase-adapters.ts`: nối thao tác gửi email với Firebase Auth instance đang dùng.
- Sửa `src/features/auth/auth-session.tsx`: cung cấp callback ổn định và phản hồi dịch vụ chưa sẵn sàng.
- Thêm `__tests__/password-reset.test.ts`; cập nhật test doubles Auth bị ảnh hưởng, gồm `__tests__/login-session.test.ts` nếu cần.
- Bổ sung kiểm thử adapter tại `__tests__/firebase-js-adapters.test.ts` nếu cấu trúc mock hiện có hỗ trợ.

**Đầu vào và đầu ra:** Thao tác nhận email, trả kết quả yêu cầu đã tiếp nhận hoặc lỗi có phân loại. Callback Firebase nhận email đã trim và không nhận cấu hình điều hướng riêng. Kết quả không dùng kiểu authenticated hoặc profile-recovery.

- [ ] Viết các test thất bại trước khi thêm thao tác: email trống/sai không gọi port; địa chỉ hợp lệ được trim; thành công và user-not-found có kết quả giống nhau; lỗi mạng, invalid-email, too-many-requests và lỗi không xác định được ánh xạ đúng.
- [ ] Kiểm thử tác động phụ: reset không gọi signIn, signOut, đọc/ghi hồ sơ hoặc phát trạng thái phiên; reset không làm mất hiệu lực một lần đăng nhập đang xử lý.
- [ ] Chạy test mục tiêu và xác nhận thất bại vì hành vi chưa có.
- [ ] Cài đặt tối thiểu theo kiến trúc hiện có, cập nhật test doubles bắt buộc mà không nới lỏng kiểm tra kiểu.
- [ ] Chạy lại test reset, đăng nhập, đăng ký và adapter liên quan; không dùng Firebase thật.

## Nhiệm vụ 2: Form quên mật khẩu và nối giao diện

**File dự kiến:**

- Sửa `src/screens/LoginScreen.tsx`.
- Sửa `src/app/index.tsx` tại cả LoginGate và vị trí màn hình 01-login.
- Thêm `__tests__/password-reset-screen.test.tsx` theo công cụ render và mock React Native đang có trong repo, không thêm thư viện test.

**Giao diện:** Form trong màn hình hiện có, dùng màu và kiểu nhập liệu hiện tại. Trạng thái gồm nhập email, đang gửi, kết quả và lỗi. Lỗi/tiến trình/kết quả có nhãn accessibility phù hợp. Nút chạm đủ lớn, ô email dùng bàn phím email, không tự viết hoa; nội dung nằm trong cơ chế tránh bàn phím hiện có.

- [ ] Viết test lối vào chỉ xuất hiện ở chế độ đăng nhập; mở form có email điền sẵn; quay lại giữ email đăng nhập và không gọi callback đăng nhập.
- [ ] Viết test nhấn hai lần liên tiếp chỉ gửi một yêu cầu; ô email khóa trong lúc gửi; gửi lại hoạt động sau khi hoàn tất.
- [ ] Viết test đóng và mở lại form trong khi yêu cầu cũ chưa xong; kết quả cũ không cập nhật giao diện mới, kể cả khi yêu cầu mới đang chờ. Test unmount và chuyển chế độ với promise đang xử lý.
- [ ] Viết test hiển thị lỗi, thông báo chung và tình huống callback từ chối ngoài dự kiến để không treo giao diện.
- [ ] Cài đặt form; dùng cơ chế vô hiệu hóa yêu cầu độc lập với đăng nhập và có cleanup khi unmount hoặc thay đổi sang trạng thái tài khoản/khôi phục.
- [ ] Nối callback ở cả hai nơi sử dụng LoginScreen; chạy lại test mục tiêu và hồi quy màn hình có liên quan.

## Nhiệm vụ 3: Tài liệu, kiểm chứng và review

**File:** Sửa `docs/user-guide.md`; tạo báo cáo review code trong `docs/superpowers/reviews/2026-12-08-mobile-password-reset-review-code.md`.

- [ ] Ghi cách yêu cầu email, kiểm tra spam, mở link trên trang Firebase và quay lại đăng nhập; hướng dẫn xử lý link hết hạn hoặc đã dùng bằng cách yêu cầu link mới.
- [ ] Hướng dẫn nhóm kiểm tra mẫu Password reset trong Firebase Console, tên ứng dụng, project đúng và ngôn ngữ email. Không tự thay đổi cấu hình cloud.
- [ ] Chạy `pnpm exec tsc --noEmit`, `pnpm run lint` và `pnpm test -- --runInBand` trong thư mục mobile. Ghi rõ lỗi có sẵn hoặc môi trường nếu gặp; không nhận là đạt khi chưa chạy thành công.
- [ ] Kiểm tra giao diện trên môi trường native sẵn có với màn hình nhỏ, bàn phím, trạng thái lỗi/chờ/thành công, nút quay lại và accessibility. Nếu không có thiết bị hoặc runtime, ghi rõ chưa xác minh; không dùng web thay bằng bằng chứng native.
- [ ] Dùng qskill-review-code đối chiếu với kế hoạch, xử lý phát hiện có căn cứ; dùng qskill-systematic-debugging khi gặp lỗi.
- [ ] Chạy `git diff --check` và xem trạng thái Git để xác nhận không sửa admin hoặc thay đổi ngoài phạm vi.
- [ ] Bàn giao diff chưa commit, kết quả thực tế và checklist thử email thật để người dùng tự thực hiện.

## Kiểm thử email thật do người dùng thực hiện sau bàn giao

1. Dùng tài khoản thử nghiệm của nhóm và đúng project Firebase.
2. Yêu cầu reset một lần, kiểm tra hộp thư và spam.
3. Tự mở link, nhập mật khẩu mới và hoàn tất trên trang Firebase; không chia sẻ mật khẩu hoặc link trong chat.
4. Quay lại mobile, xác nhận mật khẩu mới đăng nhập được và mật khẩu cũ không còn được chấp nhận.
5. Kiểm tra link đã dùng không dùng lại được; yêu cầu link mới khi cần. Không gửi hàng loạt để thử quota.
