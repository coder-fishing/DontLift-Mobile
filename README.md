# DontLift

DontLift giúp bạn giảm việc sử dụng điện thoại khi học, làm việc hoặc gặp gỡ bạn bè. Bạn bắt đầu phiên tập trung, đặt điện thoại úp xuống và xem kết quả khi kết thúc. Với chế độ nhóm, mọi người tham gia cùng một phòng để theo dõi vi phạm và chia hóa đơn.

Hệ thống gồm ứng dụng Android/iOS trong [dontlift-mobile/](dontlift-mobile/) và website Next.js trong [dontlift-admin/](dontlift-admin/), bao gồm trang giới thiệu công khai và web quản trị.

Website: [dont-lift-mobile.vercel.app](https://dont-lift-mobile.vercel.app/) · [Đăng nhập quản trị](https://dont-lift-mobile.vercel.app/login)

## Mục lục

- [Thông tin đồ án và đóng góp](#thông-tin-đồ-án-và-đóng-góp)
- [Tính năng](#tính-năng)
- [Minh chứng triển khai](#minh-chứng-triển-khai)
- [Hình ảnh ứng dụng](#hình-ảnh-ứng-dụng)
- [Demo và trải nghiệm](#demo-và-trải-nghiệm)
- [Công nghệ và kiến trúc](#công-nghệ-và-kiến-trúc)
- [Chạy dự án](#chạy-dự-án)
- [Bộ tài liệu dự án](#bộ-tài-liệu-dự-án)
- [Cấu trúc](#cấu-trúc)
- [Kiểm tra chất lượng](#kiểm-tra-chất-lượng)
- [Giới hạn và việc cần hoàn thiện](#giới-hạn-và-việc-cần-hoàn-thiện)
- [Đóng góp và bảo trì](#đóng-góp-và-bảo-trì)

## Thông tin đồ án và đóng góp

Thông tin môn học, lớp, giảng viên, MSSV và phân công thành viên chưa được xác nhận trong tài liệu hiện có. Nhóm cần điền bảng sau trước khi nộp bài; tên tác giả Git có thể có nhiều bí danh nên không dùng riêng số commit để xác định danh tính hoặc vai trò.

| Thành viên / MSSV | GitHub | Phạm vi phụ trách | Minh chứng đóng góp |
| --- | --- | --- | --- |
| Chờ nhóm bổ sung | Chờ xác nhận tài khoản | Chờ xác nhận phân công | Liên kết PR hoặc commit thực tế |

Để đối chiếu đóng góp tại máy, chạy ở thư mục gốc:

```powershell
git shortlog -sn HEAD
git log --all --date=short --format="%h %ad %an %s"
```

Các lệnh này thống kê lịch sử cục bộ; kết quả có thể khác công cụ theo dõi GitHub do phạm vi nhánh, khoảng ngày và cách nhận diện tài khoản. Khi bàn giao, ghi rõ nhiệm vụ, người thực hiện, PR/commit và kết quả kiểm tra theo [hướng dẫn phối hợp](dontlift-mobile/docs/development-handover.md).

## Tính năng

- **Solo:** bộ đếm thời gian, phát hiện trạng thái điện thoại, ghi nhận vi phạm và tổng kết phiên.
- **Phòng nhóm:** tạo phòng, tham gia bằng PIN hoặc QR, quản lý phòng chờ và theo dõi phiên chung.
- **Kết thúc phiên:** yêu cầu rời sớm, biểu quyết kết thúc và tổng hợp kết quả.
- **Chia hóa đơn:** Host công bố phần chia; thành viên dùng VietQR để chuyển khoản trực tiếp.
- **Lịch sử và hồ sơ:** xem phiên trước, cập nhật hồ sơ và tùy chọn phản hồi.
- **Premium và OCR:** tích hợp dịch vụ ngoài để mua quyền có thời hạn và gợi ý số tiền trên hóa đơn.
- **Web quản trị:** đăng nhập quản trị, xem tổng quan, tra cứu người dùng, đơn Premium và báo cáo doanh thu qua các API được kiểm tra quyền phía server. Xem [README Admin](dontlift-admin/README.md).

Các phần trên có mã nguồn trong repository. Điều này chưa xác nhận mọi dịch vụ đã được triển khai hoặc mọi luồng đã được kiểm thử trên thiết bị thật.

## Minh chứng triển khai

Các liên kết dưới đây giúp đối chiếu chức năng với mã nguồn và một số test liên quan. Sự tồn tại của test chưa chứng minh test đã chạy đạt trên phiên bản hiện tại.

| Nhóm chức năng | Mã nguồn | Test tham chiếu |
| --- | --- | --- |
| Đăng nhập và đăng ký | [Auth](dontlift-mobile/src/features/auth/) | [Đăng nhập](dontlift-mobile/__tests__/login-session.test.ts), [tạo hồ sơ](dontlift-mobile/__tests__/registration-profile.test.ts) |
| Phiên tập trung cá nhân | [Solo](dontlift-mobile/src/features/solo/), [cảm biến](dontlift-mobile/src/features/sensors/) | [Điều khiển phiên](dontlift-mobile/__tests__/solo-session-controller.test.ts), [kết thúc phiên](dontlift-mobile/__tests__/solo-completion.test.ts) |
| Phòng nhóm và lời mời | [Rooms](dontlift-mobile/src/features/rooms/) | [Nhập PIN](dontlift-mobile/__tests__/room-join-pin.test.ts), [quét QR](dontlift-mobile/__tests__/room-join-qr.test.ts) |
| Chia hóa đơn và chuyển khoản | [Settlement](dontlift-mobile/src/features/settlement/), [bank transfer](dontlift-mobile/src/features/bank-transfer/) | [Phần chia mặc định](dontlift-mobile/__tests__/default-bill.test.ts), [VietQR](dontlift-mobile/__tests__/vietqr-payment.test.ts) |
| Hồ sơ và phản hồi | [Profile](dontlift-mobile/src/features/profile/), [settings](dontlift-mobile/src/features/settings/) | [Sửa hồ sơ](dontlift-mobile/__tests__/profile-edit.test.ts), [rung và âm thanh](dontlift-mobile/__tests__/feedback-settings.test.ts) |
| Premium và quét hóa đơn | [Premium](dontlift-mobile/src/features/premium/), [settlement](dontlift-mobile/src/features/settlement/) | [Mua Premium](dontlift-mobile/__tests__/premium-purchase.test.ts), [API OCR](dontlift-mobile/__tests__/receipt-scan-api.test.ts) |
| Lưu trữ và đồng bộ | [Local](dontlift-mobile/src/features/local/), [sync](dontlift-mobile/src/features/sync/), [history](dontlift-mobile/src/features/history/) | [Outbox](dontlift-mobile/__tests__/outbox-repository.test.ts), [đồng bộ Solo](dontlift-mobile/__tests__/solo-sync.test.ts) |

## Hình ảnh ứng dụng

### Trang giới thiệu sản phẩm

[Trang chủ DontLift](https://dont-lift-mobile.vercel.app/) giới thiệu tính năng và thông tin tải ứng dụng, không yêu cầu đăng nhập. Ảnh dưới đây chụp phần đầu website đang triển khai.

[![Trang giới thiệu sản phẩm DontLift](docs/images/product-website.jpg)](https://dont-lift-mobile.vercel.app/)

### Admin Dashboard

Web quản trị cung cấp tổng quan người dùng, Premium còn hạn, đơn đã thanh toán và doanh thu theo khoảng ngày. Các trang người dùng, đơn hàng và doanh thu yêu cầu đăng nhập bằng tài khoản có quyền admin.

[Đăng nhập quản trị](https://dont-lift-mobile.vercel.app/login) · [Hướng dẫn cấu hình Admin](dontlift-admin/README.md)

**Tổng quan vận hành**

![Admin Dashboard: số liệu tổng quan và biểu đồ doanh thu, đơn hàng theo ngày](docs/images/admin-dashboard.png)

**Báo cáo doanh thu**

![Admin Dashboard: doanh thu thanh toán, số đơn hợp lệ và phân bổ theo gói](docs/images/admin-revenue.png)

Ảnh chụp do nhóm cung cấp; số liệu phản ánh thời điểm chụp. Báo cáo doanh thu trong giao diện chưa trừ phí và hoàn tiền.

### Đăng nhập và đăng ký

Đăng nhập bằng tài khoản có sẵn hoặc tạo tài khoản mới.

![Màn hình đăng nhập và đăng ký DontLift](docs/images/auth-overview.png)

### Solo Mode

Chọn thời lượng, bắt đầu tập trung và xem tổng kết thời gian cùng các vi phạm khi kết thúc phiên.

![Solo Mode: chọn thời lượng, phiên tập trung và tổng kết](docs/images/solo-mode.png)

### Group Mode

Tạo hoặc tham gia phòng bằng PIN/QR, xem kết quả nhóm và thiết lập chia hóa đơn.

![Group Mode: tham gia phòng, phòng chờ, chia hóa đơn và kết quả nhóm](docs/images/group-mode.png)

### Tài khoản và cài đặt

Quản lý hồ sơ cá nhân và tùy chỉnh rung, âm thanh phản hồi trong phiên tập trung.

![Tài khoản và cài đặt: hồ sơ cá nhân, rung và âm thanh](docs/images/account-settings.png)

### Premium và thanh toán

Chọn gói Premium và thanh toán bằng mã QR qua ứng dụng ngân hàng.

![Premium và thanh toán: chọn gói và màn hình chờ xác nhận thanh toán](docs/images/premium-payment.png)

Hai ảnh ghép trên được dựng từ ảnh chụp ứng dụng bằng công cụ tạo ảnh. Email được thay bằng địa chỉ mẫu và mã QR thanh toán đã được ẩn.

## Demo và trải nghiệm

README hiện chưa cung cấp liên kết video demo hoặc bản cài đặt APK/IPA. Có thể chạy từ mã nguồn theo phần [Chạy dự án](#chạy-dự-án).

Kịch bản demo đề xuất sau khi cấu hình môi trường:

1. Tạo tài khoản hoặc đăng nhập; mở hồ sơ và cài đặt phản hồi.
2. Chọn thời lượng Solo, đặt điện thoại úp xuống, nhấc điện thoại để quan sát phát hiện vi phạm, rồi kết thúc và xem tổng kết.
3. Dùng hai thiết bị hoặc hai tài khoản để tạo phòng, chia sẻ PIN/QR, tham gia và bắt đầu phiên nhóm.
4. Kết thúc phiên, xem điểm nhóm, nhập tổng hóa đơn và công bố phần chia. Mở màn hình VietQR để minh họa thông tin chuyển khoản.
5. Mở màn hình chọn gói Premium. Chỉ demo mua gói khi dịch vụ thanh toán đã được cấu hình cho môi trường phù hợp.

Khi bổ sung video hoặc bản cài đặt, ghi kèm phiên bản/commit, ngày quay hoặc build và thiết bị sử dụng. Xem thao tác chi tiết tại [hướng dẫn người dùng](dontlift-mobile/docs/user-guide.md).

## Công nghệ và kiến trúc

| Thành phần | Công nghệ / vai trò |
| --- | --- |
| Ứng dụng | React Native, Expo, React, TypeScript và Expo Router |
| Web quản trị | Next.js App Router, React, TypeScript và Firebase Admin SDK phía server |
| Danh tính và dữ liệu nhóm | Firebase Authentication, Firestore và Security Rules |
| Dữ liệu tại thiết bị | SQLite và hàng đợi outbox phục vụ đồng bộ |
| Tích hợp ngoài | API Express cho Premium, payOS, OCR và Cloudinary theo hợp đồng dự án |

```mermaid
flowchart LR
    User[Người dùng] --> App[Ứng dụng Expo / React Native]
    Sensors[Cảm biến thiết bị] --> App
    App <--> Local[(SQLite / outbox)]
    App <--> Auth[Firebase Authentication]
    App <--> Data[Firestore / Security Rules]
    Admin[Web quản trị Next.js] --> Server[API quản trị / kiểm tra quyền]
    Server --> Auth
    Server --> Data
    App --> API[API Express bên ngoài]
    API --> Payment[payOS]
    API --> Services[OCR / Cloudinary]
    API --> Data
```

Sơ đồ tóm tắt ranh giới tích hợp theo [tài liệu kiến trúc](dontlift-mobile/docs/architecture.md), không xác nhận các dịch vụ đã triển khai. Backend xác nhận quyền Premium; giao diện redirect sau thanh toán không tự cấp quyền. Với hóa đơn nhóm, trạng thái đánh dấu đã trả trong ứng dụng không chứng minh giao dịch ngân hàng thành công.

## Chạy dự án

Chuẩn bị Node.js, pnpm và Expo Go tương thích với Expo trong [package.json](dontlift-mobile/package.json). Manifest hiện khai báo Expo `~58.0.22`. Hướng dẫn phát triển dùng Node 24; tooling trong `functions/` khai báo Node 22.

Chạy trong PowerShell tại thư mục gốc repository:

```powershell
cd dontlift-mobile
pnpm install
```

Nếu chưa có `.env.local`, tạo từ mẫu:

```powershell
Copy-Item .env.example .env.local
```

Điền cấu hình Firebase Web App của đúng project được nhóm cho phép sử dụng. Firebase Authentication cần bật Email/Password; Firestore cần Rules phù hợp với phiên bản ứng dụng.

| Biến | Mục đích |
| --- | --- |
| `EXPO_PUBLIC_FIREBASE_RUNTIME_MODE` | `cloud` hoặc `emulator` |
| `EXPO_PUBLIC_FIREBASE_PROJECT_ID` | Project phát triển |
| `EXPO_PUBLIC_FIREBASE_API_KEY` | Firebase Web App API key |
| `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN` | Auth domain |
| `EXPO_PUBLIC_FIREBASE_APP_ID` | Firebase Web App ID |
| `EXPO_PUBLIC_FIREBASE_PRODUCTION_PROJECT_ID` | Project production riêng cho release |
| `EXPO_PUBLIC_PREMIUM_API_URL` | API HTTPS cho Premium và hóa đơn |
| `EXPO_PUBLIC_RECEIPT_SCAN_API_URL` | Endpoint OCR nội bộ, chỉ dùng khi phát triển |

Không đưa khóa Firebase Admin, payOS hoặc Cloudinary vào biến `EXPO_PUBLIC_*`. Không commit `.env.local`.

Khởi động:

```powershell
pnpm run dev
```

Quét QR bằng Expo Go. Điện thoại và máy tính cần cùng mạng LAN. Nếu LAN bị chặn, chạy `pnpm run dev:tunnel`. Sau khi đổi biến môi trường, dùng `pnpm run start:clear`.

| Lệnh trong thư mục ứng dụng | Mục đích |
| --- | --- |
| `pnpm run android` | Chạy native Android, cần Android SDK |
| `pnpm run ios` | Chạy native iOS trên macOS |
| `pnpm run web` | Mở mục tiêu web để hỗ trợ phát triển |
| `pnpm run dev:emulator` | Chạy quy trình emulator qua PowerShell |

Web và Expo Go không thay thế kiểm thử cảm biến, background và khôi phục phiên trên thiết bị thật. Native build cần cấu hình công cụ và dịch vụ riêng.

### Chạy web quản trị

Mở terminal riêng tại thư mục gốc. Admin dùng Node.js 24 và pnpm 11:

```powershell
cd dontlift-admin
pnpm install
Copy-Item .env.example .env.local
```

Nếu đã có `.env.local`, giữ cấu hình hiện tại. Điền cấu hình Firebase cùng project với mobile và thiết lập Application Default Credentials cho server theo [hướng dẫn Admin](dontlift-admin/README.md). Sau đó chạy:

```powershell
pnpm dev
```

Mở [trang đăng nhập quản trị](http://localhost:3000/login). Tài khoản phải được cấp quyền quản trị; đăng nhập Firebase thông thường chưa đủ để truy cập dữ liệu admin. Chạy môi trường phát triển thông thường không yêu cầu emulator hoặc Java.

## Bộ tài liệu dự án

| Nhóm | Tài liệu bắt đầu | Tham chiếu chi tiết |
| --- | --- | --- |
| README | Tài liệu này | Cài đặt, chạy và điều hướng |
| Admin Documentation | [README Admin](dontlift-admin/README.md) | [Môi trường xác thực](dontlift-admin/docs/auth-environment.md), [truy vấn dữ liệu](dontlift-admin/docs/admin-data-queries.md), [vận hành quyền admin](dontlift-admin/docs/admin-access-operations.md) |
| Architecture Documentation | [Kiến trúc](dontlift-mobile/docs/architecture.md) | [Kiến trúc kỹ thuật](dontlift-mobile/docs/software-architecture.md), [ADR](dontlift-mobile/docs/decisions/) |
| Product Documentation | [Sản phẩm](dontlift-mobile/docs/product-overview.md) | [Yêu cầu](dontlift-mobile/docs/product-requirements.md), [đặc tả](dontlift-mobile/docs/feature-specification.md) |
| API Documentation | [Hướng dẫn API](dontlift-mobile/docs/api-guide.md) | [Hợp đồng tích hợp](dontlift-mobile/docs/api-contracts.md) |
| Code Documentation | [Hướng dẫn mã nguồn](dontlift-mobile/docs/code-guide.md) | Module, luồng dữ liệu và quy ước bảo trì |
| User Documentation | [Hướng dẫn sử dụng](dontlift-mobile/docs/user-guide.md) | Solo, nhóm, hóa đơn và xử lý sự cố |
| Development Communication & Knowledge Transfer | [Phối hợp và bàn giao](dontlift-mobile/docs/development-handover.md) | Onboarding, quyết định, review và bàn giao |

Tài liệu giữ lại kiến thức khi thành viên chuyển công việc. Người mới có thể tự tìm hiểu luồng chính trước khi hỏi người phụ trách. Khi sửa lỗi, nhóm có nơi đối chiếu hành vi và lý do thiết kế. Các tham chiếu đến mã nguồn và quyết định đã duyệt cũng giúp AI coding agents làm việc với ngữ cảnh rõ ràng hơn.

## Cấu trúc

```text
DontLift-Mobile/
├── README.md             # Tổng quan toàn hệ thống
├── docs/images/          # Ảnh minh họa dùng trong README
├── dontlift-admin/       # Web quản trị Next.js
│   ├── src/
│   │   ├── app/          # Routes đăng nhập, dashboard, users, orders, revenue và API
│   │   ├── features/     # Xác thực quản trị và giao diện dashboard
│   │   ├── server/       # Kiểm tra quyền, Firebase Admin và truy vấn dữ liệu
│   │   ├── components/   # Thành phần giao diện dùng chung
│   │   └── lib/          # Firebase client và tiện ích
│   ├── tests/            # Unit, integration và kiểm thử trình duyệt
│   ├── docs/             # Hướng dẫn cấu hình và vận hành
│   ├── specs/            # Đặc tả quản trị
│   ├── scripts/          # CLI quyền admin và công cụ kiểm thử
│   └── public/           # Tài nguyên tĩnh
└── dontlift-mobile/      # Ứng dụng Android/iOS
```

Chi tiết thư mục ứng dụng mobile:

```text
dontlift-mobile/
├── src/
│   ├── app/          # Entry Expo Router và điều phối ứng dụng
│   ├── screens/      # Màn hình
│   ├── components/   # Giao diện dùng chung
│   ├── features/     # Auth, Solo, nhóm, sync và hóa đơn
│   ├── constants/    # Theme và hằng số
│   ├── hooks/        # React hooks dùng chung
│   └── types/        # Kiểu dữ liệu dùng chung
├── functions/        # syncEvents và kiểm thử Firebase
├── __tests__/        # Kiểm thử ứng dụng
├── docs/             # Tài liệu, ADR, kế hoạch và review
├── design/           # Thiết kế và tham chiếu
├── scripts/          # Công cụ phát triển
└── firestore.rules   # Phân quyền và kiểm tra giao dịch
```

Stack chính gồm React Native, Expo, React, TypeScript, Firebase JS SDK và SQLite. Phiên bản cụ thể nằm trong manifest và lockfile.

Website dùng Next.js và Firebase Admin SDK cho phần quản trị; phiên bản nằm trong [manifest Admin](dontlift-admin/package.json). Route `/` hiển thị [trang giới thiệu sản phẩm](dontlift-admin/src/app/about/page.jsx), `/about` vẫn truy cập được và `/login` dành cho đăng nhập quản trị.

## Kiểm tra chất lượng

Chạy trong `dontlift-mobile/`:

```powershell
pnpm exec tsc --noEmit
pnpm run lint
pnpm test -- --runInBand
```

Kiểm thử Firebase cần Java và dependency tooling:

```powershell
pnpm --dir functions install
pnpm --dir functions run test:emulators
```

Đây là hướng dẫn chạy, không phải báo cáo các kiểm tra đã đạt. Với thay đổi cảm biến và vòng đời phiên, kiểm tra thêm trên Android/iOS thật.

Kiểm tra web quản trị, chạy riêng trong `dontlift-admin/`:

```powershell
pnpm typecheck
pnpm lint
pnpm test:unit
pnpm build
```

Các kiểm thử integration và E2E của admin dùng môi trường emulator riêng; xem điều kiện và lệnh chạy tại [README Admin](dontlift-admin/README.md#optional-emulator-tests).

Khi lưu kết quả nghiệm thu, ghi commit được kiểm tra, ngày chạy, phiên bản môi trường, lệnh/kịch bản, kết quả thực tế và liên kết log hoặc video. Kiểm thử tự động và kiểm thử thiết bị nên có bằng chứng riêng để dễ tái hiện.

## Giới hạn và việc cần hoàn thiện

- **Thông tin nộp bài:** bổ sung môn học, lớp, giảng viên, danh sách thành viên, MSSV và phân công đã xác nhận.
- **Trải nghiệm sản phẩm:** bổ sung video demo hoặc release có bản cài đặt, ghi rõ môi trường và phiên bản.
- **Bằng chứng nghiệm thu:** liên kết kết quả kiểm tra trên commit cụ thể; README hiện chưa công bố báo cáo kiểm thử cho phiên bản hiện tại.
- **Thiết bị thật:** xác minh cảm biến, chuyển background, khôi phục phiên, mất mạng và đồng bộ lại trên Android/iOS.
- **Dịch vụ ngoài:** xác nhận endpoint, cấu hình và người vận hành Premium, OCR, payOS và Cloudinary trước khi demo các luồng tích hợp.
- **Tài liệu:** một số tài liệu cũ còn mô tả prototype hoặc kiến trúc trước đây; dùng thứ tự nguồn có thẩm quyền trong [AGENTS.md](dontlift-mobile/AGENTS.md) khi đối chiếu.

## Đóng góp và bảo trì

Đọc [AGENTS.md](dontlift-mobile/AGENTS.md) trước khi sửa mã. Khi tài liệu mâu thuẫn, ưu tiên quyết định con người mới hơn và ADR đã chấp nhận theo thứ tự trong AGENTS.md. Một số tài liệu ban đầu còn mô tả kiến trúc mục tiêu cũ.

Mỗi thay đổi cần mô tả vấn đề, hành vi sau khi sửa, kết quả kiểm tra và phần chưa xác minh. Ghi quyết định kiến trúc vào ADR để người tiếp theo hiểu lý do.

Repository có [LICENSE](dontlift-mobile/LICENSE) theo MIT với thông tin bản quyền Expo. Nhóm cần rà soát thông tin và phạm vi giấy phép của sản phẩm trước khi phát hành.
