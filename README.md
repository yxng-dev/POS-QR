# Humami POS

POS cho sushi bar Humami, hỗ trợ tiếng Việt/Đức, chạy trên Next.js, Supabase và Vercel.

## Luồng chính

- `/login`: đăng nhập bằng username nội bộ (ví dụ `admin`), tự chuyển tới màn hình theo role.
- `/pos`: sơ đồ bàn, gọi món, ghi chú, chuyển/tách bàn và thanh toán.
- `/kitchen`: KDS realtime theo bếp/bar và trạng thái từng món.
- `/admin/history`: lịch sử và snapshot hóa đơn, in lại, gửi Zalo.
- `/admin`: menu; `/admin/tables`: bàn; `/admin/staff`: nhân viên.
- `/admin/stats`: báo cáo; `/admin/settings`: quán, bill, bếp và máy in.
- `/tablet/setup`: nhân viên đăng nhập, đặt tên tablet và gán bàn trước khi bàn giao.
- `/tablet`: khách chọn món, xem đơn, gọi nhân viên hoặc yêu cầu thanh toán trên thiết bị đã đăng ký.
- `/tablet/demo`: thử giao diện bằng dữ liệu mẫu, không gửi đơn thật.

## Gọi món bằng tablet

Không còn tạo/in/quét QR hoặc nhập mã lượt khách. Nhân viên mở bàn trên POS, tablet được gán bàn đó tự nhận lượt khách hiện tại. Khi đổi lượt, giỏ và lịch sử hiển thị cũ được xóa; yêu cầu gửi muộn từ lượt cũ bị server từ chối. Khách không tự đổi bàn: nhân viên phải xác thực lại tại `/tablet/setup`.

Tablet lưu thông tin đăng ký trong trình duyệt, không lưu tài khoản nhân viên dùng để thiết lập. Không dùng chế độ ẩn danh hoặc xóa dữ liệu trình duyệt sau khi thiết lập. Có thể thu hồi quyền thiết bị trong **Bàn & Tablet**. Chế độ khóa ứng dụng/kiosk của hệ điều hành cần cài riêng trên tablet.

Xem [hướng dẫn chuyển đổi và triển khai](docs/tablet-ordering-2026-09-09.md). Phải cập nhật database và web theo đúng thứ tự; chỉ cập nhật web chưa đủ để tắt quyền QR cũ.

## Kiểm thử

Chạy `npm test`, `npm run lint` và `npm run build` trước khi phát hành. `npm test` chạy kiểm thử logic POS, phân quyền, SQL migration/transaction bằng PostgreSQL nhúng (PGlite), và bridge in; không kết nối database thật.

`npm run test:e2e` kiểm tra giao diện tablet/POS bằng Playwright với Supabase giả lập. Cài trình duyệt lần đầu bằng `npx playwright install chromium`, hoặc trên Windows có sẵn Edge chạy `$env:PLAYWRIGHT_CHANNEL='msedge'` trước lệnh test. Bộ test tự mở và dừng server cục bộ ở cổng 3217, không dùng Supabase thật.

## Bản vá ngày 08/09/2026

Xem [hướng dẫn áp dụng và kiểm tra](docs/review-fixes-2026-09-08.md). Bản này cần **cả hai migration mới và bản web tương ứng**, không chỉ cập nhật frontend.
