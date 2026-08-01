"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, ChefHat, Plus, Printer, ReceiptText, RefreshCw, Save, ShieldCheck, Trash2 } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";

type StoreProfile = { name: string; subtitle: string; address: string; phone: string; currency: string; locale: string; timezone: string };
type ReceiptConfig = { footer_vi: string; footer_de: string; show_logo: boolean; paper_width_mm: number };
type PrinterRow = { id: string; name: string; station: string; device_name: string; paper_width_mm: number; is_active: boolean };
type PrintJobRow = { id: string; job_type: string; station: string; status: "queued" | "processing" | "done" | "failed"; attempts: number; error_message: string | null; created_at: string };
type SecurityConfig = { idle_timeout_minutes: number };
type KitchenCategory = { id: string; label_vi: string; label_de: string; printer_dest: string; sort_order: number };
type WindowsPrinter = { name: string; display_name: string; description: string; status: number; is_default: boolean };
const defaultStore: StoreProfile = { name: "Humami", subtitle: "Sushi Bar", address: "", phone: "", currency: "EUR", locale: "vi", timezone: "Europe/Berlin" };
const defaultReceipt: ReceiptConfig = { footer_vi: "Cảm ơn quý khách!", footer_de: "Vielen Dank!", show_logo: true, paper_width_mm: 80 };

