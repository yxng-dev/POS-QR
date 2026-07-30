"use client";

import { useEffect, useState } from "react";
import { CreditCard, ReceiptText, TrendingUp, WalletCards } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";

const money = (value: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value / 100);

export default function StatsPage() {
  const [stats, setStats] = useState({ revenue: 0, payments: 0, orders: 0, card: 0, cash: 0 });
  useEffect(() => {
    async function load() {
      const since = new Date(); since.setHours(0, 0, 0, 0);
      const [payments, orders] = await Promise.all([
        supabase.from("payments").select("amount,method").gte("paid_at", since.toISOString()),
        supabase.from("orders").select("id").gte("created_at", since.toISOString()),
      ]);
      const rows = payments.data ?? [];
      setStats({
        revenue: rows.reduce((sum, row) => sum + Number(row.amount), 0),
        payments: rows.length,
        orders: orders.data?.length ?? 0,
        card: rows.filter(row => row.method === "card").reduce((sum, row) => sum + Number(row.amount), 0),
        cash: rows.filter(row => row.method === "cash").reduce((sum, row) => sum + Number(row.amount), 0),
      });
    }
    queueMicrotask(load);
  }, []);

  const cards = [
    { label: "Doanh thu hôm nay", value: money(stats.revenue), icon: TrendingUp },
    { label: "Đơn hôm nay", value: String(stats.orders), icon: ReceiptText },
    { label: "Tiền mặt", value: money(stats.cash), icon: WalletCards },
    { label: "Thẻ", value: money(stats.card), icon: CreditCard },
  ];
  return <AdminShell active="/admin/stats"><div className="admin-head"><div><p className="section-kicker">Revenue dashboard</p><h1 className="page-title">Doanh thu.</h1><p className="muted">Tổng quan hoạt động hôm nay</p></div></div><div className="stats-dashboard">{cards.map(({ label, value, icon: Icon }) => <article className="stat-panel" key={label}><Icon size={20} /><span>{label}</span><strong>{value}</strong></article>)}</div></AdminShell>;
}
