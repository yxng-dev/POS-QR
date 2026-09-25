"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Ban, Banknote, CalendarDays, CreditCard, Download, MessageCircle, Printer, ReceiptText, Search, UserRound, X } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { RESTAURANT_TIME_ZONE, restaurantDateKey, restaurantDayBounds } from "@/lib/restaurant-time";
import { useWorkspaceSession } from "@/components/workspace-frame";

type InvoiceItem = {
  id: string;
  item_name: string;
  item_name_de: string | null;
  item_type: string | null;
  quantity: number;
  unit_price: number;
  original_unit_price: number | null;
  item_discount_percent: number;
  item_discount_amount: number;
  note: string | null;
  line_total: number;
};
type Invoice = {
  id: string;
  invoice_number: number;
  subtotal: number;
  discount_percent: number;
  discount_amount: number;
  total: number;
  payment_method: "cash" | "card" | "bank_transfer";
  cash_given: number;
  change_due: number;
  paid_at: string;
  voided_at: string | null;
  void_reason: string | null;
  table: { number: string; label: string | null } | null;
  creator: { name: string } | null;
  invoice_items: InvoiceItem[];
};

const money = (value: number) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value / 100);

function subscribeToRestaurantDate(onChange: () => void) {
  const timer = window.setInterval(onChange, 30_000);
  return () => window.clearInterval(timer);
}

