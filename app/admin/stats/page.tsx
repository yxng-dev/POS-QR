"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CreditCard, ReceiptText, TrendingUp, WalletCards } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { useWorkspaceSession } from "@/components/workspace-frame";

type RangeKey = "today" | "week" | "month" | "year";
type InvoiceRow = {
  id: string;
  total: number;
  payment_method: "cash" | "card" | "bank_transfer";
  paid_at: string;
  invoice_items: Array<{ item_name: string; quantity: number; line_total: number }>;
};
const money = (value: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value / 100);

function startFor(range: RangeKey) {
  const value = new Date();
  value.setHours(0, 0, 0, 0);
  if (range === "week") value.setDate(value.getDate() - 6);
  if (range === "month") value.setDate(1);
  if (range === "year") value.setMonth(0, 1);
  return value;
}

export default function StatsPage() {
  const { locale } = useI18n();
  const { cache } = useWorkspaceSession();
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const [range, setRange] = useState<RangeKey>("today");
  const [rows, setRows] = useState<InvoiceRow[]>(() => (cache.get("stats:today") as InvoiceRow[] | undefined) ?? []);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("invoices")
      .select("id,total,payment_method,paid_at,invoice_items(item_name,quantity,line_total)")
      .is("voided_at", null)
      .gte("paid_at", startFor(range).toISOString())
      .order("paid_at");
    if (error) setMessage(error.message);
    else {
      const invoiceRows = (data ?? []) as unknown as InvoiceRow[];
      setRows(invoiceRows);
      cache.set(`stats:${range}`, invoiceRows);
      setMessage("");
    }
  }, [cache, range]);
  useEffect(() => { queueMicrotask(load); }, [load]);

  const report = useMemo(() => {
    const revenue = rows.reduce((sum, row) => sum + row.total, 0);
    const cash = rows.filter(row => row.payment_method === "cash").reduce((sum, row) => sum + row.total, 0);
    const card = rows.filter(row => row.payment_method === "card").reduce((sum, row) => sum + row.total, 0);
    const buckets = new Map<string, number>();
    rows.forEach(row => {
      const date = new Date(row.paid_at);
      const key = range === "today"
        ? date.toLocaleTimeString("de-DE", { hour: "2-digit" })
        : date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
      buckets.set(key, (buckets.get(key) ?? 0) + row.total);
    });
    const items = new Map<string, { quantity: number; revenue: number }>();
    rows.flatMap(row => row.invoice_items).forEach(item => {
      const current = items.get(item.item_name) ?? { quantity: 0, revenue: 0 };
      items.set(item.item_name, { quantity: current.quantity + item.quantity, revenue: current.revenue + item.line_total });
    });
    return {
      revenue, cash, card,
      average: rows.length ? Math.round(revenue / rows.length) : 0,
      buckets: Array.from(buckets, ([label, value]) => ({ label, value })),
      topItems: Array.from(items, ([name, value]) => ({ name, ...value })).sort((a, b) => b.quantity - a.quantity).slice(0, 6),
    };
  }, [range, rows]);
  const maxBucket = Math.max(...report.buckets.map(bucket => bucket.value), 1);
  function changeRange(value: RangeKey) {
    setRange(value);
    setRows((cache.get(`stats:${value}`) as InvoiceRow[] | undefined) ?? []);
  }

  const cards = [
    { label: tr("Doanh thu", "Umsatz"), value: money(report.revenue), icon: TrendingUp },
    { label: tr("Hóa đơn", "Rechnungen"), value: String(rows.length), icon: ReceiptText },
    { label: tr("Tiền mặt", "Bar"), value: money(report.cash), icon: WalletCards },
    { label: tr("Thẻ", "Karte"), value: money(report.card), icon: CreditCard },
  ];
  return <AdminShell active="/admin/stats">
    <div className="admin-head"><div><p className="section-kicker">{tr("Tổng quan doanh thu", "Umsatzübersicht")}</p><h1 className="page-title">{tr("Doanh thu.", "Umsatz.")}</h1><p className="muted">{tr("Trung bình", "Durchschnitt")} {money(report.average)} / {tr("hóa đơn", "Rechnung")}</p></div><div className="report-range">{(["today", "week", "month", "year"] as RangeKey[]).map(value => <button className={range === value ? "active" : ""} key={value} onClick={() => changeRange(value)}>{value === "today" ? tr("Hôm nay", "Heute") : value === "week" ? tr("7 ngày", "7 Tage") : value === "month" ? tr("Tháng", "Monat") : tr("Năm", "Jahr")}</button>)}</div></div>
    {message && <p className="order-note">{message}</p>}
    <div className="stats-dashboard">{cards.map(({ label, value, icon: Icon }) => <article className="stat-panel" key={label}><Icon size={20} /><span>{label}</span><strong>{value}</strong></article>)}</div>
    <div className="report-grid">
      <section className="revenue-chart"><header><div><p className="section-kicker">{tr("Xu hướng doanh thu", "Umsatzentwicklung")}</p><h2>{tr("Biểu đồ doanh thu", "Umsatzverlauf")}</h2></div><strong>{money(report.revenue)}</strong></header><div className="chart-bars">{report.buckets.length ? report.buckets.map(bucket => <div key={bucket.label}><span style={{ height: `${Math.max(4, bucket.value / maxBucket * 100)}%` }} title={money(bucket.value)} /><small>{bucket.label}</small></div>) : <p>{tr("Chưa có dữ liệu", "Noch keine Daten")}</p>}</div></section>
      <section className="top-items-report"><header><p className="section-kicker">{tr("Bán chạy nhất", "Meistverkauft")}</p><h2>{tr("Món bán chạy", "Bestseller")}</h2></header>{report.topItems.map((item, index) => <div key={item.name}><span>{index + 1}</span><p><b>{item.name}</b><small>{item.quantity} {tr("phần", "Portionen")}</small></p><strong>{money(item.revenue)}</strong></div>)}{!report.topItems.length && <div className="empty-state">{tr("Chưa có dữ liệu", "Noch keine Daten")}</div>}</section>
    </div>
  </AdminShell>;
}
