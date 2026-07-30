"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, ChefHat, Clock3, LogOut, RefreshCw } from "lucide-react";
import { demoOrders } from "@/lib/demo-data";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Order, OrderStatus } from "@/lib/types";
import { LanguageSwitcher } from "@/lib/i18n";
import { useStaffAuth } from "@/lib/use-staff-auth";

const columns: Array<{ status: OrderStatus; title: string; action: string; next: OrderStatus }> = [
  { status: "pending", title: "Chờ xác nhận", action: "Bắt đầu chế biến", next: "cooking" },
  { status: "cooking", title: "Đang chế biến", action: "Đánh dấu đã xong", next: "ready" },
  { status: "ready", title: "Sẵn sàng phục vụ", action: "Đã phục vụ", next: "served" },
];

export default function KitchenPage() {
  const { loading: authLoading, signOut } = useStaffAuth();
  const [orders, setOrders] = useState<Order[]>(demoOrders);
  const [now, setNow] = useState(0);

  const loadOrders = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const { data } = await supabase.from("orders").select("*, table:restaurant_tables(number), order_items(*, menu_item:menu_items(name))").in("status", ["pending", "cooking", "ready"]).order("created_at");
    if (data?.length) setOrders(data as Order[]);
  }, []);

  useEffect(() => {
    queueMicrotask(loadOrders);
    const timer = setInterval(() => setNow(Date.now()), 30000);
    const channel = isSupabaseConfigured
      ? supabase.channel("kitchen-orders").on("postgres_changes", { event: "*", schema: "public", table: "orders" }, loadOrders).on("postgres_changes", { event: "*", schema: "public", table: "order_items" }, loadOrders).subscribe()
      : null;
    return () => { clearInterval(timer); if (channel) supabase.removeChannel(channel); };
  }, [loadOrders]);

  async function move(order: Order, next: OrderStatus) {
    setOrders((current) => next === "served" ? current.filter((x) => x.id !== order.id) : current.map((x) => x.id === order.id ? { ...x, status: next } : x));
    if (isSupabaseConfigured && !order.id.startsWith("DEMO")) {
      await Promise.all([supabase.from("orders").update({ status: next }).eq("id", order.id), supabase.from("order_items").update({ status: next }).eq("order_id", order.id)]);
    }
  }

  if (authLoading) return <main className="auth-loading"><span className="brand">HUMAMI<span>●</span></span><p>Đang xác thực · Authentifizierung…</p></main>;

  return (
    <main className="app-shell">
      <nav className="app-nav"><Link className="brand" href="/">HUMAMI<span>●</span></Link><div className="nav-actions"><LanguageSwitcher /><span className="status-pill"><ChefHat size={14} /> Sushi bar</span><button className="icon-btn" onClick={loadOrders}><RefreshCw size={17} /></button><button className="icon-btn" onClick={signOut} aria-label="Đăng xuất"><LogOut size={17} /></button></div></nav>
      <section className="page-wrap">
        <div className="kds-head">
          <div><p className="section-kicker">Kitchen display</p><h1 className="page-title">Nhịp bếp hôm nay.</h1></div>
          <div className="stats"><div className="stat-card"><span>Đơn đang mở</span><strong>{orders.length}</strong></div><div className="stat-card"><span>Chờ làm</span><strong>{orders.filter((o) => o.status === "pending").length}</strong></div><div className="stat-card"><span>Sẵn sàng</span><strong>{orders.filter((o) => o.status === "ready").length}</strong></div></div>
        </div>
        <div className="order-columns">
          {columns.map((column) => {
            const list = orders.filter((order) => order.status === column.status);
            return <section className="order-column" key={column.status}>
              <div className="column-head"><h2>{column.title}</h2><span>{list.length}</span></div>
              {list.map((order) => {
                const mins = Math.max(1, Math.round((now - new Date(order.created_at).getTime()) / 60000));
                return <article className={`order-card ${column.status}`} key={order.id}>
                  <div className="order-meta"><strong>Bàn {order.table?.number ?? order.table_id}</strong><span><Clock3 size={11} /> {mins} phút</span></div>
                  <ul className="order-items">{order.order_items?.map((item) => <li key={item.id}><div>{item.quantity} × {item.menu_item?.name ?? "Món ăn"}{item.note && <div className="order-note">{item.note}</div>}</div></li>)}</ul>
                  <button className="primary-btn full" onClick={() => move(order, column.next)}>{column.action}<ArrowRight size={15} /></button>
                </article>;
              })}
              {list.length === 0 && <div className="empty-state">Chưa có đơn.</div>}
            </section>;
          })}
        </div>
      </section>
    </main>
  );
}
