"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, ChefHat, Clock3, Flame, LogOut, RefreshCw, Star } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { OrderStatus } from "@/lib/types";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";
import { useStaffAuth } from "@/lib/use-staff-auth";

type KitchenItem = {
  id: string;
  quantity: number;
  note: string | null;
  status: OrderStatus;
  submitted_at: string | null;
  started_at: string | null;
  menu_item: {
    name: string;
    name_de: string | null;
    kitchen_category: string;
    item_type: string;
  } | null;
};
type KitchenOrder = {
  id: string;
  order_number: number;
  table_id: string;
  status: OrderStatus;
  priority: number;
  submitted_at: string | null;
  created_at: string;
  table: { number: string; label: string | null } | null;
  order_items: KitchenItem[];
};

const columns: Array<{ status: OrderStatus; vi: string; de: string; actionVi: string; actionDe: string; next: OrderStatus }> = [
  { status: "pending", vi: "Chờ chế biến", de: "Wartend", actionVi: "Bắt đầu", actionDe: "Starten", next: "cooking" },
  { status: "cooking", vi: "Đang chế biến", de: "In Zubereitung", actionVi: "Hoàn thành", actionDe: "Fertig", next: "ready" },
  { status: "ready", vi: "Sẵn sàng phục vụ", de: "Servierbereit", actionVi: "Đã phục vụ", actionDe: "Serviert", next: "served" },
];

