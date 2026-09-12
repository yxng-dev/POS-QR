"use client";

import { useCallback, useEffect, useState } from "react";
import { CreditCard, ReceiptText, TrendingUp, WalletCards } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { useWorkspaceSession } from "@/components/workspace-frame";

type RangeKey = "today" | "week" | "month" | "year";
type SalesReport = {
  invoice_count: number; revenue: number; cash: number; card: number; average: number;
  buckets: Array<{ label: string; value: number }>;
  topItems: Array<{ name: string; quantity: number; revenue: number }>;
};
const emptyReport: SalesReport = { invoice_count: 0, revenue: 0, cash: 0, card: 0, average: 0, buckets: [], topItems: [] };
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
  const [report, setReport] = useState<SalesReport>(() => (cache.get("stats-summary:today") as SalesReport | undefined) ?? emptyReport);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      const end = new Date();
      end.setHours(24, 0, 0, 0);
      const { data, error } = await supabase.rpc("get_sales_report", {
        p_from: startFor(range).toISOString(), p_to: end.toISOString(),
        p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, p_hourly: range === "today",
      }).abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (error) setMessage(error.message);
      else {
        const next = data as SalesReport;
        setReport(next);
        cache.set(`stats-summary:${range}`, next);
        setMessage("");
      }
    };
    void load();
    return () => controller.abort();
  }, [cache, range]);
  const maxBucket = Math.max(...report.buckets.map(bucket => bucket.value), 1);
  function changeRange(value: RangeKey) {
    setRange(value);
    setReport((cache.get(`stats-summary:${value}`) as SalesReport | undefined) ?? emptyReport);
  }

  const cards = [
    { label: tr("Doanh thu", "Umsatz"), value: money(report.revenue), icon: TrendingUp },
    { label: tr("Hóa đơn", "Rechnungen"), value: String(report.invoice_count), icon: ReceiptText },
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
