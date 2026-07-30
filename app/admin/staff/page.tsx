"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, UserRound } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";
import type { StaffProfile } from "@/lib/use-staff-auth";

const roles: StaffProfile["role"][] = ["admin", "kitchen", "waiter", "cashier"];
type StaffRow = StaffProfile & { username?: string };

export default function StaffPage() {
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [form, setForm] = useState({ username: "", password: "", name: "", role: "waiter" as StaffProfile["role"] });
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("staff").select("id,name,role").order("name");
    if (error) setMessage(error.message); else setStaff((data ?? []) as StaffRow[]);
  }, []);
  useEffect(() => { queueMicrotask(load); }, [load]);

  async function request(path: string, method: string, body: object) {
    const { data } = await supabase.auth.getSession();
    return fetch(path, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
      body: JSON.stringify(body),
    });
  }

  async function createStaff() {
    if (!form.username.trim() || !form.name.trim() || form.password.length < 8) return;
    setSaving(true);
    const response = await request("/api/admin/staff", "POST", form);
    const payload = await response.json();
    setMessage(response.ok ? `Đã tạo tài khoản ${form.username}.` : payload.error);
    if (response.ok) { setForm({ username: "", password: "", name: "", role: "waiter" }); await load(); }
    setSaving(false);
  }

  async function updateRole(profile: StaffProfile, role: StaffProfile["role"]) {
    const { error } = await supabase.from("staff").update({ role }).eq("id", profile.id);
    setMessage(error?.message ?? "Đã cập nhật quyền.");
    await load();
  }

  async function remove(profile: StaffProfile) {
    if (!window.confirm(`Xóa tài khoản ${profile.name}?`)) return;
    const response = await request("/api/admin/staff", "DELETE", { id: profile.id });
    const payload = await response.json();
    setMessage(response.ok ? "Đã xóa tài khoản." : payload.error);
    if (response.ok) await load();
  }

  return <AdminShell active="/admin/staff">
    <div className="admin-head"><div><p className="section-kicker">Staff & roles</p><h1 className="page-title">Nhân viên.</h1><p className="muted">{staff.length} tài khoản đang hoạt động</p></div></div>
    <section className="management-card invite-form"><h2>Tạo tài khoản nhân viên</h2><p className="muted">Dùng username nội bộ, không cần Gmail.</p><div className="form-grid"><label className="form-group">Họ tên<input className="form-input" value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label><label className="form-group">Username<input className="form-input" autoComplete="off" value={form.username} onChange={event => setForm({ ...form, username: event.target.value.toLowerCase() })} /></label><label className="form-group">Mật khẩu<input className="form-input" type="password" minLength={8} autoComplete="new-password" value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} /></label><label className="form-group">Vai trò<select className="form-input" value={form.role} onChange={event => setForm({ ...form, role: event.target.value as StaffProfile["role"] })}>{roles.map(role => <option value={role} key={role}>{role}</option>)}</select></label><button className="primary-btn invite-button" disabled={saving} onClick={createStaff}><Plus size={15} />{saving ? "…" : "Tạo tài khoản"}</button></div>{message && <p className="order-note">{message}</p>}</section>
    <div className="table-shell staff-table"><table className="data-table"><thead><tr><th>Nhân viên</th><th>Vai trò</th><th /></tr></thead><tbody>{staff.map(profile => <tr key={profile.id}><td><div className="item-cell"><div className="staff-avatar"><UserRound size={17} /></div><strong>{profile.name}</strong></div></td><td><select className="form-input" value={profile.role} onChange={event => updateRole(profile, event.target.value as StaffProfile["role"])}>{roles.map(role => <option value={role} key={role}>{role}</option>)}</select></td><td><button className="icon-btn danger" onClick={() => remove(profile)}><Trash2 size={14} /></button></td></tr>)}</tbody></table></div>
  </AdminShell>;
}
