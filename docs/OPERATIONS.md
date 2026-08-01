# Humami POS — vận hành và khôi phục

## Mở ca

1. Kiểm tra Vercel production mở được `/login`.
2. Mở Local Print Bridge trên máy thu ngân và xác nhận không có lỗi kết nối.
3. Trong Admin → Cài đặt → Máy in, bấm **Quét máy in Windows**. Print Bridge cung cấp danh sách máy in cục bộ qua `http://127.0.0.1:17831`; vẫn có thể nhập tên thiết bị thủ công nếu cần.
4. Đăng nhập thử một tài khoản waiter và kitchen; tạo một order kiểm tra rồi hủy.

## Kết ca

1. Đối chiếu số hóa đơn và doanh thu trong Báo cáo với Lịch sử hóa đơn.
2. Kiểm tra print job lỗi; giữ log bridge nếu có lỗi.
3. Đảm bảo không còn bàn `occupied`, `paying` hoặc `cleaning` bất thường.

## Backup

- Bật Supabase database backups theo gói đang dùng.
- Trước migration lớn, tạo backup logic bằng `supabase db dump` hoặc `pg_dump` với connection string lấy trực tiếp từ Supabase.
- Lưu riêng migration SQL, commit Git production và báo cáo `npm run audit:menu`.
- Không lưu database password, service-role key hoặc Zalo token trong Git/backup tài liệu.

## Restore

1. Tạo project/database phục hồi tách biệt; không restore đè production khi chưa kiểm tra.
2. Restore schema/data từ dump.
3. Đặt lại biến môi trường cho một Vercel Preview deployment.
4. Chạy build, kiểm tra role/RLS, menu audit, order → bếp → checkout → invoice.
5. Chỉ chuyển production domain sau khi kiểm thử đạt.

## Rollback

- Code: redeploy commit production ổn định trước đó trên Vercel.
- Database: migration chỉ tiến (forward fix) cho thay đổi tương thích; nếu thay đổi phá vỡ dữ liệu, restore sang database tách biệt từ backup.
- Trong thời gian chuyển đổi, giữ POS cũ ở chế độ sẵn sàng nhưng không ghi song song cùng một giao dịch.
- Ghi lại thời điểm cắt chuyển, hóa đơn cuối ở hệ cũ và hóa đơn đầu ở Humami.

## Sự cố

- Vercel vẫn hoạt động nhưng bridge mất mạng: job giữ trạng thái `queued`; khởi động lại bridge để xử lý tiếp.
- Máy in lỗi: sửa tên/driver Windows, chuyển job `failed` về hàng đợi qua retry của bridge.
- Realtime chậm: POS/KDS vẫn đọc dữ liệu Supabase khi reload; không tạo order trùng.
- Lộ service-role/Zalo token: revoke/rotate ngay, cập nhật Vercel/bridge rồi redeploy hoặc restart.
