"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Plus, Trash2, UserRound } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";
import type { StaffProfile } from "@/lib/use-staff-auth";

type StaffInvite = { id: string; email: string; name: string; role: StaffProfile["role"]; token: string; expires_at: string; claimed_at: string | null };
const roles: StaffProfile["role"][] = ["admin", "kitchen", "waiter", "cashier"];

export default function StaffPage() {
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [invites, setInvites] = useState<StaffInvite[]>([]);
  const [form, setForm] = useState({ email: "", name: "", role: "waiter" as StaffProfile["role"] });
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const [profiles, pending] = await Promise.all([
      supabase.from("staff").select("id,name,role").order("name"),
      supabase.from("staff_invites").select("*").order("created_at", { ascending: false }),
    ]);
    setStaff((profiles.data ?? []) as StaffProfile[]);
    setInvites((pending.data ?? []) as StaffInvite[]);
  }, []);
  useEffect(() => { queueMicrotask(load); }, [load]);

  async function invite() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || !form.email || !form.name) return;
    const { error } = await supabase.from("staff_invites").insert({ ...form, created_by: user.id });
    if (error) setMessage(error.message); else { setForm({ email: "", name: "", role: "waiter" }); setMessage("Đã tạo link mời nhân viên."); load(); }
  }

  async function updateRole(profile: StaffProfile, role: StaffProfile["role"]) {
    const { error } = await supabase.from("staff").update({ role }).eq("id", profile.id);
    if (error) setMessage(error.message); else load();
  }

  async function remove(profile: StaffProfile) {
    if (!window.confirm(`Gỡ quyền nhân viên của ${profile.name}?`)) return;
    const { error } = await supabase.from("staff").delete().eq("id", profile.id);
    if (error) setMessage(error.message); else load();
  }

  async function copyInvite(invite: StaffInvite) {
    await navigator.clipboard.writeText(`${window.location.origin}/invite/${invite.token}`);
    setMessage("Đã sao chép link mời.");
  }

  return <AdminShell active="/admin/staff">
    <div className="admin-head"><div><p className="section-kicker">Staff & roles</p><h1 className="page-title">Nhân viên.</h1><p className="muted">{staff.length} tài khoản đang hoạt động</p></div></div>
    <section className="management-card invite-form"><h2>Mời nhân viên</h2><div className="form-grid"><label className="form-group">Họ tên<input className="form-input" value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label><label className="form-group">Email<input className="form-input" type="email" value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} /></label><label className="form-group">Vai trò<select className="form-input" value={form.role} onChange={event => setForm({ ...form, role: event.target.value as StaffProfile["role"] })}>{roles.map(role => <option value={role} key={role}>{role}</option>)}</select></label><button className="primary-btn invite-button" onClick={invite}><Plus size={15} /> Tạo link mời</button></div>{message && <p className="order-note">{message}</p>}</section>
    <div className="table-shell staff-table"><table className="data-table"><thead><tr><th>Nhân viên</th><th>Vai trò</th><th /></tr></thead><tbody>{staff.map(profile => <tr key={profile.id}><td><div className="item-cell"><div className="staff-avatar"><UserRound size={17} /></div><strong>{profile.name}</strong></div></td><td><select className="form-input" value={profile.role} onChange={event => updateRole(profile, event.target.value as StaffProfile["role"])}>{roles.map(role => <option value={role} key={role}>{role}</option>)}</select></td><td><button className="icon-btn danger" onClick={() => remove(profile)}><Trash2 size={14} /></button></td></tr>)}</tbody></table></div>
    {!!invites.filter(invite => !invite.claimed_at).length && <section className="pending-invites"><h3>Link mời đang chờ</h3>{invites.filter(invite => !invite.claimed_at).map(invite => <div className="invite-row" key={invite.id}><span><strong>{invite.name}</strong><small>{invite.email} · {invite.role}</small></span><button className="secondary-btn" onClick={() => copyInvite(invite)}><Copy size={14} /> Sao chép</button></div>)}</section>}
  </AdminShell>;
}
