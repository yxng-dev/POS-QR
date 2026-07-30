import Link from "next/link";
import { ArrowRight, ChefHat, LayoutDashboard, QrCode } from "lucide-react";

const portals = [
  {
    href: "/order/demo-table-01",
    icon: QrCode,
    eyebrow: "Dành cho khách",
    title: "Gọi món tại bàn",
    copy: "Xem menu, thêm món và theo dõi bếp chuẩn bị theo thời gian thực.",
    cta: "Mở menu bàn 01",
    tone: "coral",
  },
  {
    href: "/kitchen",
    icon: ChefHat,
    eyebrow: "Dành cho bếp",
    title: "Màn hình KDS",
    copy: "Nhận món mới, ưu tiên đơn và cập nhật tiến độ chế biến.",
    cta: "Vào khu vực bếp",
    tone: "sage",
  },
  {
    href: "/admin",
    icon: LayoutDashboard,
    eyebrow: "Dành cho quản lý",
    title: "Quản trị quán",
    copy: "Quản lý menu, theo dõi đơn hàng và tổng quan vận hành.",
    cta: "Mở trang quản trị",
    tone: "cream",
  },
];

export default function Home() {
  return (
    <main className="landing-shell">
      <nav className="landing-nav">
        <Link href="/" className="brand" aria-label="Mộc POS">
          MỘC<span>●</span>
        </Link>
        <div className="live-pill"><span /> Hệ thống đang hoạt động</div>
      </nav>

      <section className="landing-hero">
        <p className="kicker">QR ORDER · NHẸ NHÀNG HƠN MỖI NGÀY</p>
        <h1>Một trải nghiệm gọi món<br />gọn gàng cho cả quán.</h1>
        <p className="hero-copy">
          Từ cú quét QR của khách đến màn hình bếp — mọi thứ liền mạch,
          rõ ràng và luôn được cập nhật.
        </p>
      </section>

      <section className="portal-grid" aria-label="Chọn khu vực">
        {portals.map(({ href, icon: Icon, eyebrow, title, copy, cta, tone }) => (
          <Link href={href} key={href} className={`portal-card ${tone}`}>
            <div className="portal-icon"><Icon size={24} strokeWidth={1.8} /></div>
            <div>
              <p className="portal-eyebrow">{eyebrow}</p>
              <h2>{title}</h2>
              <p>{copy}</p>
            </div>
            <span className="portal-cta">{cta}<ArrowRight size={18} /></span>
          </Link>
        ))}
      </section>

      <footer className="landing-footer">
        <span>MỘC POS · 2026</span>
        <span>Đặt món thông minh, phục vụ tận tâm.</span>
      </footer>
    </main>
  );
}
