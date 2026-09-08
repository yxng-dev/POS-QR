# Humami POS

POS cho sushi bar Humami, hỗ trợ tiếng Việt/Đức, chạy trên Next.js, Supabase và Vercel.

## Luồng chính

- `/login`: đăng nhập bằng username nội bộ (ví dụ `admin`), tự chuyển tới màn hình theo role.
- `/pos`: sơ đồ bàn, gọi món, ghi chú, chuyển/tách bàn và thanh toán.
- `/kitchen`: KDS realtime theo bếp/bar và trạng thái từng món.
- `/admin/history`: lịch sử và snapshot hóa đơn, in lại, gửi Zalo.
- `/admin`: menu; `/admin/tables`: bàn; `/admin/staff`: nhân viên.
- `/admin/stats`: báo cáo; `/admin/settings`: quán, bill, bếp và máy in.

## Kiểm thử

Chạy `npm test`, `npm run lint` và `npm run build` trước khi phát hành. `npm test` chạy kiểm thử logic POS, phân quyền, SQL migration/transaction bằng PostgreSQL nhúng (PGlite), và bridge in; không kết nối database thật.

`npm run test:e2e` kiểm tra giao diện QR/POS bằng Playwright với Supabase giả lập. Cài trình duyệt lần đầu bằng `npx playwright install chromium`, hoặc trên Windows có sẵn Edge chạy `$env:PLAYWRIGHT_CHANNEL='msedge'` trước lệnh test. Bộ test tự mở và dừng server cục bộ ở cổng 3217, không dùng Supabase thật.

## Bản vá ngày 08/09/2026

Xem [hướng dẫn áp dụng và kiểm tra](docs/review-fixes-2026-09-08.md). Bản này cần **cả hai migration mới và bản web tương ứng**, không chỉ cập nhật frontend.
