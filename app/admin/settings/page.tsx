"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, ChefHat, Plus, ReceiptText, Save, Trash2 } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";

type StoreProfile = { name: string; subtitle: string; address: string; phone: string; currency: string; locale: string; timezone: string };
type ReceiptConfig = { footer_vi: string; footer_de: string; show_logo: boolean; paper_width_mm: number };
type KitchenCategory = { id: string; label_vi: string; label_de: string; printer_dest: string; sort_order: number };
const defaultStore: StoreProfile = { name: "Humami", subtitle: "Sushi Bar", address: "", phone: "", currency: "EUR", locale: "vi", timezone: "Europe/Berlin" };
const defaultReceipt: ReceiptConfig = { footer_vi: "Cảm ơn quý khách!", footer_de: "Vielen Dank!", show_logo: true, paper_width_mm: 80 };

export default function SettingsPage() {
  const { locale } = useI18n();
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const [tab, setTab] = useState<"general" | "kitchen" | "receipt">("general");
  const [store, setStore] = useState(defaultStore);
  const [receipt, setReceipt] = useState(defaultReceipt);
  const [kitchen, setKitchen] = useState<KitchenCategory[]>([]);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("app_settings").select("key,value");
    if (error) { setMessage(error.message); return; }
    for (const row of data ?? []) {
      if (row.key === "store_profile") setStore({ ...defaultStore, ...(row.value as StoreProfile) });
      if (row.key === "receipt") setReceipt({ ...defaultReceipt, ...(row.value as ReceiptConfig) });
      if (row.key === "kitchen_categories") setKitchen(((row.value as { items?: KitchenCategory[] }).items ?? []));
    }
  }, []);
  useEffect(() => { queueMicrotask(load); }, [load]);

  async function save(key: string, value: object) {
    setSaving(true);
    const { error } = await supabase.rpc("update_app_setting", { p_key: key, p_value: value });
    setMessage(error ? error.message : tr("Đã lưu cấu hình.", "Einstellungen gespeichert."));
    setSaving(false);
  }

  function addKitchen() {
    setKitchen(current => [...current, { id: `CAT_${Date.now()}`, label_vi: "Danh mục mới", label_de: "Neue Kategorie", printer_dest: "KITCHEN", sort_order: current.length }]);
  }

  return <AdminShell active="/admin/settings">
    <div className="admin-head"><div><p className="section-kicker">System settings</p><h1 className="page-title">{tr("Cấu hình.", "Einstellungen.")}</h1><p className="muted">{tr("Thông tin quán, bếp và hóa đơn", "Restaurant, Küche und Beleg")}</p></div></div>
    <div className="settings-layout">
      <aside className="settings-tabs">
        <button className={tab === "general" ? "active" : ""} onClick={() => setTab("general")}><Building2 size={17} /><span>{tr("Thông tin quán", "Restaurant")}</span></button>
        <button className={tab === "kitchen" ? "active" : ""} onClick={() => setTab("kitchen")}><ChefHat size={17} /><span>{tr("Danh mục bếp", "Küchen-Kategorien")}</span></button>
        <button className={tab === "receipt" ? "active" : ""} onClick={() => setTab("receipt")}><ReceiptText size={17} /><span>{tr("Hóa đơn", "Beleg")}</span></button>
      </aside>
      <section className="settings-panel">
        {tab === "general" && <><header><h2>{tr("Thông tin quán", "Restaurantprofil")}</h2><p>{tr("Hiển thị trên POS và hóa đơn.", "Wird im POS und auf Belegen angezeigt.")}</p></header><div className="settings-form-grid">
          <label>{tr("Tên quán", "Name")}<input value={store.name} onChange={event => setStore({ ...store, name: event.target.value })} /></label>
          <label>{tr("Mô tả", "Untertitel")}<input value={store.subtitle} onChange={event => setStore({ ...store, subtitle: event.target.value })} /></label>
          <label className="wide">{tr("Địa chỉ", "Adresse")}<input value={store.address} onChange={event => setStore({ ...store, address: event.target.value })} /></label>
          <label>{tr("Điện thoại", "Telefon")}<input value={store.phone} onChange={event => setStore({ ...store, phone: event.target.value })} /></label>
          <label>{tr("Múi giờ", "Zeitzone")}<input value={store.timezone} onChange={event => setStore({ ...store, timezone: event.target.value })} /></label>
        </div><button className="primary-btn" disabled={saving} onClick={() => save("store_profile", store)}><Save size={15} />{tr("Lưu thông tin", "Profil speichern")}</button></>}
        {tab === "kitchen" && <><header className="settings-section-head"><div><h2>{tr("Danh mục in bếp", "Küchen-Kategorien")}</h2><p>{tr("Mỗi danh mục có thể chuyển tới bếp hoặc bar.", "Jede Kategorie wird an Küche oder Bar gesendet.")}</p></div><button className="secondary-btn" onClick={addKitchen}><Plus size={14} />{tr("Thêm", "Neu")}</button></header><div className="kitchen-setting-list">{kitchen.map((row, index) => <div key={row.id}><input value={row.id} onChange={event => setKitchen(current => current.map((item, i) => i === index ? { ...item, id: event.target.value } : item))} /><input value={row.label_vi} onChange={event => setKitchen(current => current.map((item, i) => i === index ? { ...item, label_vi: event.target.value } : item))} /><input value={row.label_de} onChange={event => setKitchen(current => current.map((item, i) => i === index ? { ...item, label_de: event.target.value } : item))} /><select value={row.printer_dest} onChange={event => setKitchen(current => current.map((item, i) => i === index ? { ...item, printer_dest: event.target.value } : item))}><option value="KITCHEN">KITCHEN</option><option value="BAR">BAR</option></select><button onClick={() => setKitchen(current => current.filter((_, i) => i !== index))}><Trash2 size={14} /></button></div>)}</div><button className="primary-btn" disabled={saving} onClick={() => save("kitchen_categories", { items: kitchen.map((row, index) => ({ ...row, sort_order: index })) })}><Save size={15} />{tr("Lưu danh mục", "Kategorien speichern")}</button></>}
        {tab === "receipt" && <><header><h2>{tr("Mẫu hóa đơn", "Belegvorlage")}</h2><p>{tr("Nội dung cuối hóa đơn và khổ giấy.", "Fußzeile und Papierbreite.")}</p></header><div className="settings-form-grid">
          <label className="wide">Footer VI<input value={receipt.footer_vi} onChange={event => setReceipt({ ...receipt, footer_vi: event.target.value })} /></label>
          <label className="wide">Footer DE<input value={receipt.footer_de} onChange={event => setReceipt({ ...receipt, footer_de: event.target.value })} /></label>
          <label>{tr("Khổ giấy (mm)", "Papierbreite (mm)")}<select value={receipt.paper_width_mm} onChange={event => setReceipt({ ...receipt, paper_width_mm: Number(event.target.value) })}><option value={58}>58 mm</option><option value={80}>80 mm</option></select></label>
          <label className="settings-check"><input type="checkbox" checked={receipt.show_logo} onChange={event => setReceipt({ ...receipt, show_logo: event.target.checked })} />{tr("Hiển thị logo", "Logo anzeigen")}</label>
        </div><button className="primary-btn" disabled={saving} onClick={() => save("receipt", receipt)}><Save size={15} />{tr("Lưu hóa đơn", "Beleg speichern")}</button></>}
        {message && <p className="settings-message">{message}</p>}
      </section>
    </div>
  </AdminShell>;
}
