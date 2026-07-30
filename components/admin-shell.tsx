"use client";

import Link from "next/link";
import { BarChart3, ChefHat, History, LayoutGrid, LogOut, ReceiptText, ShoppingBag, Users, UtensilsCrossed } from "lucide-react";
import { LanguageSwitcher } from "@/lib/i18n";
import { useStaffAuth } from "@/lib/use-staff-auth";

const links = [
  { href: "/pos", label: "POS tại quầy", icon: ShoppingBag },
  { href: "/admin", label: "Thực đơn", icon: UtensilsCrossed },
  { href: "/kitchen", label: "Sushi bar", icon: ChefHat },
  { href: "/admin/orders", label: "Đơn hàng", icon: ReceiptText },
  { href: "/admin/history", label: "Lịch sử hóa đơn", icon: History },
  { href: "/admin/tables", label: "Bàn & QR", icon: LayoutGrid },
  { href: "/admin/stats", label: "Doanh thu", icon: BarChart3 },
  { href: "/admin/staff", label: "Nhân viên", icon: Users },
];

export function AdminShell({ active, children }: { active: string; children: React.ReactNode }) {
  const { staff, loading, signOut } = useStaffAuth();
  if (loading) return <main className="auth-loading"><span className="brand">HUMAMI<span>●</span></span><p>Đang xác thực · Authentifizierung…</p></main>;

  return (
    <main className="app-shell">
      <nav className="app-nav"><Link className="brand" href="/">HUMAMI<span>●</span></Link><div className="nav-actions"><LanguageSwitcher /><span className="status-pill">{staff?.name} · {staff?.role}</span><button className="secondary-btn" onClick={signOut}><LogOut size={14} /> Đăng xuất</button></div></nav>
      <div className="admin-layout">
        <aside className="sidebar">{links.map(({ href, label, icon: Icon }) => <Link className={active === href ? "active" : ""} href={href} key={href}><Icon size={16} />{label}</Link>)}</aside>
        <section className="admin-content">{children}</section>
      </div>
    </main>
  );
}