export default function HistoryPage() {
  const { locale } = useI18n();
  const { cache, staff } = useWorkspaceSession();
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const today = useSyncExternalStore(subscribeToRestaurantDate, restaurantDateKey, () => "");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const date = selectedDate ?? today;
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [selected, setSelected] = useState<Invoice | null>(null);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    if (!date) return;
    const bounds = restaurantDayBounds(date);
    const { data, error } = await supabase.from("invoices")
      .select("*,table:restaurant_tables(number,label),creator:staff!invoices_created_by_fkey(name),invoice_items(*)")
      .gte("paid_at", bounds.from).lt("paid_at", bounds.to)
      .order("paid_at", { ascending: false });
    if (error) setMessage(error.message);
    else {
      setMessage("");
      const invoiceRows = (data ?? []) as unknown as Invoice[];
      setInvoices(invoiceRows);
      cache.set(`history:${date}`, invoiceRows);
    }
  }, [cache, date]);

  useEffect(() => { queueMicrotask(load); }, [load]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return invoices;
    return invoices.filter(invoice =>
      String(invoice.invoice_number).includes(normalized) ||
      String(invoice.table?.label || invoice.table?.number || "").toLowerCase().includes(normalized),
    );
  }, [invoices, query]);
  const revenue = filtered.filter(invoice => !invoice.voided_at).reduce((sum, invoice) => sum + invoice.total, 0);
  const selectedFoodQuantity = selected?.invoice_items.reduce(
    (sum, item) => sum + (!["DRINK", "BUFFET"].includes(item.item_type ?? "") ? item.quantity : 0),
    0,
  ) ?? 0;

  async function reprint(invoice: Invoice) {
    const { error } = await supabase.rpc("queue_invoice_print", { p_invoice_id: invoice.id, p_reprint: true });
    setMessage(error ? error.message : tr("Đã đưa hóa đơn vào hàng đợi in.", "Rechnung zur Druckwarteschlange hinzugefügt."));
  }

  async function sendZalo(invoice: Invoice) {
    const { data } = await supabase.auth.getSession();
    const response = await fetch("/api/zalo/send-invoice", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
      body: JSON.stringify({ invoiceId: invoice.id }),
    });
    const payload = await response.json();
    setMessage(response.ok ? tr("Đã gửi hóa đơn qua Zalo.", "Rechnung wurde über Zalo gesendet.") : payload.error || "Zalo error");
  }

  async function downloadPdf(invoice: Invoice) {
    const { data } = await supabase.auth.getSession();
    const response = await fetch(`/api/invoices/${invoice.id}/pdf`, {
      headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` },
    });
    if (!response.ok) {
      const payload = await response.json();
      setMessage(payload.error || "PDF error");
      return;
    }
    const blobUrl = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = `humami-invoice-${invoice.invoice_number}.pdf`;
    link.click();
    URL.revokeObjectURL(blobUrl);
  }

  async function voidInvoice(invoice: Invoice) {
    const reason = window.prompt(tr("Nhập lý do hủy hóa đơn (bắt buộc):", "Stornogrund eingeben (erforderlich):"));
    if (!reason?.trim()) return;
    if (!window.confirm(tr(`Hủy hóa đơn #${invoice.invoice_number}? Dữ liệu vẫn được lưu để kiểm toán.`, `Rechnung #${invoice.invoice_number} stornieren? Die Daten bleiben für die Prüfung erhalten.`))) return;
    const { error } = await supabase.rpc("void_invoice", { p_invoice_id: invoice.id, p_reason: reason.trim() });
    if (error) setMessage(error.message);
    else {
      setSelected(null);
      setMessage(tr("Đã hủy hóa đơn và lưu lịch sử kiểm toán.", "Rechnung storniert und im Prüfprotokoll gespeichert."));
      await load();
    }
  }

  return <AdminShell active="/admin/history">
    <div className="invoice-page-head">
      <div><p className="section-kicker">{tr("Lịch sử hóa đơn", "Rechnungsverlauf")}</p><h1 className="page-title">{tr("Lịch sử hóa đơn.", "Rechnungsverlauf.")}</h1><p className="muted">{filtered.length} {tr("giao dịch", "Transaktionen")}</p></div>
      <div className="invoice-head-actions">
        <label className="invoice-search"><Search size={15} /><input placeholder={tr("Mã hóa đơn hoặc bàn", "Rechnung oder Tisch")} value={query} onChange={event => setQuery(event.target.value)} /></label>
        <label className="date-filter"><CalendarDays size={15} /><input type="date" value={date} onChange={event => { setSelectedDate(event.target.value); setSelected(null); }} /></label>
      </div>
    </div>
    <div className="invoice-overview">
      <article><ReceiptText size={18} /><span>{tr("Tổng hóa đơn", "Rechnungen")}</span><strong>{filtered.length}</strong></article>
      <article><Banknote size={18} /><span>{tr("Doanh thu", "Umsatz")}</span><strong>{money(revenue)}</strong></article>
      <article><CreditCard size={18} /><span>{tr("Thanh toán thẻ", "Kartenzahlung")}</span><strong>{filtered.filter(invoice => invoice.payment_method === "card").length}</strong></article>
    </div>
    {message && <p className="order-note">{message}</p>}
    <section className="invoice-workspace">
      <div className="invoice-list">
        {filtered.map(invoice => <button className={`${selected?.id === invoice.id ? "active" : ""} ${invoice.voided_at ? "voided" : ""}`} key={invoice.id} onClick={() => setSelected(invoice)}>
          <span className="invoice-list-icon"><ReceiptText size={18} /></span>
          <span><b>{tr("Bàn", "Tisch")} {invoice.table?.label || invoice.table?.number || "—"} <small>#HD-{invoice.invoice_number}</small></b><i>{new Date(invoice.paid_at).toLocaleTimeString(locale === "de" ? "de-DE" : "vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: RESTAURANT_TIME_ZONE })} · {invoice.creator?.name || "—"}</i></span>
          <strong>{invoice.voided_at ? tr("ĐÃ HỦY", "STORNIERT") : money(invoice.total)}</strong>
        </button>)}
        {!filtered.length && <div className="empty-state">{tr("Không có hóa đơn trong ngày này.", "Keine Rechnungen an diesem Tag.")}</div>}
      </div>
      <div className={`invoice-panel ${selected ? "open" : ""}`}>
        {selected ? <>
          <header><div><p>RECHNUNG · #HD-{selected.invoice_number}</p><h2>{tr("Bàn", "Tisch")} {selected.table?.label || selected.table?.number}</h2></div><button onClick={() => setSelected(null)}><X size={18} /></button></header>
          <div className="invoice-hero-meta"><span>{new Date(selected.paid_at).toLocaleString(locale === "de" ? "de-DE" : "vi-VN", { timeZone: RESTAURANT_TIME_ZONE })}</span><span><UserRound size={13} /> {selected.creator?.name || "—"}</span><span>{selected.payment_method === "cash" ? <Banknote size={13} /> : <CreditCard size={13} />} {selected.payment_method}</span></div>
          {selected.voided_at && <p className="invoice-void-notice"><Ban size={16} />{tr("Hóa đơn đã hủy", "Rechnung storniert")} · {selected.void_reason}</p>}
          <div className="invoice-snapshot-items">{selected.invoice_items.map(item => <div key={item.id}><span><b>{item.quantity} × {locale === "de" && item.item_name_de ? item.item_name_de : item.item_name}</b>{item.note && <small>{item.note}</small>}<i>{item.item_discount_percent > 0 && <del>{money(item.original_unit_price ?? item.unit_price)}</del>}{money(item.unit_price)}{item.item_discount_percent > 0 && <em>−{item.item_discount_percent}%</em>}</i></span><strong>{money(item.line_total)}</strong></div>)}</div>
          <div className="invoice-calculation">
            <span>{tr("Tổng số món ăn", "Speisen gesamt")}<b>{selectedFoodQuantity}</b></span>
            <span>{tr("Tạm tính", "Zwischensumme")}<b>{money(selected.subtotal)}</b></span>
            <span>{tr("Giảm giá", "Rabatt")} ({selected.discount_percent}%)<b>− {money(selected.discount_amount)}</b></span>
            <strong>{tr("Tổng thanh toán", "Gesamt")}<b>{money(selected.total)}</b></strong>
            {selected.payment_method === "cash" && <><span>{tr("Tiền khách đưa", "Gegeben")}<b>{money(selected.cash_given)}</b></span><span>{tr("Tiền thừa", "Rückgeld")}<b>{money(selected.change_due)}</b></span></>}
          </div>
          <div className="invoice-output-actions"><button className="invoice-print-button" onClick={() => reprint(selected)}><Printer size={16} />{tr("In lại hóa đơn", "Erneut drucken")}</button><button className="secondary-btn" onClick={() => downloadPdf(selected)}><Download size={16} />PDF</button><button className="invoice-zalo-button" onClick={() => sendZalo(selected)}><MessageCircle size={16} />Zalo</button>{staff?.role === "admin" && !selected.voided_at && <button className="danger-btn" onClick={() => voidInvoice(selected)}><Ban size={16} />{tr("Hủy hóa đơn", "Stornieren")}</button>}</div>
        </> : <div className="invoice-placeholder"><ReceiptText size={36} /><p>{tr("Chọn một hóa đơn để xem chi tiết", "Rechnung für Details auswählen")}</p></div>}
      </div>
    </section>
  </AdminShell>;
}
