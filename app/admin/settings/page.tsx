"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, Plus, Printer, ReceiptText, Save, ShieldCheck, Trash2 } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";

type StoreProfile = { name: string; subtitle: string; address: string; phone: string; currency: string; locale: string; timezone: string };
type ReceiptConfig = { footer_vi: string; footer_de: string; show_logo: boolean; paper_width_mm: number };
type PrinterRow = { id: string; name: string; station: string; device_name: string; paper_width_mm: number; is_active: boolean };
type SecurityConfig = { idle_timeout_minutes: number };
const defaultStore: StoreProfile = { name: "Humami", subtitle: "Sushi Bar", address: "", phone: "", currency: "EUR", locale: "vi", timezone: "Europe/Berlin" };
const defaultReceipt: ReceiptConfig = { footer_vi: "Cảm ơn quý khách!", footer_de: "Vielen Dank!", show_logo: true, paper_width_mm: 80 };

export default function SettingsPage() {
  const { locale } = useI18n();
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const [tab, setTab] = useState<"general" | "receipt" | "printers" | "security">("general");
  const [store, setStore] = useState(defaultStore);
  const [receipt, setReceipt] = useState(defaultReceipt);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [printers, setPrinters] = useState<PrinterRow[]>([]);
  const [newPrinter, setNewPrinter] = useState({ name: "", station: "CASHIER", device_name: "", paper_width_mm: 80 });
  const [security, setSecurity] = useState<SecurityConfig>({ idle_timeout_minutes: 480 });

  const load = useCallback(async () => {
    const [{ data, error }, printerResult] = await Promise.all([
      supabase.from("app_settings").select("key,value"),
      supabase.from("printers").select("*").order("name"),
    ]);
    if (error) { setMessage(error.message); return; }
    setPrinters((printerResult.data ?? []) as PrinterRow[]);
    for (const row of data ?? []) {
      if (row.key === "store_profile") setStore({ ...defaultStore, ...(row.value as StoreProfile) });
      if (row.key === "receipt") setReceipt({ ...defaultReceipt, ...(row.value as ReceiptConfig) });
      if (row.key === "security") setSecurity({ idle_timeout_minutes: Number((row.value as SecurityConfig).idle_timeout_minutes) || 480 });
    }
  }, []);
  useEffect(() => { queueMicrotask(load); }, [load]);

  async function save(key: string, value: object) {
    setSaving(true);
    const { error } = await supabase.rpc("update_app_setting", { p_key: key, p_value: value });
    setMessage(error ? error.message : tr("Đã lưu cấu hình.", "Einstellungen gespeichert."));
    setSaving(false);
  }

  async function addPrinter() {
    if (!newPrinter.name.trim() || !newPrinter.device_name.trim()) return;
    const { error } = await supabase.from("printers").insert(newPrinter);
    if (error) setMessage(error.message);
    else { setNewPrinter({ name: "", station: "CASHIER", device_name: "", paper_width_mm: 80 }); await load(); }
  }

  async function removePrinter(id: string) {
    const { error } = await supabase.from("printers").delete().eq("id", id);
    if (error) setMessage(error.message); else await load();
  }

  return <AdminShell active="/admin/settings">
    <div className="admin-head"><div><p className="section-kicker">System settings</p><h1 className="page-title">{tr("Cấu hình.", "Einstellungen.")}</h1><p className="muted">{tr("Thông tin quán, máy in và hóa đơn", "Restaurant, Drucker und Beleg")}</p></div></div>
    <div className="settings-layout">
      <aside className="settings-tabs">
        <button className={tab === "general" ? "active" : ""} onClick={() => setTab("general")}><Building2 size={17} /><span>{tr("Thông tin quán", "Restaurant")}</span></button>
        <button className={tab === "receipt" ? "active" : ""} onClick={() => setTab("receipt")}><ReceiptText size={17} /><span>{tr("Hóa đơn", "Beleg")}</span></button>
        <button className={tab === "printers" ? "active" : ""} onClick={() => setTab("printers")}><Printer size={17} /><span>{tr("Máy in", "Drucker")}</span></button>
        <button className={tab === "security" ? "active" : ""} onClick={() => setTab("security")}><ShieldCheck size={17} /><span>{tr("Bảo mật", "Sicherheit")}</span></button>
      </aside>
      <section className="settings-panel">
        {tab === "general" && <><header><h2>{tr("Thông tin quán", "Restaurantprofil")}</h2><p>{tr("Hiển thị trên POS và hóa đơn.", "Wird im POS und auf Belegen angezeigt.")}</p></header><div className="settings-form-grid">
          <label>{tr("Tên quán", "Name")}<input value={store.name} onChange={event => setStore({ ...store, name: event.target.value })} /></label>
          <label>{tr("Mô tả", "Untertitel")}<input value={store.subtitle} onChange={event => setStore({ ...store, subtitle: event.target.value })} /></label>
          <label className="wide">{tr("Địa chỉ", "Adresse")}<input value={store.address} onChange={event => setStore({ ...store, address: event.target.value })} /></label>
          <label>{tr("Điện thoại", "Telefon")}<input value={store.phone} onChange={event => setStore({ ...store, phone: event.target.value })} /></label>
          <label>{tr("Múi giờ", "Zeitzone")}<input value={store.timezone} onChange={event => setStore({ ...store, timezone: event.target.value })} /></label>
        </div><button className="primary-btn" disabled={saving} onClick={() => save("store_profile", store)}><Save size={15} />{tr("Lưu thông tin", "Profil speichern")}</button></>}
        {tab === "receipt" && <><header><h2>{tr("Mẫu hóa đơn", "Belegvorlage")}</h2><p>{tr("Nội dung cuối hóa đơn và khổ giấy.", "Fußzeile und Papierbreite.")}</p></header><div className="settings-form-grid">
          <label className="wide">Footer VI<input value={receipt.footer_vi} onChange={event => setReceipt({ ...receipt, footer_vi: event.target.value })} /></label>
          <label className="wide">Footer DE<input value={receipt.footer_de} onChange={event => setReceipt({ ...receipt, footer_de: event.target.value })} /></label>
          <label>{tr("Khổ giấy (mm)", "Papierbreite (mm)")}<select value={receipt.paper_width_mm} onChange={event => setReceipt({ ...receipt, paper_width_mm: Number(event.target.value) })}><option value={58}>58 mm</option><option value={80}>80 mm</option></select></label>
          <label className="settings-check"><input type="checkbox" checked={receipt.show_logo} onChange={event => setReceipt({ ...receipt, show_logo: event.target.checked })} />{tr("Hiển thị logo", "Logo anzeigen")}</label>
        </div><button className="primary-btn" disabled={saving} onClick={() => save("receipt", receipt)}><Save size={15} />{tr("Lưu hóa đơn", "Beleg speichern")}</button></>}
        {tab === "printers" && <><header><h2>{tr("Máy in tại quán", "Lokale Drucker")}</h2><p>{tr("Tên thiết bị phải trùng với tên máy in trong Windows.", "Der Gerätename muss dem Windows-Druckernamen entsprechen.")}</p></header><div className="printer-create-row"><input placeholder={tr("Tên hiển thị", "Anzeigename")} value={newPrinter.name} onChange={event => setNewPrinter({ ...newPrinter, name: event.target.value })} /><input placeholder="Windows device name" value={newPrinter.device_name} onChange={event => setNewPrinter({ ...newPrinter, device_name: event.target.value })} /><select value={newPrinter.station} onChange={event => setNewPrinter({ ...newPrinter, station: event.target.value })}><option value="CASHIER">CASHIER</option></select><select value={newPrinter.paper_width_mm} onChange={event => setNewPrinter({ ...newPrinter, paper_width_mm: Number(event.target.value) })}><option value={58}>58 mm</option><option value={80}>80 mm</option></select><button className="primary-btn" onClick={addPrinter}><Plus size={14} />{tr("Thêm", "Neu")}</button></div><div className="printer-list">{printers.map(row => <div key={row.id}><span><Printer size={16} /></span><p><b>{row.name}</b><small>{row.device_name} · {row.station} · {row.paper_width_mm}mm</small></p><i>{row.is_active ? "ONLINE" : "OFF"}</i><button onClick={() => removePrinter(row.id)}><Trash2 size={14} /></button></div>)}</div></>}
        {tab === "security" && <><header><h2>{tr("Bảo mật phiên đăng nhập", "Sitzungssicherheit")}</h2><p>{tr("Tự đăng xuất tài khoản không hoạt động trên POS.", "Inaktive POS-Sitzungen automatisch abmelden.")}</p></header><div className="settings-form-grid"><label>{tr("Thời gian không hoạt động (phút)", "Inaktivitätszeit (Minuten)")}<input type="number" min={5} max={1440} value={security.idle_timeout_minutes} onChange={event => setSecurity({ idle_timeout_minutes: Math.max(5, Number(event.target.value) || 5) })} /></label></div><button className="primary-btn" disabled={saving} onClick={() => save("security", security)}><Save size={15} />{tr("Lưu bảo mật", "Sicherheit speichern")}</button></>}
        {message && <p className="settings-message">{message}</p>}
      </section>
    </div>
  </AdminShell>;
}
