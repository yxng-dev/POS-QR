"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Plus, QrCode, RotateCcw, Trash2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";
import { useWorkspaceSession } from "@/components/workspace-frame";

type TableStatus = "available" | "occupied" | "paying" | "cleaning";
type TableRow = { id: string; number: string; label: string | null; capacity: number; qr_token: string; status: TableStatus; sort_order: number };
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://qrcode-pos-eta.vercel.app";
const statusLabels: Record<TableStatus, string> = {
  available: "Trống",
  occupied: "Đang phục vụ",
  paying: "Chờ thanh toán",
  cleaning: "Cần dọn",
};

export default function TablesPage() {
  const { cache } = useWorkspaceSession();
  const [tables, setTables] = useState<TableRow[]>(() => (cache.get("admin:tables") as TableRow[] | undefined) ?? []);
  const [form, setForm] = useState({ number: "", label: "", capacity: "4" });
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
      capacity: Math.max(1, Number(form.capacity) || 4), sort_order: tables.length,
    });
    setMessage(error?.message ?? "Đã thêm bàn.");
    if (!error) setForm({ number: "", label: "", capacity: "4" });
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

  return <AdminShell active="/admin/tables">
    <div className="admin-head"><div><p className="section-kicker">Table map</p><h1 className="page-title">Bàn & QR.</h1><p className="muted">{tables.length} bàn trong hệ thống</p></div></div>
    <section className="management-card table-create-row"><input className="form-input" value={form.number} onChange={event => setForm({ ...form, number: event.target.value })} placeholder="Số bàn" /><input className="form-input" value={form.label} onChange={event => setForm({ ...form, label: event.target.value })} placeholder="Nhãn / khu vực" /><input className="form-input" type="number" min="1" value={form.capacity} onChange={event => setForm({ ...form, capacity: event.target.value })} placeholder="Sức chứa" /><button className="primary-btn" onClick={add}><Plus size={15} /> Thêm bàn</button></section>
    {message && <p className="order-note">{message}</p>}
    <div className="table-card-grid">{tables.map(table => {
      const url = `${siteUrl}/order/${table.qr_token}`;
      return <article className="management-card table-card" key={table.id}><div className="table-card-head"><div><p className={`section-kicker table-status ${table.status}`}>{statusLabels[table.status]}</p><h2>Bàn {table.number}</h2><p className="muted">{table.label || "Chưa đặt khu vực"} · {table.capacity} khách</p></div><button className="icon-btn danger" onClick={() => remove(table)}><Trash2 size={15} /></button></div><QRCodeSVG value={url} size={130} level="M" /><div className="table-card-fields"><input className="form-input" defaultValue={table.label ?? ""} placeholder="Nhãn / khu vực" onBlur={event => update(table, { label: event.target.value.trim() || null })} /><input className="form-input" type="number" min="1" defaultValue={table.capacity} onBlur={event => update(table, { capacity: Math.max(1, Number(event.target.value) || 4) })} /><select className="form-input" value={table.status} onChange={event => update(table, { status: event.target.value as TableStatus })}>{Object.entries(statusLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></div><div className="nav-actions"><a className="secondary-btn" href={url} target="_blank"><QrCode size={14} /> Mở menu</a>{table.status !== "available" && <button className="secondary-btn" onClick={() => update(table, { status: "available" })}>{table.status === "cleaning" ? <Check size={14} /> : <RotateCcw size={14} />} Trả bàn</button>}</div></article>;
    })}</div>
  </AdminShell>;
}
