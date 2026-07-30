"use client";

import { useCallback, useEffect, useState } from "react";
import { Banknote, CheckCircle2, CreditCard, RefreshCw } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";
import type { Order, OrderStatus } from "@/lib/types";

type DetailedOrder = Omit<Order, "order_items"> & { total?: number; order_items?: Array<{ id: string; quantity: number; note: string | null; status: OrderStatus; unit_price: number; menu_item?: { name: string } | null }> };
const money = (value: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value / 100);
const statuses: OrderStatus[] = ["pending", "confirmed", "cooking", "ready", "served", "paid", "cancelled"];

export default function OrdersPage() {
  const [orders, setOrders] = useState<DetailedOrder[]>([]);
  const [filter, setFilter] = useState<OrderStatus | "all">("all");

  const load = useCallback(async () => {
    let query = supabase.from("orders").select("*, table:restaurant_tables(number), order_items(*, menu_item:menu_items(name))").order("created_at", { ascending: false }).limit(100);
    if (filter !== "all") query = query.eq("status", filter);
    const { data } = await query;
    setOrders((data ?? []) as DetailedOrder[]);
  }, [filter]);

  useEffect(() => { queueMicrotask(load); }, [load]);

  async function updateStatus(order: DetailedOrder, status: OrderStatus) {
    await Promise.all([
      supabase.from("orders").update({ status }).eq("id", order.id),
      supabase.from("order_items").update({ status }).eq("order_id", order.id),
    ]);
    load();
  }

  async function pay(order: DetailedOrder, method: "cash" | "card") {
    const amount = order.order_items?.reduce((sum, item) => sum + item.unit_price * item.quantity, 0) ?? 0;
    const { error } = await supabase.from("payments").insert({ order_id: order.id, method, amount });
    if (!error) await updateStatus(order, "paid");
  }

  return <AdminShell active="/admin/orders">
    <div className="admin-head"><div><p className="section-kicker">Order management</p><h1 className="page-title">Đơn hàng.</h1><p className="muted">{orders.length} đơn gần nhất</p></div><button className="secondary-btn" onClick={load}><RefreshCw size={15} /> Làm mới</button></div>
    <div className="tabs"><button className={`tab ${filter === "all" ? "active" : ""}`} onClick={() => setFilter("all")}>Tất cả</button>{statuses.map(status => <button className={`tab ${filter === status ? "active" : ""}`} onClick={() => setFilter(status)} key={status}>{status}</button>)}</div>
    <div className="admin-card-grid">{orders.map(order => {
      const total = order.order_items?.reduce((sum, item) => sum + item.unit_price * item.quantity, 0) ?? 0;
      return <article className="management-card" key={order.id}><div className="order-meta"><strong>Bàn {order.table?.number}</strong><span>{new Date(order.created_at).toLocaleString("de-DE")}</span></div><span className={`availability ${order.status === "cancelled" ? "unavailable" : ""}`}>{order.status}</span><ul className="order-items">{order.order_items?.map(item => <li key={item.id}>{item.quantity} × {item.menu_item?.name}</li>)}</ul><div className="checkout-summary"><span>Tổng</span><strong>{money(total)}</strong></div>{order.status !== "paid" && order.status !== "cancelled" && <div className="payment-actions"><button className="secondary-btn" onClick={() => pay(order, "cash")}><Banknote size={14} /> Tiền mặt</button><button className="secondary-btn" onClick={() => pay(order, "card")}><CreditCard size={14} /> Thẻ</button></div>}<select className="form-input" value={order.status} onChange={event => updateStatus(order, event.target.value as OrderStatus)}>{statuses.map(status => <option value={status} key={status}>{status}</option>)}</select></article>;
    })}</div>
    {!orders.length && <div className="empty-state"><CheckCircle2 size={28} /> Chưa có đơn phù hợp.</div>}
  </AdminShell>;
}