export default function SettingsPage() {
  const { locale } = useI18n();
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const [tab, setTab] = useState<"general" | "receipt" | "kitchen" | "printers" | "security">("general");
  const [store, setStore] = useState(defaultStore);
  const [receipt, setReceipt] = useState(defaultReceipt);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [printers, setPrinters] = useState<PrinterRow[]>([]);
  const [printJobs, setPrintJobs] = useState<PrintJobRow[]>([]);
  const [newPrinter, setNewPrinter] = useState({ name: "", station: "CASHIER", device_name: "", paper_width_mm: 80 });
  const [security, setSecurity] = useState<SecurityConfig>({ idle_timeout_minutes: 480 });
  const [kitchenCategories, setKitchenCategories] = useState<KitchenCategory[]>([]);
  const [windowsPrinters, setWindowsPrinters] = useState<WindowsPrinter[]>([]);
  const [scanningPrinters, setScanningPrinters] = useState(false);

  const load = useCallback(async () => {
    const [{ data, error }, printerResult, jobResult] = await Promise.all([
      supabase.from("app_settings").select("key,value"),
      supabase.from("printers").select("*").order("name"),
      supabase.from("print_jobs").select("id,job_type,station,status,attempts,error_message,created_at").order("created_at", { ascending: false }).limit(12),
    ]);
    if (error) { setMessage(error.message); return; }
    setPrinters((printerResult.data ?? []) as PrinterRow[]);
    setPrintJobs((jobResult.data ?? []) as PrintJobRow[]);
    for (const row of data ?? []) {
      if (row.key === "store_profile") setStore({ ...defaultStore, ...(row.value as StoreProfile) });
      if (row.key === "receipt") setReceipt({ ...defaultReceipt, ...(row.value as ReceiptConfig) });
      if (row.key === "security") setSecurity({ idle_timeout_minutes: Number((row.value as SecurityConfig).idle_timeout_minutes) || 480 });
      if (row.key === "kitchen_categories") setKitchenCategories(((row.value as { items?: KitchenCategory[] }).items ?? []).sort((a, b) => a.sort_order - b.sort_order));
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
    const { error: deactivateError } = await supabase.from("printers").update({ is_active: false }).eq("station", newPrinter.station).eq("is_active", true);
    if (deactivateError) { setMessage(deactivateError.message); return; }
    const { error } = await supabase.from("printers").insert(newPrinter);
    if (error) setMessage(error.message);
    else { setNewPrinter({ name: "", station: "CASHIER", device_name: "", paper_width_mm: 80 }); await load(); }
  }

  async function removePrinter(id: string) {
    const { error } = await supabase.from("printers").delete().eq("id", id);
    if (error) setMessage(error.message); else await load();
  }

  async function scanWindowsPrinters() {
    setScanningPrinters(true);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch("http://127.0.0.1:17831/printers", { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = await response.json() as { printers?: WindowsPrinter[] };
      const found = result.printers ?? [];
      setWindowsPrinters(found);
      const preferred = found.find(printer => printer.is_default) ?? found[0];
      if (preferred) setNewPrinter(current => ({
        ...current,
        name: current.name || preferred.display_name,
        device_name: preferred.name,
      }));
      setMessage(found.length
        ? tr(`Đã tìm thấy ${found.length} máy in Windows.`, `${found.length} Windows-Drucker gefunden.`)
        : tr("Windows không có máy in nào.", "Keine Windows-Drucker gefunden."));
    } catch {
      setWindowsPrinters([]);
      setMessage(tr("Không kết nối được Humami Print Bridge. Hãy mở bridge trên máy Windows rồi quét lại.", "Humami Print Bridge ist nicht erreichbar. Starten Sie die Bridge und versuchen Sie es erneut."));
    } finally {
      window.clearTimeout(timeout);
      setScanningPrinters(false);
    }
  }

  async function togglePrinter(row: PrinterRow) {
    if (!row.is_active) {
      const { error: deactivateError } = await supabase.from("printers").update({ is_active: false }).eq("station", row.station).neq("id", row.id);
      if (deactivateError) { setMessage(deactivateError.message); return; }
    }
    const { error } = await supabase.from("printers").update({ is_active: !row.is_active }).eq("id", row.id);
    if (error) setMessage(error.message); else await load();
  }

  async function retryPrintJob(job: PrintJobRow) {
    const { error } = await supabase.from("print_jobs").update({
      status: "queued", attempts: 0, error_message: null, started_at: null, finished_at: null,
    }).eq("id", job.id);
    if (error) setMessage(error.message); else await load();
  }

  function addKitchenCategory() {
    const next = kitchenCategories.length + 1;
    setKitchenCategories(current => [...current, { id: `GROUP_${next}`, label_vi: `Nhóm ${next}`, label_de: `Gruppe ${next}`, printer_dest: "KITCHEN", sort_order: current.length }]);
  }

  return <AdminShell active="/admin/settings">
    <div className="admin-head"><div><p className="section-kicker">System settings</p><h1 className="page-title">{tr("Cấu hình.", "Einstellungen.")}</h1><p className="muted">{tr("Thông tin quán, máy in và hóa đơn", "Restaurant, Drucker und Beleg")}</p></div></div>
    <div className="settings-layout">
      <aside className="settings-tabs">
        <button className={tab === "general" ? "active" : ""} onClick={() => setTab("general")}><Building2 size={17} /><span>{tr("Thông tin quán", "Restaurant")}</span></button>
        <button className={tab === "receipt" ? "active" : ""} onClick={() => setTab("receipt")}><ReceiptText size={17} /><span>{tr("Hóa đơn", "Beleg")}</span></button>
        <button className={tab === "kitchen" ? "active" : ""} onClick={() => setTab("kitchen")}><ChefHat size={17} /><span>{tr("Nhóm bếp / bar", "Küche / Bar")}</span></button>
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
        {tab === "kitchen" && <><header><h2>{tr("Nhóm in bếp / bar", "Druckgruppen Küche / Bar")}</h2><p>{tr("Mỗi món sẽ được chuyển tới đúng trạm in.", "Jeder Artikel wird an die richtige Druckstation gesendet.")}</p></header><div className="kitchen-category-list">{kitchenCategories.map((category, index) => <div key={`${category.id}-${index}`}><input value={category.id} onChange={event => setKitchenCategories(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, id: event.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_") } : item))} /><input value={category.label_vi} onChange={event => setKitchenCategories(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, label_vi: event.target.value } : item))} /><input value={category.label_de} onChange={event => setKitchenCategories(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, label_de: event.target.value } : item))} /><select value={category.printer_dest} onChange={event => setKitchenCategories(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, printer_dest: event.target.value } : item))}><option value="KITCHEN">KITCHEN</option><option value="BAR">BAR</option><option value="CASHIER">CASHIER</option></select><button onClick={() => setKitchenCategories(current => current.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={14} /></button></div>)}</div><div className="settings-inline-actions"><button className="secondary-btn" onClick={addKitchenCategory}><Plus size={14} />{tr("Thêm nhóm", "Gruppe hinzufügen")}</button><button className="primary-btn" disabled={saving} onClick={() => save("kitchen_categories", { items: kitchenCategories.map((item, index) => ({ ...item, sort_order: index })) })}><Save size={15} />{tr("Lưu nhóm bếp", "Druckgruppen speichern")}</button></div></>}
        {tab === "printers" && <><header><div className="printer-header-row"><div><h2>{tr("Máy in tại quán", "Lokale Drucker")}</h2><p>{tr("Quét máy in đã cài trên Windows hoặc nhập tên thiết bị thủ công.", "Installierte Windows-Drucker scannen oder den Gerätenamen manuell eingeben.")}</p></div><button className="secondary-btn" disabled={scanningPrinters} onClick={scanWindowsPrinters}><RefreshCw size={14} className={scanningPrinters ? "spin" : ""} />{scanningPrinters ? tr("Đang quét...", "Suche...") : tr("Quét máy in Windows", "Windows-Drucker scannen")}</button></div></header><div className="printer-create-row"><input placeholder={tr("Tên hiển thị", "Anzeigename")} value={newPrinter.name} onChange={event => setNewPrinter({ ...newPrinter, name: event.target.value })} />{windowsPrinters.length > 0 ? <select aria-label="Windows device name" value={newPrinter.device_name} onChange={event => { const selected = windowsPrinters.find(printer => printer.name === event.target.value); setNewPrinter(current => ({ ...current, device_name: event.target.value, name: current.name || selected?.display_name || event.target.value })); }}><option value="">{tr("Chọn máy in Windows", "Windows-Drucker wählen")}</option>{windowsPrinters.map(printer => <option key={printer.name} value={printer.name}>{printer.display_name}{printer.is_default ? tr(" (mặc định)", " (Standard)") : ""}</option>)}</select> : <input placeholder="Windows device name" value={newPrinter.device_name} onChange={event => setNewPrinter({ ...newPrinter, device_name: event.target.value })} />}<select value={newPrinter.station} onChange={event => setNewPrinter({ ...newPrinter, station: event.target.value })}><option value="CASHIER">CASHIER</option><option value="KITCHEN">KITCHEN</option><option value="BAR">BAR</option></select><select value={newPrinter.paper_width_mm} onChange={event => setNewPrinter({ ...newPrinter, paper_width_mm: Number(event.target.value) })}><option value={58}>58 mm</option><option value={80}>80 mm</option></select><button className="primary-btn" onClick={addPrinter}><Plus size={14} />{tr("Thêm", "Neu")}</button></div><div className="printer-list">{printers.map(row => <div key={row.id}><span><Printer size={16} /></span><p><b>{row.name}</b><small>{row.device_name} · {row.station} · {row.paper_width_mm}mm</small></p><button className={`printer-state ${row.is_active ? "online" : ""}`} onClick={() => togglePrinter(row)}>{row.is_active ? "ONLINE" : "OFF"}</button><button onClick={() => removePrinter(row.id)}><Trash2 size={14} /></button></div>)}</div><div className="print-jobs-head"><h3>{tr("Lệnh in gần đây", "Letzte Druckaufträge")}</h3><button className="secondary-btn" onClick={load}>{tr("Làm mới", "Aktualisieren")}</button></div><div className="print-job-list">{printJobs.map(job => <div key={job.id}><i className={job.status}>{job.status}</i><p><b>{job.job_type} · {job.station}</b><small>{new Date(job.created_at).toLocaleString(locale === "de" ? "de-DE" : "vi-VN")}{job.error_message ? ` · ${job.error_message}` : ""}</small></p>{job.status === "failed" && <button onClick={() => retryPrintJob(job)}>{tr("Thử lại", "Wiederholen")}</button>}</div>)}</div></>}
        {tab === "security" && <><header><h2>{tr("Bảo mật phiên đăng nhập", "Sitzungssicherheit")}</h2><p>{tr("Tự đăng xuất tài khoản không hoạt động trên POS.", "Inaktive POS-Sitzungen automatisch abmelden.")}</p></header><div className="settings-form-grid"><label>{tr("Thời gian không hoạt động (phút)", "Inaktivitätszeit (Minuten)")}<input type="number" min={5} max={1440} value={security.idle_timeout_minutes} onChange={event => setSecurity({ idle_timeout_minutes: Math.max(5, Number(event.target.value) || 5) })} /></label></div><button className="primary-btn" disabled={saving} onClick={() => save("security", security)}><Save size={15} />{tr("Lưu bảo mật", "Sicherheit speichern")}</button></>}
        {message && <p className="settings-message">{message}</p>}
      </section>
    </div>
  </AdminShell>;
}
