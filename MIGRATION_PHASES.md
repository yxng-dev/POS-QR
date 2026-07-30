# Humami POS — kế hoạch chuyển 100% core từ POS-EXTRA-CORE

Nguồn đối chiếu: `D:\WEBAPP\POS-EXTRA-CORE-main`

Mục tiêu là giữ đầy đủ luồng nghiệp vụ, khả năng vận hành và trải nghiệm UI/UX của POS cũ, đồng thời chuyển sang kiến trúc Next.js + Supabase + Vercel của Humami. Những phần phụ thuộc máy cục bộ như Electron và Windows Printer sẽ dùng một bridge cục bộ tương thích thay vì chạy trực tiếp trên Vercel.

## Nguyên tắc hoàn thành

- Không đánh dấu một phase hoàn thành nếu mới có giao diện nhưng chưa lưu dữ liệu thật.
- Mỗi thao tác phải có phân quyền, trạng thái loading/error và kiểm thử trên desktop/mobile.
- Dữ liệu cũ phải có script import lặp lại an toàn và báo cáo đối soát.
- UI hỗ trợ tiếng Việt và tiếng Đức.
- Mỗi phase được build, lint, kiểm thử role và deploy production độc lập.

## Phase 0 — Baseline và hợp đồng dữ liệu

Đầu ra:

- Chụp danh mục đầy đủ màn hình, API, role, setting và trạng thái nghiệp vụ của source cũ.
- Lập mapping MongoDB cũ sang Supabase/Postgres.
- Chuẩn hóa role: `admin`, `kitchen`, `waiter`, `cashier`.
- Chuẩn hóa trạng thái bàn, đơn, món, thanh toán, hóa đơn và print job.
- Tạo bộ dữ liệu kiểm thử cố định để so sánh hai hệ thống.

Tiêu chí hoàn thành:

- Có ma trận tính năng cũ → mới, schema đích và checklist kiểm thử.
- Không còn bảng/field quan trọng chưa có nơi lưu trong Supabase.

## Phase 1 — POS tại quầy và sơ đồ bàn

Phạm vi:

- Sao chép UI/UX `TablesView` và `MobileOrderView`.
- Sơ đồ bàn, trạng thái bàn, mở bàn, chọn bàn.
- Tìm kiếm/lọc menu, chọn nhóm món, thêm món, tăng giảm số lượng, ghi chú.
- Giỏ hàng/phiên order được lưu tức thời.
- Tách bàn, chuyển bàn, gộp/chuyển toàn bộ phiên order.
- Responsive desktop, tablet và mobile giống hành vi source cũ.

Tiêu chí hoàn thành:

- Nhân viên có thể thực hiện trọn luồng mở bàn → gọi món → sửa món → chuyển/tách bàn.
- Refresh hoặc đổi thiết bị không làm mất phiên order.

## Phase 2 — Bếp, realtime và vòng đời món

Phạm vi:

- Đồng bộ đơn mới realtime tới màn hình bếp.
- Nhóm món theo category bếp như `KitchenCategoriesSettingsSection`.
- Trạng thái món/đơn: chờ, xác nhận, đang làm, hoàn thành, phục vụ, hủy.
- Cảnh báo thời gian chờ và sắp xếp ưu tiên.
- Đồng bộ ngược trạng thái về POS tại quầy.

Tiêu chí hoàn thành:

- Hai thiết bị cùng nhìn thấy thay đổi mà không cần reload.
- Trạng thái từng món và trạng thái tổng đơn không mâu thuẫn.

## Phase 3 — Thanh toán, hóa đơn và lịch sử chi tiết

Phạm vi:

- Tạm tính, giảm giá/phụ phí nếu source cũ có cấu hình.
- Thanh toán tiền mặt/thẻ và khóa snapshot hóa đơn.
- Chi tiết hóa đơn, tìm kiếm theo ngày, xem lại, in lại.
- PDF hóa đơn và mẫu bill tương đương `BillPreview`.
- Hủy/hoàn tác theo đúng quyền và lưu audit log.

