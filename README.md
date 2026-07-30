# Humami POS

POS cho sushi bar Humami, hỗ trợ tiếng Việt/Đức, chạy trên Next.js, Supabase và Vercel.

## Luồng chính

- `/login`: đăng nhập bằng username nội bộ (ví dụ `admin`), tự chuyển tới màn hình theo role.
- `/pos`: sơ đồ bàn, gọi món, ghi chú, chuyển/tách bàn và thanh toán.
- `/kitchen`: KDS realtime theo bếp/bar và trạng thái từng món.
- `/admin/history`: lịch sử và snapshot hóa đơn, in lại, gửi Zalo.
- `/admin/audit`: nhật ký thay đổi nhạy cảm, chỉ admin được xem.
- `/admin`: menu; `/admin/tables`: bàn; `/admin/staff`: nhân viên.
- `/admin/stats`: báo cáo; `/admin/settings`: quán, bill, bếp và máy in.

## Chạy local

```powershell
npm install
npm run dev
```

Sao chép `.env.example` thành `.env.local`. Không commit `.env.local`. Chạy migration theo đúng thứ tự tên file trong `supabase/migrations`.

## Kiểm tra

```powershell
npm run lint
npm run build
$env:AUDIT_PASSWORD="<admin-password>"
npm run audit:menu
npm run audit:system
```

`audit:menu` so từng món cũ với Supabase theo source ID, tên, giá, loại và ảnh.
`audit:system` xác minh migration bảo mật, admin, RLS-facing tables, timeout phiên, hóa đơn và print queue trên Supabase thật.

## Local Print Bridge

Bridge phải chạy trên máy Windows tại quán:

```powershell
cd bridge
npm ci
Copy-Item .env.example .env
npm start
```

Điền service-role key chỉ trong `bridge/.env`; tên máy in trong Admin → Cài đặt phải trùng tên Windows. Không đưa service-role key hoặc Zalo token vào biến `NEXT_PUBLIC_*`.

## Triển khai

Vercel cần các biến:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `NEXT_PUBLIC_SITE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (chỉ server, dùng quản lý Auth nhân viên)
- `ZALO_BOT_TOKEN`, `ZALO_BOT_CHAT_ID` nếu bật gửi Zalo

Quy trình vận hành, backup và rollback nằm trong [docs/OPERATIONS.md](docs/OPERATIONS.md). Trạng thái parity nằm trong [docs/PARITY_AUDIT.md](docs/PARITY_AUDIT.md).

Hóa đơn có thể tải PDF song ngữ trực tiếp từ trang lịch sử. Nhân viên hỗ trợ khóa/mở, đổi mật khẩu và lưu audit log sau migration `202607300011_staff_security_audit.sql`.
