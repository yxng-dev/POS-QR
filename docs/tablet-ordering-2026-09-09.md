# Chuyển từ QR sang tablet

## Vận hành

1. Mở `/tablet/setup` ngay trên tablet. Nhân viên admin, phục vụ hoặc thu ngân đang hoạt động đăng nhập, nhập tên thiết bị và chọn bàn.
2. Bấm **Lưu & mở chế độ khách**. Tài khoản nhân viên dùng thiết lập không được lưu; tài khoản POS đang lưu trong cùng trình duyệt cũng được đăng xuất trước khi bàn giao.
3. Nhân viên mở lượt khách và nhập số khách trên POS. Tablet tự cập nhật trong khoảng 3 giây, không cần quét/nhập mã.
4. Khách chọn món, xem giỏ, ghi chú, gửi món và xem trạng thái bếp. Gọi nhân viên không khóa gọi món; gọi thanh toán khóa gọi món như quy trình POS hiện có.
5. Khi trả bàn rồi mở lượt mới, tablet giữ bàn được gán nhưng xóa giỏ và lịch sử hiển thị cũ. Đơn/hóa đơn lưu trong hệ thống không bị xóa.
6. Muốn chuyển tablet sang bàn khác, nhân viên xác thực lại tại `/tablet/setup`. Thu hồi thiết bị tại `/admin/tables`; thiết bị thu hồi không thể đọc phiên hoặc gửi bất kỳ yêu cầu mới nào.

Thông tin thiết bị được lưu bằng khóa ngẫu nhiên 256 bit trong localStorage; database chỉ lưu SHA-256 của khóa. Không chia sẻ hoặc đưa khóa vào URL. Trình duyệt phải cho phép lưu dữ liệu và chạy HTTPS (localhost được phép khi phát triển). Nếu dữ liệu trình duyệt bị xóa, thu hồi thiết bị cũ và thiết lập lại. Khóa màn hình/kiosk, tắt lưu mật khẩu trình duyệt và quản lý thiết bị vật lý là cấu hình riêng của tablet.

## Triển khai từ bản 08/09

Sao lưu database và chọn thời điểm chuyển đổi. Không chạy lại migration đã có trong lịch sử. Hai migration `202609080001_review_integrity.sql` và `202609080002_guest_session_access.sql` phải có sẵn.

1. Chạy `supabase/migrations/202609080003_guest_service_requests.sql`: thêm yêu cầu hỗ trợ và quyền đọc dành cho nhân viên.
2. Chạy `supabase/migrations/202609090001_tablet_ordering.sql`: đăng ký/thu hồi tablet, RPC xác thực thiết bị, vô hiệu hóa mọi RPC khách QR cũ. Từ bước này, link QR cũ không thể gọi món dù trình duyệt còn giữ bản web cũ.
3. Triển khai bản web mới. Xác nhận `/tablet/setup` mở được, `/order/<token>` và `/api/guest/payment-request` trả 404, POS tải được bàn và đơn. Đăng ký tablet thật bằng tài khoản nhân viên; không tạo đơn thử trên database đang phục vụ khách.
4. Tải lại các màn hình POS đang mở, rồi chạy `supabase/migrations/202609090002_retire_guest_codes.sql` để bỏ ba cột mã truy cập cũ. Không chạy bước này khi POS vẫn còn bản cũ vì bản cũ truy vấn `guest_access_code`.

Các migration lịch sử và khóa nội bộ `restaurant_tables.qr_token` được giữ để không thay đổi định danh/logic giao dịch cũ. Chúng không còn cung cấp chức năng QR: endpoint bị thu hồi quyền thực thi cho cả `anon` và `authenticated`; chỉ RPC tablet đã xác thực được gọi logic nội bộ. Không xóa bảng bàn, món, đơn, lượt khách hoặc hóa đơn.

## Kiểm tra trước phát hành

- `npm test`: PostgreSQL nhúng kiểm tra migration, quyền nhân viên, thiết bị giả/thu hồi, hết giờ, thanh toán, chống gửi trùng và chống gửi nhầm lượt/bàn. Có kiểm tra số hóa đơn và món không đổi khi chuyển đổi.
- `npm run test:e2e`: dùng Supabase giả lập, kiểm tra tablet dọc/ngang, giỏ, tìm kiếm, gọi nhân viên, đăng ký và chuyển lượt; không truy cập database thật.
- `npm run lint` và `npm run build`.

Trang `/tablet/demo` chỉ để xem thử giao diện. Không dùng trang demo để vận hành thật.

## Cập nhật bảo mật cùng bản phát hành

Nâng Next.js và eslint-config-next lên 16.3.4, sharp lên 0.35.4, cập nhật baseline-browser-mapping. Tham chiếu [cảnh báo Next.js](https://github.com/advisories/GHSA-p293-qw3h-jr36) và [cảnh báo sharp](https://github.com/advisories/GHSA-rgj7-g3m4-5g8c). Sau cập nhật, `npm audit --omit=dev` báo 0 lỗ hổng; audit toàn bộ vẫn còn cảnh báo trong công cụ phát triển, không được hiểu là toàn bộ dependencies đã sạch.

## Khôi phục

Mã nguồn giao diện QR đã xóa có thể lấy lại từ Git. Việc khôi phục web cũ không tự cấp lại quyền QR trong database. Nếu cần quay lại quy trình cũ, phải chuẩn bị migration phục hồi cột/quyền tương thích và triển khai đồng bộ; không hoàn tác bằng cách xóa bảng đơn/hóa đơn hoặc dữ liệu tablet.
