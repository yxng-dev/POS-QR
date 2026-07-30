# Humami POS — parity audit

Ngày audit code/data: 2026-07-30. Source đối chiếu: `D:\WEBAPP\POS-EXTRA-CORE-main`.

| Nhóm | Bằng chứng hiện tại | Trạng thái |
|---|---|---|
| Login username và route theo role | `/login`, route guard, RLS/RPC role | Đạt code/build |
| POS bàn và order bền vững | `/pos`, bảng/session/order trong Supabase | Đạt code/build |
| Tách/chuyển bàn | RPC migration 004–005, UI order admin | Đạt code/build |
| KDS realtime từng món | migration 006, `/kitchen` | Đạt code/build |
| Checkout, snapshot và PDF invoice | migration 007, `/pos`, lịch sử chi tiết, API PDF song ngữ | Đạt code/build |
| Menu cũ | 244 source / 244 imported, 0 thiếu, 0 lệch | Đạt data audit |
| Menu CRUD Việt/Đức | `/admin`, storage `menu-images` | Đạt code/build |
| Bàn/QR/trạng thái vận hành | `/admin/tables` | Đạt code/build |
| Role database | migration 008, migration 011 và guards | Migration 011 chờ áp dụng |
| Khóa user, đổi mật khẩu và audit log | API admin, migration 011, `/admin/audit` | Đạt code/build; chờ migration 011 |
| Báo cáo/cài đặt | migration 009, stats/settings | Đạt code/build |
| Print queue/retry | migration 010, `bridge/main.mjs` | Đạt code; chờ máy thật |
| Gửi Zalo | server API, không lộ token client | Chờ token/chat ID |
| Tạo/xóa nhân viên Auth | server API service-role | Chờ Vercel service key |
| Desktop/mobile | responsive CSS, production build | Cần UAT thiết bị thật |
| Backup/restore/rollback | `docs/OPERATIONS.md` | Đạt tài liệu; cần diễn tập |

## Các kiểm tra bắt buộc trước khi đạt 100% vận hành

1. Cấu hình `SUPABASE_SERVICE_ROLE_KEY` trên Vercel và tạo/xóa một user thử.
2. Cấu hình Zalo secrets nếu quán còn dùng Zalo; gửi một hóa đơn thử.
3. Cài bridge trên Windows, in thử ticket KITCHEN/BAR, receipt 58/80 mm và reprint.
4. Chạy song song desktop, tablet và điện thoại: refresh, mất mạng ngắn, realtime hai thiết bị.
5. Kiểm tra bằng từng role rằng URL và thao tác trái quyền đều bị chặn.
6. Diễn tập backup → restore vào môi trường tách biệt và rollback Vercel.

Không gọi hệ thống “parity 100% vận hành” cho tới khi sáu kiểm tra trên được ký xác nhận.
