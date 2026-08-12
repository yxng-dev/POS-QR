"use client";

import { createContext, useContext, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3, ChefHat, Grid2X2, History, LayoutGrid, Menu,
  Settings, ShoppingCart, Table2, UserRound, Utensils,
} from "lucide-react";
import { useStaffAuth, type StaffProfile } from "@/lib/use-staff-auth";
import type { StaffRole } from "@/lib/role-routes";
import { PaymentRequestListener } from "@/components/payment-request-listener";

type WorkspaceSession = {
  staff: StaffProfile;
  signOut: () => Promise<void>;
  cache: Map<string, unknown>;
};

const WorkspaceSessionContext = createContext<WorkspaceSession | null>(null);

const links: Array<{ href: string; label: string; icon: typeof Grid2X2; roles: StaffRole[] }> = [
  { href: "/tables", label: "Sơ đồ bàn", icon: Table2, roles: ["admin", "waiter", "cashier"] },
  { href: "/pos", label: "Gọi món POS", icon: ShoppingCart, roles: ["admin", "waiter", "cashier"] },
  { href: "/kitchen", label: "Màn hình bếp", icon: ChefHat, roles: ["admin", "kitchen"] },
  { href: "/admin", label: "Thực đơn", icon: Utensils, roles: ["admin"] },
  { href: "/admin/history", label: "Lịch sử hóa đơn", icon: History, roles: ["admin", "cashier"] },
  { href: "/admin/tables", label: "Bàn & QR", icon: LayoutGrid, roles: ["admin"] },
  { href: "/admin/stats", label: "Doanh thu", icon: BarChart3, roles: ["admin"] },
  { href: "/admin/staff", label: "Nhân viên", icon: UserRound, roles: ["admin"] },
  { href: "/admin/settings", label: "Cấu hình", icon: Settings, roles: ["admin"] },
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
  const allowedRoles = allowedByPath[pathname] ?? (pathname.startsWith("/admin") ? ["admin"] : undefined);
  const { staff, loading, signOut } = useStaffAuth(allowedRoles);
  const [cache] = useState(() => new Map<string, unknown>());

  if (loading || !staff) {
    return <main className="auth-loading"><span className="brand">HUMAMI<span>●</span></span><p>Đang xác thực · Authentifizierung…</p></main>;
  }

  const visibleLinks = links.filter(link => link.roles.includes(staff.role));
  const isAdminPage = pathname.startsWith("/admin");

  return (
    <WorkspaceSessionContext.Provider value={{ staff, signOut, cache }}>
      <main className="workspace-shell">
        <nav className="pos-legacy-rail" aria-label="Điều hướng POS">
          <Link className="pos-rail-menu" href="/tables" title="Sơ đồ bàn"><Menu size={23} /></Link>
          <div className="pos-rail-main">
            {visibleLinks.map(({ href, label, icon: Icon }) => {
              const active = href === "/admin" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
              return <Link className={active ? "active" : ""} href={href} key={href} title={label} aria-label={label} prefetch>
                <Icon size={href === "/admin" ? 23 : 21} />
              </Link>;
            })}
          </div>
        </nav>
        <section className={isAdminPage ? "workspace-body pos-module-content" : "workspace-body"}>
          {children}
        </section>
        {staff.role !== "kitchen" && <PaymentRequestListener />}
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
