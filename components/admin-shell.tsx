"use client";

import Link from "next/link";
import {
  BarChart3, ChefHat, Grid2X2, History, LayoutGrid, LogOut, Menu,
  Printer, Settings, ShieldCheck, UserRound, Utensils,
} from "lucide-react";
import { LanguageSwitcher } from "@/lib/i18n";
import { useStaffAuth } from "@/lib/use-staff-auth";
import type { StaffRole } from "@/lib/role-routes";

const links: Array<{ href: string; label: string; icon: typeof Grid2X2; roles: StaffRole[] }> = [
  { href: "/pos", label: "POS tại quầy", icon: Grid2X2, roles: ["admin", "waiter", "cashier"] },
  { href: "/admin", label: "Thực đơn", icon: Utensils, roles: ["admin"] },
  { href: "/kitchen", label: "Sushi bar", icon: ChefHat, roles: ["admin", "kitchen"] },
  { href: "/admin/history", label: "Lịch sử hóa đơn", icon: History, roles: ["admin", "cashier"] },
  { href: "/admin/tables", label: "Bàn & QR", icon: LayoutGrid, roles: ["admin"] },
  { href: "/admin/stats", label: "Doanh thu", icon: BarChart3, roles: ["admin"] },
  { href: "/admin/staff", label: "Nhân viên", icon: UserRound, roles: ["admin"] },
  { href: "/admin/audit", label: "Nhật ký hệ thống", icon: ShieldCheck, roles: ["admin"] },
  { href: "/admin/settings", label: "Cấu hình", icon: Settings, roles: ["admin"] },
];

export function AdminShell({ active, children }: { active: string; children: React.ReactNode }) {
  const allowedByPath: Record<string, StaffRole[]> = {
    "/admin": ["admin"],
    "/kitchen": ["admin", "kitchen"],
    "/admin/history": ["admin", "cashier"],
    "/admin/tables": ["admin"],
    "/admin/stats": ["admin"],
    "/admin/staff": ["admin"],
    "/admin/audit": ["admin"],
    "/admin/settings": ["admin"],
  };
  const { staff, loading, signOut } = useStaffAuth(allowedByPath[active] ?? ["admin"]);
  if (loading) return <main className="auth-loading"><span className="brand">HUMAMI<span>●</span></span><p>Đang xác thực · Authentifizierung…</p></main>;

  const visibleLinks = links.filter(link => link.roles.includes(staff?.role ?? "waiter"));

  return (
    <main className="pos-module-shell">
      <nav className="pos-legacy-rail" aria-label="Điều hướng POS">
        <Link className="pos-rail-menu" href="/pos" title="POS"><Menu size={23} /></Link>
        <div className="pos-rail-main">
          {visibleLinks.map(({ href, label, icon: Icon }) => (
            <Link className={active === href ? "active" : ""} href={href} key={href} title={label} aria-label={label}>
              <Icon size={href === "/admin" ? 23 : 21} />
            </Link>
          ))}
          {staff?.role === "admin" && <Link href="/admin/settings" className="printer-online" title="Máy in" aria-label="Máy in"><Printer size={20} /><i /></Link>}
        </div>
        <div className="pos-rail-foot">
          <LanguageSwitcher />
          <button onClick={signOut} title="Đăng xuất" aria-label="Đăng xuất"><LogOut size={21} /></button>
        </div>
      </nav>
      <section className="pos-module-content">
        <header className="pos-module-mobile-head"><Link href="/pos">HUMAMI</Link><span>{staff?.name}</span></header>
        {children}
      </section>
    </main>
  );
}
