"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Plus, QrCode, RotateCcw, Trash2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";
import { useWorkspaceSession } from "@/components/workspace-frame";
import { useI18n } from "@/lib/i18n";

type TableStatus = "available" | "occupied" | "paying" | "cleaning";
type TableRow = { id: string; number: string; label: string | null; capacity: number; qr_token: string; status: TableStatus; sort_order: number };
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://qrcode-pos-eta.vercel.app";
export default function TablesPage() {
  const { locale } = useI18n();
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const statusLabels: Record<TableStatus, string> = {
    available: tr("Trống", "Frei"),
    occupied: tr("Đang phục vụ", "Besetzt"),
    paying: tr("Chờ thanh toán", "Zahlung"),
    cleaning: tr("Cần dọn", "Reinigung"),
  };
  const { cache } = useWorkspaceSession();
  const [tables, setTables] = useState<TableRow[]>(() => (cache.get("admin:tables") as TableRow[] | undefined) ?? []);
  const [form, setForm] = useState({ number: "", label: "" });
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("restaurant_tables").select("*").order("sort_order").order("number");
    if (error) setMessage(error.message);
    else {
      const tableRows = (data ?? []) as TableRow[];
      setTables(tableRows);
      cache.set("admin:tables", tableRows);
    }
  }, [cache]);
  useEffect(() => { queueMicrotask(load); }, [load]);

  async function add() {
    if (!form.number.trim()) return;
    const { error } = await supabase.from("restaurant_tables").insert({
      number: form.number.trim(), label: form.label.trim() || null,
      sort_order: tables.length,
    });
    setMessage(error?.message ?? "Đã thêm bàn.");
    if (!error) setForm({ number: "", label: "" });
    await load();
  }

  async function remove(table: TableRow) {
    if (!window.confirm(`Xóa bàn ${table.number}?`)) return;
    const { error } = await supabase.from("restaurant_tables").delete().eq("id", table.id);
    setMessage(error?.message ?? "Đã xóa bàn.");
    await load();
  }

  async function update(table: TableRow, values: Partial<TableRow>) {
    const { error } = await supabase.from("restaurant_tables").update(values).eq("id", table.id);
    setMessage(error?.message ?? "Đã cập nhật bàn.");
    await load();
  }

  async function release(table: TableRow) {
    const { error } = await supabase.rpc("release_restaurant_table", { p_table_id: table.id });
    setMessage(error
      ? (error.message.includes("active order") ? tr("Bàn còn món chưa thanh toán. Hãy thanh toán hoặc hủy đơn trước.", "Der Tisch hat noch offene Artikel.") : error.message)
      : tr("Đã đóng phiên và trả bàn.", "Sitzung geschlossen und Tisch freigegeben."));
    await load();
  }

  return <AdminShell active="/admin/tables">
    <div className="admin-head"><div><p className="section-kicker">Table map</p><h1 className="page-title">{tr("Bàn & QR.", "Tische & QR.")}</h1><p className="muted">{tables.length} {tr("bàn trong hệ thống", "Tische im System")}</p></div></div>
    <section className="management-card table-create-row"><input className="form-input" value={form.number} onChange={event => setForm({ ...form, number: event.target.value })} placeholder={tr("Số bàn", "Tischnummer")} /><input className="form-input" value={form.label} onChange={event => setForm({ ...form, label: event.target.value })} placeholder={tr("Nhãn / khu vực", "Label / Bereich")} /><button className="primary-btn" onClick={add}><Plus size={15} />{tr("Thêm bàn", "Tisch hinzufügen")}</button></section>
    {message && <p className="order-note">{message}</p>}
    <div className="table-card-grid">{tables.map(table => {
      const url = `${siteUrl}/order/${table.qr_token}`;
      return <article className="management-card table-card" key={table.id}><div className="table-card-head"><div><p className={`section-kicker table-status ${table.status}`}>{statusLabels[table.status]}</p><h2>Bàn {table.number}</h2><p className="muted">{table.label || tr("Chưa đặt khu vực", "Kein Bereich")}</p></div><button className="icon-btn danger" onClick={() => remove(table)}><Trash2 size={15} /></button></div><QRCodeSVG value={url} size={130} level="M" /><div className="table-card-fields"><input className="form-input" defaultValue={table.label ?? ""} placeholder={tr("Nhãn / khu vực", "Label / Bereich")} onBlur={event => update(table, { label: event.target.value.trim() || null })} /><div className={`form-input table-status-readonly ${table.status}`}>{statusLabels[table.status]}</div></div><div className="nav-actions"><a className="secondary-btn" href={url} target="_blank"><QrCode size={14} /> Mở menu</a>{table.status !== "available" && <button className="secondary-btn" onClick={() => release(table)}>{table.status === "cleaning" ? <Check size={14} /> : <RotateCcw size={14} />} Trả bàn</button>}</div></article>;
    })}</div>
  </AdminShell>;
}