Tiêu chí hoàn thành:

- Tổng tiền giữa POS, hóa đơn, lịch sử và báo cáo luôn khớp.
- Hóa đơn đã thanh toán không bị thay đổi khi menu đổi giá sau này.

## Phase 4 — Menu và dữ liệu cũ

Phạm vi:

- Sao chép đầy đủ quản lý món: tạo, sửa, xóa, ảnh, category, giá, trạng thái bán.
- Import toàn bộ menu cũ, ảnh và category.
- Đối soát số lượng món, giá, tên, mô tả và ảnh.
- Hỗ trợ nội dung Việt/Đức trong schema và form quản trị.

Tiêu chí hoàn thành:

- Báo cáo import không có món thất lạc.
- Menu quản trị và menu gọi món dùng chung một nguồn dữ liệu.

## Phase 5 — Nhân viên, phân quyền và bảo mật

Phạm vi:

- Quản lý user bằng username, không bắt buộc Gmail.
- Tạo/sửa/xóa/khóa tài khoản, đổi mật khẩu, phân role.
- Sidebar, màn hình mặc định và quyền database theo role.
- Audit log cho hành động nhạy cảm.
- Tự động hết phiên và đăng xuất an toàn.

Tiêu chí hoàn thành:

- Role không chỉ bị ẩn UI mà còn bị chặn ở database/RPC.
- Mỗi role chỉ vào được màn hình và thao tác được cấp.

## Phase 6 — Báo cáo và cấu hình hệ thống

Phạm vi:

- Báo cáo hôm nay, ngày, tháng, năm như core cũ.
- Doanh thu, số hóa đơn, giá trị trung bình và món bán chạy.
- Hồ sơ quán, logo, số bàn, cashier name và cấu hình bill.
- Category bếp, cấu hình báo cáo/hóa đơn.
- Hoàn thiện toàn bộ bản dịch Việt/Đức.

Tiêu chí hoàn thành:

- Kết quả báo cáo khớp tổng hóa đơn trong cùng khoảng thời gian.
- Cấu hình có hiệu lực trên POS, bếp, bill và PDF.

## Phase 7 — In ấn, bridge cục bộ và Zalo

Phạm vi:

- Print jobs, hàng đợi, retry, trạng thái printer.
- In bếp, tạm tính, bill, reprint và preview.
- Windows printers/TCP printers qua Humami Local Print Bridge.
- Electron bridge/WebSocket tương đương core cũ.
- Gửi bill qua Zalo và PDF nếu vẫn sử dụng.

Tiêu chí hoàn thành:

- Vercel tạo print job; bridge tại quán nhận và in đúng máy.
- Mất mạng không làm mất job; có retry và log lỗi.
- Không đưa token Zalo hoặc thông tin máy in bí mật ra client.

## Phase 8 — Parity audit và chuyển vận hành

Phạm vi:

- Chạy checklist song song POS cũ và Humami.
- Kiểm thử tải, realtime, mất mạng, refresh, role và RLS.
- Đối soát dữ liệu, hóa đơn và báo cáo.
- Tài liệu vận hành, backup/restore và rollback.

Tiêu chí hoàn thành:

- Ma trận parity đạt 100%.
- Không còn lỗi nghiêm trọng hoặc nghiệp vụ cũ chưa có bản tương đương.
- Có phương án quay lại hệ thống cũ trong thời gian chuyển đổi.

## Thứ tự triển khai đề xuất

`Phase 0 → Phase 1 → Phase 2 → Phase 3 → Phase 4 → Phase 5 → Phase 6 → Phase 7 → Phase 8`

Phase 1–3 tạo ra luồng bán hàng hoàn chỉnh trước. Phase 7 được làm sau vì in Windows/Electron cần bridge chạy tại máy trong quán và không thể chạy trực tiếp trên Vercel.
