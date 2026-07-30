"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, QrCode, Trash2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";

type TableRow = { id: string; number: string; qr_token: string; status: "available" | "occupied" };
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://qrcode-pos-eta.vercel.app";

export default function TablesPage() {
  const [tables, setTables] = useState<TableRow[]>([]);
  const [number, setNumber] = useState("");
  const load = useCallback(async () => { const { data } = await supabase.from("restaurant_tables").select("*").order("number"); setTables((data ?? []) as TableRow[]); }, []);
  useEffect(() => { queueMicrotask(load); }, [load]);

  async function add() {
    if (!number.trim()) return;
    await supabase.from("restaurant_tables").insert({ number: number.trim() });
    setNumber("");
    load();
  }

  async function remove(table: TableRow) {
    if (!window.confirm(`Xóa bàn ${table.number}?`)) return;
    await supabase.from("restaurant_tables").delete().eq("id", table.id);
    load();
  }

  return <AdminShell active="/admin/tables">
    <div className="admin-head"><div><p className="section-kicker">Table map</p><h1 className="page-title">Bàn & QR.</h1><p className="muted">{tables.length} bàn trong hệ thống</p></div><div className="nav-actions"><input className="form-input compact-input" value={number} onChange={event => setNumber(event.target.value)} placeholder="Số bàn" /><button className="primary-btn" onClick={add}><Plus size={15} /> Thêm bàn</button></div></div>
    <div className="table-card-grid">{tables.map(table => {
      const url = `${siteUrl}/order/${table.qr_token}`;
      return <article className="management-card table-card" key={table.id}><div><p className="section-kicker">{table.status}</p><h2>Bàn {table.number}</h2></div><QRCodeSVG value={url} size={130} level="M" /><a className="secondary-btn" href={url} target="_blank"><QrCode size={14} /> Mở menu</a><button className="icon-btn danger" onClick={() => remove(table)}><Trash2 size={15} /></button></article>;
    })}</div>
  </AdminShell>;
}
