"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, Search, ShieldCheck } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";

type AuditRow = {
  id: number;
  action: string;
  entity_type: string;
  entity_id: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  created_at: string;
  actor: { name: string; username: string } | null;
};

export default function AuditPage() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [query, setQuery] = useState("");
  const [date, setDate] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    let request = supabase.from("audit_logs")
      .select("*,actor:staff!audit_logs_actor_id_fkey(name,username)")
      .order("created_at", { ascending: false }).limit(500);
    if (date) {
      request = request.gte("created_at", `${date}T00:00:00`).lte("created_at", `${date}T23:59:59.999`);
    }
    const { data, error } = await request;
    if (error) setMessage(error.message); else setRows((data ?? []) as unknown as AuditRow[]);
  }, [date]);

  useEffect(() => { queueMicrotask(load); }, [load]);
  const filtered = useMemo(() => {
    const value = query.trim().toLowerCase();
    return !value ? rows : rows.filter(row =>
      `${row.action} ${row.entity_type} ${row.entity_id ?? ""} ${row.actor?.name ?? ""} ${row.actor?.username ?? ""}`.toLowerCase().includes(value),
    );
  }, [query, rows]);

  return <AdminShell active="/admin/audit">
    <div className="admin-head"><div><p className="section-kicker">Security audit</p><h1 className="page-title">Nhật ký hệ thống.</h1><p className="muted">Lưu vết thay đổi nhạy cảm, chỉ admin được xem.</p></div></div>
    <div className="invoice-head-actions audit-tools"><label className="invoice-search"><Search size={15} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Tìm người dùng, bảng hoặc hành động" /></label><label className="date-filter"><CalendarDays size={15} /><input type="date" value={date} onChange={event => setDate(event.target.value)} /></label></div>
    {message && <p className="order-note">{message}</p>}
    <div className="table-shell"><table className="data-table"><thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Hành động</th><th>Đối tượng</th><th>Chi tiết</th></tr></thead><tbody>{filtered.map(row => <tr key={row.id}><td>{new Date(row.created_at).toLocaleString("vi-VN")}</td><td>{row.actor?.name ?? "Hệ thống"}<div className="muted">{row.actor?.username}</div></td><td><span className="availability"><ShieldCheck size={12} /> {row.action.toUpperCase()}</span></td><td><b>{row.entity_type}</b><div className="muted">{row.entity_id}</div></td><td><details><summary>Xem thay đổi</summary><pre className="audit-json">{JSON.stringify({ before: row.old_data, after: row.new_data }, null, 2)}</pre></details></td></tr>)}</tbody></table>{!filtered.length && <div className="empty-state">Không có bản ghi phù hợp.</div>}</div>
  </AdminShell>;
}
