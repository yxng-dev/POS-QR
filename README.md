# Humami POS

POS cho sushi bar Humami, hỗ trợ tiếng Việt/Đức, chạy trên Next.js, Supabase và Vercel.

## Luồng chính

- `/login`: đăng nhập bằng username nội bộ (ví dụ `admin`), tự chuyển tới màn hình theo role.
- `/pos`: sơ đồ bàn, gọi món, ghi chú, chuyển/tách bàn và thanh toán.
- `/kitchen`: KDS realtime theo bếp/bar và trạng thái từng món.
- `/admin/history`: lịch sử và snapshot hóa đơn, in lại, gửi Zalo.
- `/admin`: menu; `/admin/tables`: bàn; `/admin/staff`: nhân viên.
- `/admin/stats`: báo cáo; `/admin/settings`: quán, bill, bếp và máy in.
