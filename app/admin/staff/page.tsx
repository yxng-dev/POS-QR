"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Lock, Pencil, Plus, Trash2, Unlock, UserRound } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";
import type { StaffProfile } from "@/lib/use-staff-auth";
import { useI18n } from "@/lib/i18n";

const roles: StaffProfile["role"][] = ["admin", "waiter", "cashier", "kitchen"];
type StaffRow = StaffProfile & { username: string; is_active: boolean };

export default function StaffPage() {
  const { locale } = useI18n();
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [form, setForm] = useState({ username: "", password: "", name: "", role: "waiter" as StaffProfile["role"] });
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const roleLabel = (role: StaffProfile["role"]) => ({
    admin: tr("Quản trị", "Administration"),
    waiter: tr("Phục vụ", "Service"),
    cashier: tr("Thu ngân", "Kasse"),
    kitchen: tr("Bếp", "Küche"),
  })[role];

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("staff").select("id,name,role,username,is_active").order("name");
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
    setMessage(response.ok ? tr(`Đã tạo tài khoản ${form.username}.`, `Konto ${form.username} wurde erstellt.`) : payload.error);
    if (response.ok) { setForm({ username: "", password: "", name: "", role: "waiter" }); await load(); }
    setSaving(false);
  }

  async function updateRole(profile: StaffProfile, role: StaffProfile["role"]) {
    const response = await request("/api/admin/staff", "PATCH", { id: profile.id, role });
    const payload = await response.json();
    setMessage(response.ok ? tr("Đã cập nhật quyền.", "Berechtigung wurde aktualisiert.") : payload.error);
    if (response.ok) await load();
  }

  async function toggleLock(profile: StaffRow) {
    const response = await request("/api/admin/staff", "PATCH", { id: profile.id, is_active: !profile.is_active });
    const payload = await response.json();
    setMessage(response.ok ? (profile.is_active ? tr("Đã khóa tài khoản.", "Konto wurde gesperrt.") : tr("Đã mở tài khoản.", "Konto wurde entsperrt.")) : payload.error);
    if (response.ok) await load();
  }

  async function resetPassword(profile: StaffRow) {
    const password = window.prompt(tr(`Mật khẩu mới cho ${profile.username} (ít nhất 8 ký tự):`, `Neues Passwort für ${profile.username} (mindestens 8 Zeichen):`));
    if (!password) return;
    const response = await request("/api/admin/staff", "PATCH", { id: profile.id, password });
    const payload = await response.json();
    setMessage(response.ok ? tr("Đã đổi mật khẩu.", "Passwort wurde geändert.") : payload.error);
  }

  async function rename(profile: StaffRow) {
    const name = window.prompt(tr(`Tên hiển thị mới cho ${profile.username}:`, `Neuer Anzeigename für ${profile.username}:`), profile.name)?.trim();
    if (!name || name === profile.name) return;
    const response = await request("/api/admin/staff", "PATCH", { id: profile.id, name });
    const payload = await response.json();
    setMessage(response.ok ? tr("Đã đổi tên nhân viên.", "Mitarbeitername wurde geändert.") : payload.error);
    if (response.ok) await load();
  }

  async function remove(profile: StaffProfile) {
    if (!window.confirm(tr(`Xóa tài khoản ${profile.name}?`, `Konto ${profile.name} löschen?`))) return;
    const response = await request("/api/admin/staff", "DELETE", { id: profile.id });
    const payload = await response.json();
    setMessage(response.ok ? tr("Đã xóa tài khoản.", "Konto wurde gelöscht.") : payload.error);
    if (response.ok) await load();
  }

  return <AdminShell active="/admin/staff">
    <div className="admin-head"><div><p className="section-kicker">{tr("Nhân viên & vai trò", "Mitarbeiter & Rollen")}</p><h1 className="page-title">{tr("Nhân viên.", "Mitarbeiter.")}</h1><p className="muted">{staff.length} {tr("tài khoản trong hệ thống", "Konten im System")}</p></div></div>
    <section className="management-card invite-form"><h2>{tr("Tạo tài khoản nhân viên", "Mitarbeiterkonto erstellen")}</h2><p className="muted">{tr("Dùng username nội bộ, không cần Gmail.", "Interner Benutzername, keine E-Mail erforderlich.")}</p><div className="form-grid"><label className="form-group">{tr("Họ tên", "Name")}<input className="form-input" value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label><label className="form-group">{tr("Tên đăng nhập", "Benutzername")}<input className="form-input" autoComplete="off" value={form.username} onChange={event => setForm({ ...form, username: event.target.value.toLowerCase() })} /></label><label className="form-group">{tr("Mật khẩu", "Passwort")}<input className="form-input" type="password" minLength={8} autoComplete="new-password" value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} /></label><label className="form-group">{tr("Vai trò", "Rolle")}<select className="form-input" value={form.role} onChange={event => setForm({ ...form, role: event.target.value as StaffProfile["role"] })}>{roles.map(role => <option value={role} key={role}>{roleLabel(role)}</option>)}</select></label><button className="primary-btn invite-button" disabled={saving} onClick={createStaff}><Plus size={15} />{saving ? "…" : tr("Tạo tài khoản", "Konto erstellen")}</button></div>{message && <p className="order-note">{message}</p>}</section>
    <div className="table-shell staff-table"><table className="data-table"><thead><tr><th>{tr("Nhân viên", "Mitarbeiter")}</th><th>{tr("Tên đăng nhập", "Benutzername")}</th><th>{tr("Vai trò", "Rolle")}</th><th>{tr("Trạng thái", "Status")}</th><th /></tr></thead><tbody>{staff.map(profile => <tr key={profile.id}><td><div className="item-cell"><div className="staff-avatar"><UserRound size={17} /></div><strong>{profile.name}</strong></div></td><td><code>{profile.username}</code></td><td><select className="form-input" value={profile.role} onChange={event => updateRole(profile, event.target.value as StaffProfile["role"])}>{roles.map(role => <option value={role} key={role}>{roleLabel(role)}</option>)}</select></td><td><span className={`availability ${!profile.is_active ? "unavailable" : ""}`}>{profile.is_active ? tr("Hoạt động", "Aktiv") : tr("Đã khóa", "Gesperrt")}</span></td><td><div className="nav-actions"><button className="icon-btn" title={tr("Đổi tên", "Umbenennen")} onClick={() => rename(profile)}><Pencil size={14} /></button><button className="icon-btn" title={tr("Đổi mật khẩu", "Passwort ändern")} onClick={() => resetPassword(profile)}><KeyRound size={14} /></button><button className="icon-btn" title={profile.is_active ? tr("Khóa", "Sperren") : tr("Mở khóa", "Entsperren")} onClick={() => toggleLock(profile)}>{profile.is_active ? <Lock size={14} /> : <Unlock size={14} />}</button><button className="icon-btn danger" title={tr("Xóa", "Löschen")} onClick={() => remove(profile)}><Trash2 size={14} /></button></div></td></tr>)}</tbody></table></div>
  </AdminShell>;
}
