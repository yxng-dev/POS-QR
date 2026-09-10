"use client";

import { createContext, useContext, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3, ChefHat, Grid2X2, History, LayoutGrid, Menu,
  LogOut, MoreHorizontal, Settings, ShoppingCart, Table2, UserRound, Utensils, X,
} from "lucide-react";
import { useStaffAuth, type StaffProfile } from "@/lib/use-staff-auth";
import type { StaffRole } from "@/lib/role-routes";
import { PaymentRequestListener } from "@/components/payment-request-listener";
import { ServiceRequestListener } from "@/components/service-request-listener";
import { useI18n, type Locale } from "@/lib/i18n";

type WorkspaceSession = {
  staff: StaffProfile;
  signOut: () => Promise<void>;
  cache: Map<string, unknown>;
};

const WorkspaceSessionContext = createContext<WorkspaceSession | null>(null);

const links: Array<{ href: string; label: Record<Locale, string>; icon: typeof Grid2X2; roles: StaffRole[] }> = [
  { href: "/tables", label: { vi: "Sơ đồ bàn", de: "Tischplan" }, icon: Table2, roles: ["admin", "waiter", "cashier"] },
  { href: "/pos", label: { vi: "Gọi món POS", de: "POS-Bestellung" }, icon: ShoppingCart, roles: ["admin", "waiter", "cashier"] },
  { href: "/kitchen", label: { vi: "Màn hình bếp", de: "Küchenanzeige" }, icon: ChefHat, roles: ["admin", "kitchen"] },
  { href: "/admin", label: { vi: "Thực đơn", de: "Speisekarte" }, icon: Utensils, roles: ["admin"] },
  { href: "/admin/history", label: { vi: "Lịch sử hóa đơn", de: "Rechnungsverlauf" }, icon: History, roles: ["admin", "cashier"] },
  { href: "/admin/tables", label: { vi: "Bàn & Tablet", de: "Tische & Tablets" }, icon: LayoutGrid, roles: ["admin"] },
  { href: "/admin/stats", label: { vi: "Doanh thu", de: "Umsatz" }, icon: BarChart3, roles: ["admin"] },
  { href: "/admin/staff", label: { vi: "Nhân viên", de: "Mitarbeiter" }, icon: UserRound, roles: ["admin"] },
  { href: "/admin/settings", label: { vi: "Cấu hình", de: "Einstellungen" }, icon: Settings, roles: ["admin"] },
];

const allowedByPath: Record<string, StaffRole[]> = {
  "/tables": ["admin", "waiter", "cashier"],
  "/pos": ["admin", "waiter", "cashier"],
  "/kitchen": ["admin", "kitchen"],
  "/admin": ["admin"],
  "/admin/history": ["admin", "cashier"],
  "/admin/tables": ["admin"],
  "/admin/stats": ["admin"],
  "/admin/staff": ["admin"],
  "/admin/settings": ["admin"],
};

function AuthenticatedWorkspace({ children, pathname }: { children: React.ReactNode; pathname: string }) {
  const { locale } = useI18n();
  const tr = (vi: string, de: string) => locale === "de" ? de : vi;
  const allowedRoles = allowedByPath[pathname] ?? (pathname.startsWith("/admin") ? ["admin"] : undefined);
  const { staff, loading, signOut } = useStaffAuth(allowedRoles);
  const [cache] = useState(() => new Map<string, unknown>());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (loading || !staff) {
    return <main className="auth-loading"><span className="brand">HUMAMI<span>●</span></span><p>{tr("Đang xác thực…", "Authentifizierung…")}</p></main>;
  }

  const visibleLinks = links.filter(link => link.roles.includes(staff.role));
  const mobilePrimaryLinks = visibleLinks.slice(0, 4);
  const mobileExtraLinks = visibleLinks.slice(4);
  const isAdminPage = pathname.startsWith("/admin");

  const isLinkActive = (href: string) => href === "/admin"
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <WorkspaceSessionContext.Provider value={{ staff, signOut, cache }}>
      <main className="workspace-shell">
        <nav className="pos-legacy-rail" aria-label={tr("Điều hướng POS", "POS-Navigation")}>
          <Link className="pos-rail-menu" href="/tables" title={tr("Sơ đồ bàn", "Tischplan")}><Menu size={23} /></Link>
          <div className="pos-rail-main">
            {visibleLinks.map(({ href, label, icon: Icon }) => {
              const active = isLinkActive(href);
              return <Link className={active ? "active" : ""} href={href} key={href} title={label[locale]} aria-label={label[locale]} prefetch>
                <Icon size={href === "/admin" ? 23 : 21} />
              </Link>;
            })}
          </div>
        </nav>
        <section className={isAdminPage ? "workspace-body pos-module-content" : "workspace-body"}>
          {children}
        </section>
        <nav className="workspace-mobile-nav" aria-label={tr("Điều hướng chính", "Hauptnavigation")}>
          {mobilePrimaryLinks.map(({ href, label, icon: Icon }) => (
            <Link className={isLinkActive(href) ? "active" : ""} href={href} key={href} prefetch>
              <Icon size={20} />
              <span>{label[locale]}</span>
            </Link>
          ))}
          {mobileExtraLinks.length > 0 && (
            <button className={mobileMenuOpen ? "active" : ""} type="button" onClick={() => setMobileMenuOpen(true)}>
              <MoreHorizontal size={21} />
              <span>{tr("Thêm", "Mehr")}</span>
            </button>
          )}
        </nav>
        {mobileMenuOpen && (
          <div className="workspace-more-backdrop" role="presentation" onClick={() => setMobileMenuOpen(false)}>
            <section className="workspace-more-sheet" role="dialog" aria-modal="true" aria-label={tr("Các chức năng khác", "Weitere Funktionen")} onClick={event => event.stopPropagation()}>
              <header>
                <div><b>HUMAMI</b><span>{staff.name || staff.username}</span></div>
                <button type="button" aria-label={tr("Đóng menu", "Menü schließen")} onClick={() => setMobileMenuOpen(false)}><X size={20} /></button>
              </header>
              <div className="workspace-more-links">
                {mobileExtraLinks.map(({ href, label, icon: Icon }) => (
                  <Link className={isLinkActive(href) ? "active" : ""} href={href} key={href} prefetch onClick={() => setMobileMenuOpen(false)}>
                    <Icon size={21} /><span>{label[locale]}</span>
                  </Link>
                ))}
              </div>
              <button className="workspace-mobile-logout" type="button" onClick={() => void signOut()}>
                <LogOut size={20} /><span>{tr("Đăng xuất", "Abmelden")}</span>
              </button>
            </section>
          </div>
        )}
        {staff.role !== "kitchen" && <PaymentRequestListener />}
        {staff.role !== "kitchen" && <ServiceRequestListener />}
      </main>
    </WorkspaceSessionContext.Provider>
  );
}

export function WorkspaceFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isWorkspace = pathname === "/tables" || pathname === "/pos" || pathname === "/kitchen" || pathname.startsWith("/admin");
  if (!isWorkspace) return children;
  return <AuthenticatedWorkspace pathname={pathname}>{children}</AuthenticatedWorkspace>;
}

export function useWorkspaceSession() {
  const context = useContext(WorkspaceSessionContext);
  if (!context) throw new Error("useWorkspaceSession must be used inside WorkspaceFrame");
  return context;
}
