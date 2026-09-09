# Bản vá review · 08/09/2026

Tài liệu lịch sử. Quy trình QR trong bản này đã được thay bằng [tablet từ bản 09/09](tablet-ordering-2026-09-09.md); không dùng hướng dẫn QR để thiết lập thiết bị mới.

## Thay đổi

- POS khởi động được khi trình duyệt chưa có bàn lưu hoặc bàn cũ đã bị xóa.
- Sửa đúng dòng món nháp bằng ID; món đã gửi bếp và các ghi chú khác nhau không bị gộp/ghi đè. Chặn gửi bếp hoặc mở thanh toán trong lúc đang lưu sửa món.
- Loại món đã hủy/đã thanh toán khỏi tổng tiền, tạm tính và danh sách thanh toán; vẫn giữ dữ liệu hủy trong database.
- Tách nhiều món sang bàn khác và lưu cấu hình buffet chạy trong một transaction: có lỗi thì hoàn tác toàn bộ.
- Tài khoản đã khóa bị chặn ở API quản trị, gửi Zalo, các RPC dùng phân quyền cũ và quyền đọc dữ liệu bàn. Không gửi push thanh toán tới tài khoản đã khóa/không còn quyền admin.
- Kiểm tra payload quản lý nhân viên; không cho tài khoản hiện tại tự khóa, tự hạ quyền hoặc tự xóa.
- Chỉ tạo payload in hóa đơn sau khi lưu đủ các dòng hóa đơn. Bản vá không sửa hoặc tự in lại các hóa đơn cũ.
- Nâng override `nanoid` lên `3.3.18`; thay test scaffold cũ bằng kiểm thử hồi quy thực sự.

## QR theo lượt khách

Giữ nguyên QR đã in. Sau khi mở bàn, POS hiển thị **Mã QR lượt này** gồm 6 số. Nhân viên cung cấp mã cho khách; khách nhập một lần trên mỗi tab trình duyệt. Mở lượt khách mới sẽ sinh mã và thông tin xác nhận phiên mới.

URL QR chỉ xác định bàn, không tự cấp quyền gọi món. Các RPC trạng thái/đặt món/lịch sử/yêu cầu thanh toán vẫn kiểm tra ID và nonce của phiên hiện tại. Mã sai 5 lần sẽ khóa nhập trong 60 giây theo phiên bàn, không phụ thuộc việc đổi trình duyệt hay guest token. Người đã xác nhận vẫn dùng phiên bình thường trong thời gian này.

Mã và nonce là thông tin cấp quyền cho **lượt hiện tại**, không phải bằng chứng vị trí vật lý. Người được chia sẻ mã/nonce hiện tại vẫn có thể truy cập từ xa; không đăng chúng công khai. Giới hạn thử mã dùng chung cho cả bàn nên có thể khiến khách khác phải chờ khi có người cố tình nhập sai.

## Áp dụng

Chạy test/build hoặc push frontend không tự áp dụng migration lên Supabase. Hai migration bên dưới đã được áp dụng lên project QRcode ngày 08/09/2026; quy trình này vẫn cần được thực hiện riêng cho môi trường khác.

1. Sao lưu database, kiểm tra migration hiện có và thử bản vá trên staging trước.
2. Trong cùng đợt bảo trì, áp dụng lần lượt:
   - `supabase/migrations/202609080001_review_integrity.sql`
   - `supabase/migrations/202609080002_guest_session_access.sql`
3. Triển khai bản web tương ứng và tải lại các màn hình POS/khách. Không để client cũ hoạt động trong đợt chuyển đổi.
4. Migration QR đổi nonce của những phiên còn mở để vô hiệu hóa nonce từng bị lộ. Khách đang dùng phải nhập lại mã mới từ nhân viên; nên triển khai khi không có lượt khách đang hoạt động.

Không quay về frontend cũ như một phương án rollback độc lập: frontend đó không có bước nhập mã. Khi có vấn đề, giữ các giới hạn bảo mật của database và sửa tiến trên staging; không mở lại RPC cũ hoặc quyền đọc công khai.

## Kiểm tra trước phát hành

- `npm test`: test POS/phân quyền, áp dụng toàn bộ SQL migration trên PGlite, kiểm tra rollback, xác nhận QR và dữ liệu hóa đơn gửi in, cùng test bridge.
- `npm run lint` và `npm run build`: kiểm tra mã/TypeScript và build production.
- `npm run test:e2e`: kiểm tra trình duyệt với Supabase giả lập: nhập mã QR trên mobile, mã sai/lỗi mạng/liên kết cũ, gửi món cùng thông tin phiên; POS chưa lưu bàn, sửa đúng dòng nháp, loại dòng hủy khỏi tổng tiền, phục hồi ghi chú khi lưu lỗi. Cần Chromium từ Playwright hoặc đặt `PLAYWRIGHT_CHANNEL=msedge` nếu máy đã có Edge.
- `npm audit --omit=dev`: kiểm tra dependency chạy production; không đồng nghĩa dependency phát triển không có cảnh báo.
- Trên staging: mở bàn mới → lấy mã ở POS → nhập từ trình duyệt khách → gửi món → sửa/thêm món nháp → hủy món → tách bàn → thanh toán → kiểm tra bill in. Đóng/mở lại bàn và xác nhận liên kết của lượt cũ không còn gọi món được.
- Kiểm tra tài khoản vừa bị khóa không quản lý nhân viên, gọi RPC POS hoặc đọc dữ liệu phiên bàn được.

PGlite kiểm tra SQL/transaction/RLS nhưng không thay thế kiểm tra PostgREST, Supabase Realtime, push/Zalo, máy in thật và thao tác đồng thời trên môi trường triển khai.

## Khắc phục màn hình bàn trống sau triển khai

- Nguyên nhân: frontend đã truy vấn `dining_sessions.guest_access_code`, nhưng production chưa chạy migration `202609080002_guest_session_access.sql`. PostgREST trả HTTP 400 / `42703`; POS bỏ qua cả danh sách bàn đã tải thành công khi truy vấn đơn lỗi.
- Đã áp dụng cả hai migration trong các transaction riêng trên project QRcode và ghi nhận phiên bản vào `supabase_migrations.schema_migrations`, sau đó yêu cầu PostgREST tải lại schema.
- Giao diện giữ riêng kết quả tải thành công của bàn/đơn, chỉ cache dữ liệu đầy đủ, hiển thị thông báo và nút thử lại. Không hiển thị tổng tiền giả bằng 0 hoặc cho phép thao tác bàn khi dữ liệu vận hành chưa đầy đủ.
- Kiểm tra production sau migration: API đọc các cột mới trả HTTP 200; màn hình hiển thị 8 bàn; database vẫn có 40 hóa đơn và 1 phiên mở. Cả 4 RPC mới tồn tại và các mã lượt khách đúng định dạng 6 chữ số. Không tạo đơn thử hoặc in lại hóa đơn trên production.
- Thêm 2 kiểm thử trình duyệt tái hiện lỗi tải đơn/tải bàn và phục hồi bằng nút thử lại. Tổng cộng 26 kiểm thử unit/database/bridge và 5 kiểm thử trình duyệt.
