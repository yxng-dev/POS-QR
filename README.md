# MỘC QR Order

MVP gọi món tại bàn bằng QR, gồm giao diện khách, Kitchen Display (KDS) và trang quản trị.

## Chạy local

1. Sao chép `.env.example` thành `.env.local` và điền URL/publishable key của Supabase.
2. Chạy migration `supabase/migrations/202607300001_initial_schema.sql`, sau đó chạy `supabase/seed.sql` trong Supabase SQL Editor.
3. Bật **Allow anonymous sign-ins** trong Supabase Auth để khách có phiên riêng mà không cần nhập thông tin đăng nhập.
4. Tạo user nhân viên trong Supabase Auth và thêm cùng `id` vào bảng `staff`.
5. Chạy:

```bash
npm install
npm run dev
```

## Routes

- `/order/[tableToken]` — menu và giỏ hàng của khách
- `/kitchen` — màn hình bếp realtime
- `/admin` — quản lý món và upload ảnh
- `/login` — đăng nhập nhân viên

## Bảo mật

`.env.local` bị loại khỏi Git. Publishable key có thể dùng ở client; không đặt service-role key trong biến `NEXT_PUBLIC_*`.
