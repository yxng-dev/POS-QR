"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye, Search, X } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";

type Invoice = {
  id: string;
  amount: number;
  method: "cash" | "card" | "bank_transfer";
  paid_at: string;
  order?: {
    id: string;
    created_at: string;
    table?: { number: string } | null;
    order_items?: Array<{ id: string; quantity: number; unit_price: number; note: string | null; menu_item?: { name: string } | null }>;
  } | null;
};

const money = (value: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value / 100);

export default function HistoryPage() {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [selected, setSelected] = useState<Invoice | null>(null);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));

  const load = useCallback(async () => {
    const start = new Date(`${date}T00:00:00`);
    const end = new Date(`${date}T23:59:59.999`);
    const { data, error } = await supabase.from("payments")
      .select("*, order:orders(id,created_at,table:restaurant_tables(number),order_items(id,quantity,unit_price,note,menu_item:menu_items(name)))")
      .gte("paid_at", start.toISOString()).lte("paid_at", end.toISOString())
      .order("paid_at", { ascending: false });
    if (!error) setInvoices((data ?? []) as unknown as Invoice[]);
  }, [date]);

  useEffect(() => { queueMicrotask(load); }, [load]);

  return <AdminShell active="/admin/history">
    <div className="admin-head"><div><p className="section-kicker">Invoice history</p><h1 className="page-title">Lịch sử hóa đơn.</h1><p className="muted">{invoices.length} giao dịch</p></div><label className="date-filter"><Search size={15} /><input type="date" value={date} onChange={event => setDate(event.target.value)} /></label></div>
    <div className="table-shell"><table className="data-table"><thead><tr><th>Mã hóa đơn</th><th>Thời gian</th><th>Bàn</th><th>Thanh toán</th><th>Tổng</th><th /></tr></thead><tbody>{invoices.map(invoice => <tr key={invoice.id}><td><strong>#{invoice.id.slice(0, 8).toUpperCase()}</strong></td><td>{new Date(invoice.paid_at).toLocaleString("de-DE")}</td><td>Bàn {invoice.order?.table?.number ?? "—"}</td><td>{invoice.method}</td><td><strong>{money(invoice.amount)}</strong></td><td><button className="icon-btn" onClick={() => setSelected(invoice)}><Eye size={15} /></button></td></tr>)}</tbody></table></div>
    {!invoices.length && <div className="empty-state">Chưa có hóa đơn trong ngày này.</div>}
    {selected && <div className="modal-backdrop" onClick={() => setSelected(null)}><article className="modal invoice-detail" onClick={event => event.stopPropagation()}><div className="drawer-head"><div><p className="section-kicker">Invoice #{selected.id.slice(0, 8)}</p><h2>Bàn {selected.order?.table?.number}</h2></div><button className="icon-btn" onClick={() => setSelected(null)}><X size={17} /></button></div><div className="invoice-meta"><span>{new Date(selected.paid_at).toLocaleString("de-DE")}</span><span>{selected.method}</span></div><ul className="order-items">{selected.order?.order_items?.map(item => <li key={item.id}><span>{item.quantity} × {item.menu_item?.name}{item.note && <small>{item.note}</small>}</span><strong>{money(item.quantity * item.unit_price)}</strong></li>)}</ul><div className="checkout-summary"><span>Tổng thanh toán</span><strong>{money(selected.amount)}</strong></div></article></div>}
  </AdminShell>;
}