export default function KitchenPage() {
  const { locale } = useI18n();
  const { staff, loading: authLoading, signOut } = useStaffAuth(["admin", "kitchen"]);
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const [orders, setOrders] = useState<KitchenOrder[]>([]);
  const [station, setStation] = useState("ALL");
  const [now, setNow] = useState(0);
  const [updating, setUpdating] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const loadOrders = useCallback(async () => {
    const { data, error } = await supabase
      .from("orders")
      .select("id,order_number,table_id,status,priority,submitted_at,created_at,table:restaurant_tables(number,label),order_items(id,quantity,note,status,submitted_at,started_at,menu_item:menu_items(name,name_de,kitchen_category,item_type))")
      .in("status", ["pending", "cooking", "ready"])
      .order("priority", { ascending: false })
      .order("submitted_at", { ascending: true });
    if (error) setMessage(error.message);
    else setOrders((data ?? []) as unknown as KitchenOrder[]);
  }, []);

  useEffect(() => {
    queueMicrotask(loadOrders);
    queueMicrotask(() => setNow(Date.now()));
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    const channel = supabase.channel("kitchen-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, loadOrders)
      .on("postgres_changes", { event: "*", schema: "public", table: "order_items" }, loadOrders)
      .subscribe();
    return () => { window.clearInterval(timer); supabase.removeChannel(channel); };
  }, [loadOrders]);

  const stations = useMemo(() => {
    const values = new Set<string>();
    orders.forEach(order => order.order_items.forEach(item => values.add(item.menu_item?.kitchen_category || "KITCHEN")));
    return ["ALL", ...Array.from(values).sort()];
  }, [orders]);

  const visibleOrders = useMemo(() => orders.map(order => ({
    ...order,
    order_items: order.order_items.filter(item =>
      ["pending", "cooking", "ready"].includes(item.status) &&
      (station === "ALL" || (item.menu_item?.kitchen_category || "KITCHEN") === station),
    ),
  })).filter(order => order.order_items.length), [orders, station]);

  async function advance(item: KitchenItem, next: OrderStatus) {
    setUpdating(item.id);
    setMessage("");
    const { error } = await supabase.rpc("advance_kitchen_item", { p_order_item_id: item.id, p_next_status: next });
    if (error) setMessage(error.message);
    await loadOrders();
    setUpdating(null);
  }

  async function togglePriority(order: KitchenOrder) {
    const { error } = await supabase.rpc("set_order_priority", { p_order_id: order.id, p_priority: order.priority ? 0 : 1 });
    if (error) setMessage(error.message);
    await loadOrders();
  }

  if (authLoading) return <main className="auth-loading"><span className="brand">HUMAMI<span>●</span></span><p>Đang xác thực · Authentifizierung…</p></main>;

  const allItems = visibleOrders.flatMap(order => order.order_items);
  return (
    <main className="kds-shell">
      <nav className="kds-nav">
        <Link className="kds-brand" href="/kitchen">HUMAMI<span>KDS</span></Link>
        <div className="kds-live"><i /> LIVE · {new Date(now).toLocaleTimeString(locale === "de" ? "de-DE" : "vi-VN", { hour: "2-digit", minute: "2-digit" })}</div>
        <div className="kds-nav-actions"><LanguageSwitcher /><span><ChefHat size={14} /> {staff?.name}</span><button onClick={loadOrders}><RefreshCw size={17} /></button><button onClick={signOut}><LogOut size={17} /></button></div>
      </nav>
      <header className="kds-toolbar">
        <div><p>Kitchen display</p><h1>{tr("Nhịp bếp hôm nay", "Küchenübersicht")}</h1></div>
        <div className="kds-stats"><span><b>{allItems.length}</b>{tr("Món đang mở", "Offene Gerichte")}</span><span><b>{allItems.filter(item => item.status === "pending").length}</b>{tr("Chờ làm", "Wartend")}</span><span><b>{allItems.filter(item => item.status === "ready").length}</b>{tr("Sẵn sàng", "Bereit")}</span></div>
      </header>
      <div className="kds-stations">
        {stations.map(value => <button key={value} className={station === value ? "active" : ""} onClick={() => setStation(value)}>{value === "ALL" ? tr("Tất cả trạm", "Alle Stationen") : value === "BAR" ? "SUSHI · BAR" : value}</button>)}
      </div>
      {message && <p className="kds-error">{message}</p>}
      <section className="kds-board">
        {columns.map(column => {
          const cards = visibleOrders.flatMap(order => order.order_items.filter(item => item.status === column.status).map(item => ({ order, item })));
          return <div className={`kds-column ${column.status}`} key={column.status}>
            <header><span>{tr(column.vi, column.de)}</span><b>{cards.length}</b></header>
            <div className="kds-card-list">
              {cards.map(({ order, item }) => {
                const base = item.submitted_at || order.submitted_at || order.created_at;
                const minutes = Math.max(0, Math.floor((now - new Date(base).getTime()) / 60000));
                const urgent = minutes >= 15 || order.priority > 0;
                const name = locale === "de" && item.menu_item?.name_de ? item.menu_item.name_de : item.menu_item?.name;
                return <article className={`kds-ticket ${urgent ? "urgent" : ""}`} key={item.id}>
                  <div className="kds-ticket-top">
                    <div><small>#{order.order_number}</small><h2>{tr("Bàn", "Tisch")} {order.table?.label || order.table?.number || order.table_id}</h2></div>
                    <button className={order.priority ? "active" : ""} onClick={() => togglePriority(order)} aria-label="Priority"><Star size={16} /></button>
                  </div>
                  <div className="kds-time"><Clock3 size={13} /><b>{minutes} min</b>{urgent && <span><Flame size={12} /> PRIORITY</span>}</div>
                  <div className="kds-dish"><strong>{item.quantity} ×</strong><div><h3>{name || tr("Món ăn", "Gericht")}</h3><small>{item.menu_item?.kitchen_category || "KITCHEN"}</small></div></div>
                  {item.note && <p className="kds-note">“{item.note}”</p>}
                  <button className="kds-advance" disabled={updating === item.id} onClick={() => advance(item, column.next)}>{updating === item.id ? "…" : tr(column.actionVi, column.actionDe)}<ArrowRight size={16} /></button>
                </article>;
              })}
              {!cards.length && <div className="kds-empty"><ChefHat size={25} /><span>{tr("Không có món", "Keine Gerichte")}</span></div>}
            </div>
          </div>;
        })}
      </section>
    </main>
  );
}
