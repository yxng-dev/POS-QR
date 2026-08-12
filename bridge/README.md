# Humami Print Bridge

Ứng dụng Windows chạy nền để nhận lệnh in từ POS qua Supabase Realtime WebSocket và in im lặng bằng Electron.

## Protocol

Bridge theo dõi `public.print_jobs`. Một job có thể truyền trực tiếp:

```json
{
  "id": "uuid",
  "job_type": "receipt",
  "station": "CASHIER",
  "payload": {},
  "status": "queued",
  "html": "<h1>Bill</h1>",
  "device_name": "EPSON TM-T20III",
  "paper_width_mm": 80
}
```

Với schema hiện tại, các trường trên có thể nằm trong `payload`. Nếu không có HTML hoặc tên máy in, bridge vẫn hỗ trợ payload cũ và tự tìm máy in đang active theo `station`.

## Development

1. Sao chép `.env.example` thành `.env` và điền Supabase service-role key. Không commit `.env`.
2. Chạy `npm install` trong thư mục `bridge`.
3. Chạy `npm start`.

## Windows installer

Chạy `npm run build:win`. Installer được tạo trong `bridge/dist`. Sau khi chạy, bridge nằm ở system tray và tự khởi động cùng Windows.

Với bản đã cài, tạo file `%APPDATA%/humami-print-bridge/.env` theo mẫu `.env.example`, sau đó thoát và mở lại bridge. Menu tray có nút **Mở thư mục cấu hình** để mở đúng vị trí này. Bridge mặc định đăng nhập bằng tài khoản staff/admin và publishable key; không cần lưu service-role key trên máy.

Khi chọn `Microsoft Print to PDF`, bridge tự lưu file vào `%USERPROFILE%/Downloads/Humami Print Tests` để test silent print mà không mở hộp thoại Save As.

Chạy `npm run preview:pdf` để xuất bốn PDF mẫu (bếp, tạm tính, hóa đơn và in lại) vào `output/pdf` mà không tạo job giả trong database. Có thể thêm `-- --offline` để dùng dữ liệu mẫu cục bộ khi máy chưa được cấu hình Supabase.

Bridge tự làm mới phiên đăng nhập, retry job lỗi và thu hồi job `processing` quá hạn. Có thể điều chỉnh thời gian lease bằng `PROCESSING_LEASE_MS` và timeout một lần in bằng `PRINT_TIMEOUT_MS`; timeout phải ngắn hơn lease.

Log nằm tại `%APPDATA%/humami-print-bridge/logs/bridge.log`. Local API dùng cho trang cấu hình: `http://127.0.0.1:17831`.
