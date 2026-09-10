"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, Plus, Tablet, RotateCcw, Trash2 } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { TabletManager } from "@/components/tablet-manager";
import { supabase } from "@/lib/supabase";
import { useWorkspaceSession } from "@/components/workspace-frame";
import { useI18n } from "@/lib/i18n";

type TableStatus = "available" | "occupied" | "paying" | "cleaning";
type TableRow = { id: string; number: string; label: string | null; capacity: number; status: TableStatus; sort_order: number };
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
    const { data, error } = await supabase.from("restaurant_tables").select("id,number,label,capacity,status,sort_order").order("sort_order").order("number");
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
    setMessage(error?.message ?? tr("Đã thêm bàn.", "Tisch wurde hinzugefügt."));
    if (!error) setForm({ number: "", label: "" });
    await load();
  }

  async function remove(table: TableRow) {
    if (!window.confirm(tr(`Xóa bàn ${table.number}?`, `Tisch ${table.number} löschen?`))) return;
    const { error } = await supabase.from("restaurant_tables").delete().eq("id", table.id);
    setMessage(error?.message ?? tr("Đã xóa bàn.", "Tisch wurde gelöscht."));
    await load();
  }

  async function update(table: TableRow, values: Partial<TableRow>) {
    const { error } = await supabase.from("restaurant_tables").update(values).eq("id", table.id);
    setMessage(error?.message ?? tr("Đã cập nhật bàn.", "Tisch wurde aktualisiert."));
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
    <div className="admin-head"><div><p className="section-kicker">{tr("Sơ đồ bàn", "Tischplan")}</p><h1 className="page-title">{tr("Bàn & Tablet.", "Tische & Tablets.")}</h1><p className="muted">{tables.length} {tr("bàn trong hệ thống", "Tische im System")}</p></div></div>
    <section className="management-card table-create-row"><input className="form-input" value={form.number} onChange={event => setForm({ ...form, number: event.target.value })} placeholder={tr("Số bàn", "Tischnummer")} /><input className="form-input" value={form.label} onChange={event => setForm({ ...form, label: event.target.value })} placeholder={tr("Nhãn / khu vực", "Label / Bereich")} /><button className="primary-btn" onClick={add}><Plus size={15} />{tr("Thêm bàn", "Tisch hinzufügen")}</button></section>
    {message && <p className="order-note">{message}</p>}
    <div className="table-card-grid">{tables.map(table => {
      return <article className="management-card table-card" key={table.id}><div className="table-card-head"><div><p className={`section-kicker table-status ${table.status}`}>{statusLabels[table.status]}</p><h2>{tr("Bàn", "Tisch")} {table.number}</h2><p className="muted">{table.label || tr("Chưa đặt khu vực", "Kein Bereich")}</p></div><button className="icon-btn danger" aria-label={tr(`Xóa bàn ${table.number}`, `Tisch ${table.number} löschen`)} onClick={() => remove(table)}><Trash2 size={15} /></button></div><div className="table-card-fields"><input className="form-input" defaultValue={table.label ?? ""} placeholder={tr("Nhãn / khu vực", "Label / Bereich")} onBlur={event => update(table, { label: event.target.value.trim() || null })} /><div className={`form-input table-status-readonly ${table.status}`}>{statusLabels[table.status]}</div></div><div className="nav-actions"><Link className="secondary-btn" href={{ pathname: "/tablet/setup", query: { table: table.id } }}><Tablet size={14} /> {tr("Thiết lập tablet", "Tablet einrichten")}</Link>{table.status !== "available" && <button className="secondary-btn" onClick={() => release(table)}>{table.status === "cleaning" ? <Check size={14} /> : <RotateCcw size={14} />} {tr("Trả bàn", "Tisch freigeben")}</button>}</div></article>;
    })}</div>
    <TabletManager tables={tables} />
  </AdminShell>;
}
