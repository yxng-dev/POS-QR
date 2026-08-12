"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BellRing, Building2, ChevronDown, ChevronUp, ChefHat, Eye, EyeOff, GripVertical, Plus, Printer, ReceiptText, RefreshCw, Save, Search, ShieldCheck, Trash2, Users } from "lucide-react";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { PushNotificationSettings } from "@/components/push-notification-settings";

type StoreProfile = { name: string; subtitle: string; address: string; phone: string; currency: string; locale: string; timezone: string };
type ReportBlockType = "logo" | "brand" | "subtitle" | "address" | "meta" | "items" | "subtotal" | "discount" | "total" | "custom_text" | "footer";
type PrintTemplateKind = "kitchen" | "provisional" | "receipt";
type ReportBlock = { id: string; type?: ReportBlockType; label_vi: string; label_de: string; visible: boolean; content_vi?: string; content_de?: string };
type ReceiptConfig = { footer_vi: string; footer_de: string; show_logo: boolean; logo_data_url: string; paper_width_mm: number; default_language: "vi" | "de"; font_size: number; density: "compact" | "comfortable"; report_blocks: ReportBlock[] };
type PrinterRow = { id: string; name: string; station: string; device_name: string; paper_width_mm: number; is_active: boolean };
type PrintJobRow = { id: string; job_type: string; station: string; status: "queued" | "processing" | "done" | "failed"; attempts: number; error_message: string | null; created_at: string };
type SecurityConfig = { idle_timeout_minutes: number };
type KitchenCategory = { id: string; label_vi: string; label_de: string; printer_dest: string; sort_order: number };
type WindowsPrinter = { name: string; display_name: string; description: string; status: number; is_default: boolean };
type BuffetGuestType = { id: string; name_vi: string; name_de: string | null; sort_order: number; is_active: boolean };
type BuffetTimeSlot = { id: string; name_vi: string; name_de: string | null; start_time: string; end_time: string; sort_order: number; is_active: boolean };
type BuffetPriceRow = { guest_type_id: string; time_slot_id: string; price: number };
type BuffetMenuItem = { id: string; category_id: string; name: string; name_de: string | null; is_available: boolean };
type BuffetMenuCategory = { id: string; name: string; name_de: string | null; sort_order: number };
type BuffetMenuAssignment = { guest_type_id: string; menu_item_id: string };
const defaultStore: StoreProfile = { name: "Humami", subtitle: "Sushi Bar", address: "", phone: "", currency: "EUR", locale: "vi", timezone: "Europe/Berlin" };
const defaultReportBlocks: ReportBlock[] = [
  { id: "logo", type: "logo", label_vi: "Logo", label_de: "Logo", visible: false },
  { id: "brand", label_vi: "Tên quán", label_de: "Restaurantname", visible: true },
  { id: "subtitle", label_vi: "Mô tả quán", label_de: "Untertitel", visible: true },
  { id: "address", type: "address", label_vi: "Địa chỉ", label_de: "Adresse", visible: true },
  { id: "meta", label_vi: "Thông tin hóa đơn", label_de: "Belegdaten", visible: true },
  { id: "items", label_vi: "Danh sách món", label_de: "Artikel", visible: true },
  { id: "subtotal", label_vi: "Tạm tính", label_de: "Zwischensumme", visible: true },
  { id: "discount", label_vi: "Giảm giá", label_de: "Rabatt", visible: true },
  { id: "total", label_vi: "Tổng cộng", label_de: "Gesamt", visible: true },
  { id: "footer", label_vi: "Lời cảm ơn", label_de: "Fußzeile", visible: true },
];
const defaultReceipt: ReceiptConfig = { footer_vi: "Cảm ơn quý khách!", footer_de: "Vielen Dank!", show_logo: true, logo_data_url: "", paper_width_mm: 80, default_language: "vi", font_size: 12, density: "comfortable", report_blocks: defaultReportBlocks };
const defaultKitchen: ReceiptConfig = { ...defaultReceipt, footer_vi: "Phiếu bếp", footer_de: "Küchenbon", report_blocks: defaultReportBlocks.map(block => ({ ...block, visible: ["meta", "items", "custom_text"].includes(block.type || block.id) })) };

const buffetPriceKey = (guestTypeId: string, timeSlotId: string) => `${guestTypeId}:${timeSlotId}`;
const buffetMenuKey = (guestTypeId: string, menuItemId: string) => `${guestTypeId}:${menuItemId}`;
const formatBuffetPrice = (value: number) => (value / 100).toFixed(2).replace(".", ",");
const timeMinutes = (value: string) => {
  const [hours, minutes] = value.slice(0, 5).split(":").map(Number);
  return hours * 60 + minutes;
};
const slotSegments = (slot: BuffetTimeSlot) => {
  const start = timeMinutes(slot.start_time);
  const end = timeMinutes(slot.end_time);
  return start < end ? [[start, end]] : [[start, 1440], [0, end]];
};
const buffetSlotsOverlap = (left: BuffetTimeSlot, right: BuffetTimeSlot) =>
  slotSegments(left).some(([leftStart, leftEnd]) => slotSegments(right).some(([rightStart, rightEnd]) => leftStart < rightEnd && rightStart < leftEnd));

function normalizeReportBlocks(blocks?: ReportBlock[]) {
  return blocks ? [...blocks] : [...defaultReportBlocks];
}

function escapePreviewHtml(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] || character);
}

function previewBrandClass(value: string) {
  const length = Array.from(value.trim()).length;
  if (length > 22) return "brand brand-extra-long";
  if (length > 12) return "brand brand-long";
  return "brand";
}

function receiptPreview(config: ReceiptConfig, store: StoreProfile, kind: PrintTemplateKind) {
  const isGerman = config.default_language === "de";
  const copy = isGerman
    ? { title: kind === "kitchen" ? "KÜCHENBON / BAR" : kind === "provisional" ? "PROFORMA" : "RECHNUNG", reference: kind === "receipt" ? "Rechnungsnr." : "Bonnummer", table: "Tisch", time: "Zeit", item: "Artikel", amount: "Betrag", note: "Hinweis", payment: "Zahlung", given: "Gegeben", change: "Rückgeld" }
    : { title: kind === "kitchen" ? "PHIẾU BẾP / BAR" : kind === "provisional" ? "PHIẾU TẠM TÍNH" : "HÓA ĐƠN THANH TOÁN", reference: kind === "receipt" ? "Số hóa đơn" : "Mã phiếu", table: "Bàn", time: "Thời gian", item: "Món", amount: "Thành tiền", note: "Ghi chú", payment: "Thanh toán", given: "Tiền khách đưa", change: "Tiền thừa" };
  const label = (block: ReportBlock) => config.default_language === "de" ? block.label_de : block.label_vi;
  const blocks = (config.report_blocks?.length ? config.report_blocks : defaultReportBlocks).filter(block => block.visible).map(block => {
    const type = block.type || block.id;
    if (type === "logo") return config.logo_data_url ? `<div class="receipt-logo-wrap"><img class="receipt-logo" alt="" src="${config.logo_data_url}" /></div>` : `<div class="logo-placeholder">LOGO</div>`;
    if (type === "brand") return `<div class="${previewBrandClass(store.name)}">${escapePreviewHtml(store.name)}</div>`;
    if (type === "subtitle") return `<div class="subtitle">${escapePreviewHtml(store.subtitle)}</div>`;
    if (type === "address") return `<div class="address"><span>${escapePreviewHtml(store.address || "Musterstraße 1, Berlin")}</span>${store.phone ? `<span>${escapePreviewHtml(store.phone)}</span>` : ""}</div>`;
    if (type === "meta") return `<section class="receipt-meta"><div class="receipt-type">${copy.title}</div><div class="meta-grid"><div class="meta-cell"><span>${copy.reference}</span><b>#0042</b></div><div class="meta-cell meta-table"><span>${copy.table}</span><b>01</b></div><div class="meta-cell meta-time"><span>${copy.time}</span><b>07.08.2026, 12:30</b></div></div></section>`;
    if (type === "items" && kind === "kitchen") return `<div class="items kitchen-items"><div class="kitchen-line"><b class="kitchen-quantity">2×</b><span class="item-name">Salmon Nigiri</span></div><div class="note"><span>${copy.note}</span>${isGerman ? "Ohne Sesam" : "Không mè"}</div></div>`;
    if (type === "items") return `<div class="items"><div class="items-head"><span>${copy.item}</span><span>${copy.amount}</span></div><div class="item"><div class="item-main"><b class="item-quantity">2×</b><span class="item-name">Salmon Nigiri<small>${isGerman ? "Ohne Sesam" : "Không mè"}</small></span></div><b class="item-price">12,00 €</b></div><div class="item"><div class="item-main"><b class="item-quantity">1×</b><span class="item-name">Matcha</span></div><b class="item-price">4,50 €</b></div></div>`;
    if (type === "custom_text") return `<div class="custom-text">${escapePreviewHtml(config.default_language === "de" ? block.content_de : block.content_vi)}</div>`;
    if (type === "footer") return `<div class="footer">${escapePreviewHtml(config.default_language === "de" ? config.footer_de : config.footer_vi)}</div>`;
    if (type === "discount" && kind === "provisional") return "";
    const value = type === "subtotal" ? "16,50 €" : type === "discount" ? "3,50 €" : type === "total" && kind === "receipt" ? "13,00 €" : "16,50 €";
    const payment = type === "total" && kind === "receipt" ? `<div class="payment-details"><div class="payment-row"><span>${copy.payment}</span><b>${isGerman ? "Bar" : "Tiền mặt"}</b></div><div class="payment-row"><span>${copy.given}</span><b>20,00 €</b></div><div class="payment-row"><span>${copy.change}</span><b>7,00 €</b></div></div>` : "";
    return `<div class="row ${type === "total" ? "grand-total" : "summary-row"} ${type === "discount" ? "discount-row" : ""}"><span>${escapePreviewHtml(label(block))}</span><b>${type === "discount" ? "- " : ""}${value}</b></div>${payment}`;
  }).join("");
  const rowPadding = config.density === "compact" ? 5 : 8;
  const kitchenCss = kind === "kitchen" ? `.receipt-meta{margin-bottom:12px}.kitchen-line{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:10px;padding:12px 0;border-block:2px solid #000}.kitchen-quantity{font-size:2.5em;line-height:1}.kitchen-line .item-name{font-size:1.5em;font-weight:900;line-height:1.15}.note{margin-top:9px;padding:9px;border:2px solid #000;font-size:1.15em;font-weight:800}.note span{display:block;margin-bottom:3px;font-size:.68em;letter-spacing:.08em;text-transform:uppercase}` : "";
  return `<!doctype html><html><head><meta charset="utf-8"><style>*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#000}body{font:${Math.min(16, Math.max(9, config.font_size || 12))}px Arial,Helvetica,sans-serif;padding:3.5mm 3mm;line-height:1.35;font-variant-numeric:tabular-nums}.receipt-logo-wrap{display:grid;place-items:center;margin:0 0 8px}.receipt-logo{display:block;max-width:68%;max-height:68px;object-fit:contain}.logo-placeholder{margin-bottom:8px;padding:10px;text-align:center;border:1px dashed #777;color:#777;font-size:.75em;font-weight:800;letter-spacing:.12em}.brand{text-align:center;max-width:100%;font-size:1.75em;font-weight:900;letter-spacing:.07em;line-height:1.05;overflow-wrap:normal;word-break:normal}.brand-long{font-size:1.35em;letter-spacing:.035em;white-space:nowrap}.brand-extra-long{font-size:1.08em;letter-spacing:0;line-height:1.1;overflow-wrap:anywhere}.subtitle{text-align:center;margin:4px 0 0;font-size:.82em;font-weight:800;letter-spacing:.1em;text-transform:uppercase}.address{text-align:center;margin:6px auto 0;max-width:92%;font-size:.82em;line-height:1.4}.address span{display:block}.custom-text{text-align:center;margin:9px 0;padding:7px 0;border-block:1px dashed #777;font-weight:700}.receipt-meta{margin:13px 0 5px;padding:9px 0;border-top:2px solid #000;border-bottom:1px solid #000}.receipt-type{text-align:center;margin-bottom:8px;font-size:1.08em;font-weight:900;letter-spacing:.08em}.meta-grid{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 12px}.meta-cell{min-width:0}.meta-cell span{display:block;font-size:.67em;font-weight:700;letter-spacing:.06em;text-transform:uppercase}.meta-cell b{display:block;margin-top:1px;overflow-wrap:anywhere}.meta-table{text-align:right}.meta-time{grid-column:1/-1;display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding-top:5px;border-top:1px dotted #777}.meta-time span,.meta-time b{display:inline;margin:0}.items{margin-top:4px}.items-head{display:flex;justify-content:space-between;gap:8px;padding:5px 0 4px;border-bottom:1px solid #000;font-size:.68em;font-weight:800;letter-spacing:.08em;text-transform:uppercase}.item{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:${rowPadding}px 0;border-bottom:1px dotted #777}.item-main{display:flex;min-width:0;flex:1;gap:6px}.item-quantity{flex:0 0 auto;min-width:2em}.item-name{min-width:0;flex:1;overflow-wrap:anywhere}.item-name small{display:block;margin-top:2px;font-size:.78em;font-weight:400}.item-price{flex:0 0 auto;white-space:nowrap}.row{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:${Math.max(4, rowPadding - 2)}px 0}.row b{white-space:nowrap}.summary-row{border-bottom:1px dotted #777}.discount-row{font-weight:700}.grand-total{margin-top:5px;padding:9px 0;border-block:2px solid #000;font-size:1.42em;font-weight:900}.payment-details{padding:6px 0;border-bottom:1px solid #000}.payment-row{display:flex;justify-content:space-between;gap:8px;padding:3px 0;font-size:.88em}.payment-row b{white-space:nowrap}.footer{text-align:center;margin-top:14px;padding-top:11px;border-top:1px dashed #777;font-weight:700;line-height:1.45}${kitchenCss}</style></head><body><article class="receipt receipt-${kind}">${blocks}</article></body></html>`;
}

function SortableReportBlock({ block, index, count, language, onToggle, onChange, onMove, onRemove }: { block: ReportBlock; index: number; count: number; language: "vi" | "de"; onToggle: () => void; onChange: (field: "label_vi" | "label_de" | "content_vi" | "content_de", value: string) => void; onMove: (direction: -1 | 1) => void; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: block.id });
  const type = block.type || block.id;
  const editableLabel = ["subtotal", "discount", "total"].includes(type);
  return <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={`report-block ${block.visible ? "visible" : ""} ${isDragging ? "dragging" : ""}`}><button className="report-drag-handle" aria-label={language === "de" ? "Block ziehen" : "Kéo để sắp xếp"} {...attributes} {...listeners}><GripVertical size={16} /></button><button className="report-visibility" title={block.visible ? (language === "de" ? "Ausblenden" : "Ẩn") : (language === "de" ? "Einblenden" : "Hiện")} onClick={onToggle}>{block.visible ? <Eye size={15} /> : <EyeOff size={15} />}</button><span className="report-block-name">{language === "de" ? block.label_de : block.label_vi}</span>{editableLabel && <><input aria-label="Nhãn tiếng Việt" value={block.label_vi} onChange={event => onChange("label_vi", event.target.value)} /><input aria-label="Deutsche Bezeichnung" value={block.label_de} onChange={event => onChange("label_de", event.target.value)} /></>}{type === "custom_text" && <><input aria-label="Nội dung tiếng Việt" placeholder="Nội dung tiếng Việt" value={block.content_vi || ""} onChange={event => onChange("content_vi", event.target.value)} /><input aria-label="Deutscher Inhalt" placeholder="Deutscher Inhalt" value={block.content_de || ""} onChange={event => onChange("content_de", event.target.value)} /></>}<div className="report-order"><button disabled={index === 0} onClick={() => onMove(-1)}><ChevronUp size={14} /></button><button disabled={index === count - 1} onClick={() => onMove(1)}><ChevronDown size={14} /></button><button className="remove" title={language === "de" ? "Block löschen" : "Xóa trường"} onClick={onRemove}><Trash2 size={13} /></button></div></div>;
}

export default function SettingsPage() {
  const { locale } = useI18n();
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const [tab, setTab] = useState<"general" | "buffet" | "receipt" | "kitchen" | "printers" | "notifications" | "security">("general");
  const [store, setStore] = useState(defaultStore);
  const [templateKind, setTemplateKind] = useState<PrintTemplateKind>("receipt");
  const [printTemplates, setPrintTemplates] = useState<Record<PrintTemplateKind, ReceiptConfig>>({ kitchen: defaultKitchen, provisional: defaultReceipt, receipt: defaultReceipt });
  const receipt = printTemplates[templateKind];
  const setReceipt = useCallback((update: ReceiptConfig | ((current: ReceiptConfig) => ReceiptConfig)) => setPrintTemplates(current => ({ ...current, [templateKind]: typeof update === "function" ? update(current[templateKind]) : update })), [templateKind]);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [printers, setPrinters] = useState<PrinterRow[]>([]);
  const [printJobs, setPrintJobs] = useState<PrintJobRow[]>([]);
  const [newPrinter, setNewPrinter] = useState({ name: "", station: "CASHIER", device_name: "", paper_width_mm: 80 });
  const [security, setSecurity] = useState<SecurityConfig>({ idle_timeout_minutes: 480 });
  const [kitchenCategories, setKitchenCategories] = useState<KitchenCategory[]>([]);
  const [buffetGuestTypes, setBuffetGuestTypes] = useState<BuffetGuestType[]>([]);
  const [buffetTimeSlots, setBuffetTimeSlots] = useState<BuffetTimeSlot[]>([]);
  const [buffetPrices, setBuffetPrices] = useState<Record<string, string>>({});
  const [buffetMenuItems, setBuffetMenuItems] = useState<BuffetMenuItem[]>([]);
  const [buffetMenuCategories, setBuffetMenuCategories] = useState<BuffetMenuCategory[]>([]);
  const [buffetMenuAssignments, setBuffetMenuAssignments] = useState<Set<string>>(new Set());
  const [activeBuffetMenuGuestTypeId, setActiveBuffetMenuGuestTypeId] = useState("");
  const [buffetMenuQuery, setBuffetMenuQuery] = useState("");
  const [buffetMenuCategoryId, setBuffetMenuCategoryId] = useState("all");
  const [windowsPrinters, setWindowsPrinters] = useState<WindowsPrinter[]>([]);
  const [scanningPrinters, setScanningPrinters] = useState(false);
  const reportSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") !== "notifications") return;
    const timer = window.setTimeout(() => setTab("notifications"), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const load = useCallback(async () => {
    const [{ data, error }, printerResult, jobResult, guestTypeResult, timeSlotResult, buffetPriceResult, menuItemResult, menuCategoryResult, buffetMenuResult] = await Promise.all([
      supabase.from("app_settings").select("key,value"),
      supabase.from("printers").select("*").order("name"),
      supabase.from("print_jobs").select("id,job_type,station,status,attempts,error_message,created_at").order("created_at", { ascending: false }).limit(12),
      supabase.from("buffet_guest_types").select("id,name_vi,name_de,sort_order,is_active").order("sort_order"),
      supabase.from("buffet_time_slots").select("id,name_vi,name_de,start_time,end_time,sort_order,is_active").order("sort_order"),
      supabase.from("buffet_prices").select("guest_type_id,time_slot_id,price"),
      supabase.from("menu_items").select("id,category_id,name,name_de,is_available").order("name"),
      supabase.from("categories").select("id,name,name_de,sort_order").order("sort_order"),
      supabase.from("buffet_guest_type_menu_items").select("guest_type_id,menu_item_id"),
    ]);
    if (error) { setMessage(error.message); return; }
    const buffetLoadError = guestTypeResult.error ?? timeSlotResult.error ?? buffetPriceResult.error ?? menuItemResult.error ?? menuCategoryResult.error ?? buffetMenuResult.error;
    if (buffetLoadError) setMessage(buffetLoadError.message);
    setPrinters((printerResult.data ?? []) as PrinterRow[]);
    setPrintJobs((jobResult.data ?? []) as PrintJobRow[]);
    setBuffetGuestTypes((guestTypeResult.data ?? []) as BuffetGuestType[]);
    setBuffetTimeSlots((timeSlotResult.data ?? []) as BuffetTimeSlot[]);
    setBuffetPrices(Object.fromEntries(((buffetPriceResult.data ?? []) as BuffetPriceRow[]).map(row => [buffetPriceKey(row.guest_type_id, row.time_slot_id), formatBuffetPrice(row.price)])));
    setBuffetMenuItems((menuItemResult.data ?? []) as BuffetMenuItem[]);
    setBuffetMenuCategories((menuCategoryResult.data ?? []) as BuffetMenuCategory[]);
    setBuffetMenuAssignments(new Set(((buffetMenuResult.data ?? []) as BuffetMenuAssignment[]).map(row => buffetMenuKey(row.guest_type_id, row.menu_item_id))));
    for (const row of data ?? []) {
      if (row.key === "store_profile") setStore({ ...defaultStore, ...(row.value as StoreProfile) });
      if (row.key === "receipt") { const value = row.value as ReceiptConfig; setPrintTemplates(current => ({ ...current, receipt: { ...defaultReceipt, ...value, report_blocks: normalizeReportBlocks(value.report_blocks) } })); }
      if (row.key === "print_template_provisional") { const value = row.value as ReceiptConfig; setPrintTemplates(current => ({ ...current, provisional: { ...defaultReceipt, ...value, report_blocks: normalizeReportBlocks(value.report_blocks) } })); }
      if (row.key === "print_template_kitchen") { const value = row.value as ReceiptConfig; setPrintTemplates(current => ({ ...current, kitchen: { ...defaultKitchen, ...value, report_blocks: normalizeReportBlocks(value.report_blocks) } })); }
      if (row.key === "security") setSecurity({ idle_timeout_minutes: Number((row.value as SecurityConfig).idle_timeout_minutes) || 480 });
      if (row.key === "kitchen_categories") setKitchenCategories(((row.value as { items?: KitchenCategory[] }).items ?? []).sort((a, b) => a.sort_order - b.sort_order));
    }
  }, []);
  useEffect(() => { queueMicrotask(load); }, [load]);

  const filteredBuffetMenuItems = useMemo(() => {
    const query = buffetMenuQuery.trim().toLocaleLowerCase(locale);
    return buffetMenuItems.filter(item => (buffetMenuCategoryId === "all" || item.category_id === buffetMenuCategoryId)
      && (!query || item.name.toLocaleLowerCase(locale).includes(query) || (item.name_de ?? "").toLocaleLowerCase(locale).includes(query)));
  }, [buffetMenuCategoryId, buffetMenuItems, buffetMenuQuery, locale]);
  const activeBuffetMenuGuestType = buffetGuestTypes.find(guestType => guestType.id === activeBuffetMenuGuestTypeId) ?? buffetGuestTypes[0] ?? null;
  const selectedVisibleBuffetMenuCount = activeBuffetMenuGuestType
    ? filteredBuffetMenuItems.filter(item => buffetMenuAssignments.has(buffetMenuKey(activeBuffetMenuGuestType.id, item.id))).length
    : 0;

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
      next_retry_at: null, last_attempt_at: null, dead_lettered_at: null, bridge_id: null,
    }).eq("id", job.id);
    if (error) setMessage(error.message); else await load();
  }

  function addKitchenCategory() {
    const next = kitchenCategories.length + 1;
    setKitchenCategories(current => [...current, { id: `GROUP_${next}`, label_vi: `Nhóm ${next}`, label_de: `Gruppe ${next}`, printer_dest: "KITCHEN", sort_order: current.length }]);
  }

  function addBuffetGuestType() {
    const id = crypto.randomUUID();
    setBuffetGuestTypes(current => [...current, {
      id, name_vi: "", name_de: "", sort_order: current.length, is_active: true,
    }]);
    setBuffetMenuAssignments(current => {
      const next = new Set(current);
      buffetMenuItems.forEach(item => next.add(buffetMenuKey(id, item.id)));
      return next;
    });
    setActiveBuffetMenuGuestTypeId(id);
  }

  function addBuffetTimeSlot() {
    setBuffetTimeSlots(current => [...current, {
      id: crypto.randomUUID(), name_vi: "", name_de: "", start_time: "10:00", end_time: "14:00",
      sort_order: current.length, is_active: true,
    }]);
  }

  async function removeBuffetGuestType(row: BuffetGuestType) {
    if (!window.confirm(tr(`Xóa nhóm “${row.name_vi || "chưa đặt tên"}”?`, `Gruppe „${row.name_de || row.name_vi || "ohne Namen"}“ löschen?`))) return;
    const { error } = await supabase.from("buffet_guest_types").delete().eq("id", row.id);
    if (error) { setMessage(error.message); return; }
    setBuffetGuestTypes(current => current.filter(item => item.id !== row.id));
    setBuffetMenuAssignments(current => new Set([...current].filter(key => !key.startsWith(`${row.id}:`))));
    setMessage(tr("Đã xóa nhóm khách.", "Gästegruppe gelöscht."));
  }

  function toggleBuffetMenuItem(guestTypeId: string, menuItemId: string) {
    const key = buffetMenuKey(guestTypeId, menuItemId);
    setBuffetMenuAssignments(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  function setVisibleBuffetMenuItems(guestTypeId: string, selected: boolean) {
    setBuffetMenuAssignments(current => {
      const next = new Set(current);
      filteredBuffetMenuItems.forEach(item => {
        const key = buffetMenuKey(guestTypeId, item.id);
        if (selected) next.add(key); else next.delete(key);
      });
      return next;
    });
  }

  async function removeBuffetTimeSlot(row: BuffetTimeSlot) {
    if (!window.confirm(tr(`Xóa khung giờ “${row.name_vi || "chưa đặt tên"}”?`, `Zeitfenster „${row.name_de || row.name_vi || "ohne Namen"}“ löschen?`))) return;
    const { error } = await supabase.from("buffet_time_slots").delete().eq("id", row.id);
    if (error) { setMessage(error.message); return; }
    setBuffetTimeSlots(current => current.filter(item => item.id !== row.id));
    setMessage(tr("Đã xóa khung giờ.", "Zeitfenster gelöscht."));
  }

  async function saveBuffetConfiguration() {
    const guestTypes = buffetGuestTypes.map((item, index) => ({ ...item, name_vi: item.name_vi.trim(), name_de: item.name_de?.trim() || null, sort_order: index }));
    const timeSlots = buffetTimeSlots.map((item, index) => ({ ...item, name_vi: item.name_vi.trim(), name_de: item.name_de?.trim() || null, start_time: item.start_time.slice(0, 5), end_time: item.end_time.slice(0, 5), sort_order: index }));
    if (!guestTypes.length || guestTypes.some(item => !item.name_vi)) {
      setMessage(tr("Cần ít nhất một nhóm khách và tên tiếng Việt không được để trống.", "Mindestens eine Gästegruppe mit vietnamesischem Namen ist erforderlich."));
      return;
    }
    if (!guestTypes.some(item => item.is_active)) {
      setMessage(tr("Cần bật ít nhất một nhóm khách.", "Mindestens eine Gästegruppe muss aktiv sein."));
      return;
    }
    if (!timeSlots.length || timeSlots.some(item => !item.name_vi || !/^\d{2}:\d{2}$/.test(item.start_time) || !/^\d{2}:\d{2}$/.test(item.end_time) || item.start_time === item.end_time)) {
      setMessage(tr("Cần ít nhất một khung giờ; giờ bắt đầu và kết thúc phải khác nhau.", "Mindestens ein gültiges Zeitfenster ist erforderlich."));
      return;
    }
    const activeSlots = timeSlots.filter(item => item.is_active);
    if (!activeSlots.length) {
      setMessage(tr("Cần bật ít nhất một khung giờ.", "Mindestens ein Zeitfenster muss aktiv sein."));
      return;
    }
    if (activeSlots.some((slot, index) => activeSlots.slice(index + 1).some(other => buffetSlotsOverlap(slot, other)))) {
      setMessage(tr("Các khung giờ đang bật không được chồng lấn.", "Aktive Zeitfenster dürfen sich nicht überschneiden."));
      return;
    }
    const prices = guestTypes.flatMap(guestType => timeSlots.map(timeSlot => {
      const rawValue = buffetPrices[buffetPriceKey(guestType.id, timeSlot.id)] ?? "0";
      const parsed = Number(rawValue.replace(",", "."));
      return { guest_type_id: guestType.id, time_slot_id: timeSlot.id, price: Math.round(parsed * 100) };
    }));
    if (prices.some(item => !Number.isFinite(item.price) || item.price < 0)) {
      setMessage(tr("Bảng giá có giá trị không hợp lệ.", "Die Preismatrix enthält einen ungültigen Wert."));
      return;
    }

    setSaving(true);
    setMessage("");
    if (timeSlots.length) {
      const { error } = await supabase.from("buffet_time_slots").update({ is_active: false }).in("id", timeSlots.map(item => item.id));
      if (error) { setMessage(error.message); setSaving(false); return; }
    }
    const guestResult = await supabase.from("buffet_guest_types").upsert(guestTypes);
    if (guestResult.error) { setMessage(guestResult.error.message); setSaving(false); return; }
    const slotResult = await supabase.from("buffet_time_slots").upsert(timeSlots);
    if (slotResult.error) { setMessage(slotResult.error.message === "BUFFET_TIME_SLOT_OVERLAP" ? tr("Các khung giờ đang bật không được chồng lấn.", "Aktive Zeitfenster dürfen sich nicht überschneiden.") : slotResult.error.message); setSaving(false); return; }
    const priceResult = await supabase.from("buffet_prices").upsert(prices);
    if (priceResult.error) { setMessage(priceResult.error.message); setSaving(false); return; }
    const guestTypeIds = new Set(guestTypes.map(item => item.id));
    const menuItemIds = new Set(buffetMenuItems.map(item => item.id));
    const assignments = [...buffetMenuAssignments].flatMap(key => {
      const separator = key.indexOf(":");
      const guestTypeId = key.slice(0, separator);
      const menuItemId = key.slice(separator + 1);
      return guestTypeIds.has(guestTypeId) && menuItemIds.has(menuItemId) ? [{ guest_type_id: guestTypeId, menu_item_id: menuItemId }] : [];
    });
    const menuResult = await supabase.rpc("replace_buffet_guest_menu_assignments", { p_assignments: assignments });
    setMessage(menuResult.error ? menuResult.error.message : tr("Đã lưu nhóm khách, khung giờ, bảng giá và menu buffet.", "Buffetgruppen, Zeitfenster, Preise und Menüs wurden gespeichert."));
    setSaving(false);
    if (!menuResult.error) await load();
  }

  function moveReportBlock(index: number, direction: -1 | 1) {
    setReceipt(current => {
      const blocks = [...(current.report_blocks?.length ? current.report_blocks : defaultReportBlocks)];
      const target = index + direction;
      if (target < 0 || target >= blocks.length) return current;
      [blocks[index], blocks[target]] = [blocks[target], blocks[index]];
      return { ...current, report_blocks: blocks };
    });
  }

  function dropReportBlock(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setReceipt(current => {
      const blocks = [...(current.report_blocks?.length ? current.report_blocks : defaultReportBlocks)];
      const from = blocks.findIndex(block => block.id === active.id);
      const to = blocks.findIndex(block => block.id === over.id);
      return from < 0 || to < 0 ? current : { ...current, report_blocks: arrayMove(blocks, from, to) };
    });
  }

  function addCustomTextBlock() {
    const id = `custom_text_${Date.now()}`;
    setReceipt(current => ({ ...current, report_blocks: [...normalizeReportBlocks(current.report_blocks), { id, type: "custom_text", label_vi: "Văn bản", label_de: "Text", content_vi: "Nội dung mới", content_de: "Neuer Text", visible: true }] }));
  }

  function showAddressBlock() {
    setReceipt(current => {
      const blocks = normalizeReportBlocks(current.report_blocks);
      return { ...current, report_blocks: blocks.some(block => (block.type || block.id) === "address") ? blocks.map(block => (block.type || block.id) === "address" ? { ...block, visible: true } : block) : [...blocks, { ...defaultReportBlocks.find(block => block.id === "address")!, visible: true }] };
    });
  }

  function addStandardBlock(type: string) {
    const definition = defaultReportBlocks.find(block => block.id === type);
    if (!definition) return;
    setReceipt(current => {
      const blocks = normalizeReportBlocks(current.report_blocks);
      return blocks.some(block => (block.type || block.id) === type) ? current : { ...current, report_blocks: [...blocks, { ...definition, visible: true }] };
    });
  }

  function uploadReceiptLogo(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 750_000) { setMessage(tr("Logo phải là ảnh nhỏ hơn 750 KB.", "Das Logo muss ein Bild unter 750 KB sein.")); return; }
    const reader = new FileReader();
    reader.onload = () => setReceipt(current => {
      const blocks = normalizeReportBlocks(current.report_blocks);
      const reportBlocks = blocks.some(block => (block.type || block.id) === "logo") ? blocks.map(block => (block.type || block.id) === "logo" ? { ...block, visible: true } : block) : [{ ...defaultReportBlocks.find(block => block.id === "logo")!, visible: true }, ...blocks];
      return { ...current, logo_data_url: String(reader.result || ""), report_blocks: reportBlocks };
    });
    reader.readAsDataURL(file);
  }

  return <AdminShell active="/admin/settings">
    <div className="admin-head"><div><p className="section-kicker">System settings</p><h1 className="page-title">{tr("Cấu hình.", "Einstellungen.")}</h1><p className="muted">{tr("Thông tin quán, máy in và hóa đơn", "Restaurant, Drucker und Beleg")}</p></div></div>
    <div className="settings-layout">
      <aside className="settings-tabs">
        <button className={tab === "general" ? "active" : ""} onClick={() => setTab("general")}><Building2 size={17} /><span>{tr("Thông tin quán", "Restaurant")}</span></button>
        <button className={tab === "buffet" ? "active" : ""} onClick={() => setTab("buffet")}><Users size={17} /><span>{tr("Giá buffet", "Buffetpreise")}</span></button>
        <button className={tab === "receipt" ? "active" : ""} onClick={() => setTab("receipt")}><ReceiptText size={17} /><span>{tr("Hóa đơn", "Beleg")}</span></button>
        <button className={tab === "kitchen" ? "active" : ""} onClick={() => setTab("kitchen")}><ChefHat size={17} /><span>{tr("Nhóm bếp / bar", "Küche / Bar")}</span></button>
        <button className={tab === "printers" ? "active" : ""} onClick={() => setTab("printers")}><Printer size={17} /><span>{tr("Máy in", "Drucker")}</span></button>
        <button className={tab === "notifications" ? "active" : ""} onClick={() => setTab("notifications")}><BellRing size={17} /><span>{tr("Thông báo", "Benachrichtigungen")}</span></button>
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
        {tab === "buffet" && <><header><h2>{tr("Cấu hình giá buffet", "Buffetpreise konfigurieren")}</h2><p>{tr("Giá được chốt theo nhóm khách và khung giờ khi nhân viên mở bàn.", "Der Preis wird beim Öffnen des Tisches nach Gästegruppe und Zeitfenster festgeschrieben.")}</p></header>
          <div className="buffet-config-section"><div className="buffet-config-title"><div><h3>{tr("Nhóm khách", "Gästegruppen")}</h3><p>{tr("Có thể thêm người già hoặc bất kỳ nhóm giá nào sau này.", "Weitere Preisgruppen können jederzeit ergänzt werden.")}</p></div><button className="secondary-btn" onClick={addBuffetGuestType}><Plus size={14} />{tr("Thêm nhóm", "Gruppe hinzufügen")}</button></div>
            <div className="buffet-guest-list">{buffetGuestTypes.map((guestType, index) => <div key={guestType.id} className="buffet-config-row"><span className="buffet-order">{index + 1}</span><label><small>{tr("Tên tiếng Việt", "Vietnamesischer Name")}</small><input value={guestType.name_vi} placeholder={tr("Ví dụ: Người lớn", "z. B. Erwachsene")} onChange={event => setBuffetGuestTypes(current => current.map(item => item.id === guestType.id ? { ...item, name_vi: event.target.value } : item))} /></label><label><small>{tr("Tên tiếng Đức", "Deutscher Name")}</small><input value={guestType.name_de ?? ""} placeholder="Erwachsene" onChange={event => setBuffetGuestTypes(current => current.map(item => item.id === guestType.id ? { ...item, name_de: event.target.value } : item))} /></label><label className="buffet-active"><input type="checkbox" checked={guestType.is_active} onChange={event => setBuffetGuestTypes(current => current.map(item => item.id === guestType.id ? { ...item, is_active: event.target.checked } : item))} /><span>{tr("Đang dùng", "Aktiv")}</span></label><button className="icon-btn danger" title={tr("Xóa nhóm", "Gruppe löschen")} onClick={() => removeBuffetGuestType(guestType)}><Trash2 size={15} /></button></div>)}</div>
          </div>
          <div className="buffet-config-section"><div className="buffet-config-title"><div><h3>{tr("Khung giờ", "Zeitfenster")}</h3><p>{tr("Khung qua nửa đêm được hỗ trợ, ví dụ 18:00–06:00.", "Zeitfenster über Mitternacht, z. B. 18:00–06:00, werden unterstützt.")}</p></div><button className="secondary-btn" onClick={addBuffetTimeSlot}><Plus size={14} />{tr("Thêm khung giờ", "Zeitfenster hinzufügen")}</button></div>
            <div className="buffet-slot-list">{buffetTimeSlots.map((slot, index) => <div key={slot.id} className="buffet-config-row buffet-slot-row"><span className="buffet-order">{index + 1}</span><label><small>{tr("Tên tiếng Việt", "Vietnamesischer Name")}</small><input value={slot.name_vi} placeholder={tr("Ví dụ: Buổi trưa", "z. B. Mittag")} onChange={event => setBuffetTimeSlots(current => current.map(item => item.id === slot.id ? { ...item, name_vi: event.target.value } : item))} /></label><label><small>{tr("Tên tiếng Đức", "Deutscher Name")}</small><input value={slot.name_de ?? ""} placeholder="Mittag" onChange={event => setBuffetTimeSlots(current => current.map(item => item.id === slot.id ? { ...item, name_de: event.target.value } : item))} /></label><label className="buffet-time"><small>{tr("Từ", "Von")}</small><input type="time" value={slot.start_time.slice(0, 5)} onChange={event => setBuffetTimeSlots(current => current.map(item => item.id === slot.id ? { ...item, start_time: event.target.value } : item))} /></label><label className="buffet-time"><small>{tr("Đến", "Bis")}</small><input type="time" value={slot.end_time.slice(0, 5)} onChange={event => setBuffetTimeSlots(current => current.map(item => item.id === slot.id ? { ...item, end_time: event.target.value } : item))} /></label><label className="buffet-active"><input type="checkbox" checked={slot.is_active} onChange={event => setBuffetTimeSlots(current => current.map(item => item.id === slot.id ? { ...item, is_active: event.target.checked } : item))} /><span>{tr("Đang dùng", "Aktiv")}</span></label><button className="icon-btn danger" title={tr("Xóa khung giờ", "Zeitfenster löschen")} onClick={() => removeBuffetTimeSlot(slot)}><Trash2 size={15} /></button></div>)}</div>
          </div>
          <div className="buffet-config-section"><div className="buffet-config-title"><div><h3>{tr("Bảng giá", "Preismatrix")}</h3><p>{tr("Mỗi ô là giá cho một người thuộc nhóm tương ứng trong khung giờ đó.", "Jedes Feld ist der Preis pro Person in der jeweiligen Gruppe und Zeit.")}</p></div></div>
            <div className="buffet-price-wrap"><table className="buffet-price-table"><thead><tr><th>{tr("Nhóm khách", "Gästegruppe")}</th>{buffetTimeSlots.map(slot => <th key={slot.id}><b>{locale === "de" ? slot.name_de || slot.name_vi : slot.name_vi}</b><small>{slot.start_time.slice(0, 5)}–{slot.end_time.slice(0, 5)}</small></th>)}</tr></thead><tbody>{buffetGuestTypes.map(guestType => <tr key={guestType.id}><th>{locale === "de" ? guestType.name_de || guestType.name_vi : guestType.name_vi}</th>{buffetTimeSlots.map(slot => { const key = buffetPriceKey(guestType.id, slot.id); return <td key={slot.id}><label><input inputMode="decimal" aria-label={`${guestType.name_vi} · ${slot.name_vi}`} value={buffetPrices[key] ?? "0,00"} onChange={event => setBuffetPrices(current => ({ ...current, [key]: event.target.value }))} /><span>€</span></label></td>; })}</tr>)}</tbody></table></div>
          </div>
          <div className="buffet-config-section"><div className="buffet-config-title"><div><h3>{tr("Menu theo nhóm khách", "Menüs nach Gästegruppe")}</h3><p>{tr("Chọn món xuất hiện trong từng tab Người lớn, Trẻ em hoặc các nhóm được thêm sau này.", "Wählen Sie die Gerichte für Erwachsene, Kinder und später hinzugefügte Gruppen.")}</p></div></div>
            <div className="buffet-menu-group-tabs">{buffetGuestTypes.map(guestType => {
              const selectedCount = buffetMenuItems.filter(item => buffetMenuAssignments.has(buffetMenuKey(guestType.id, item.id))).length;
              return <button key={guestType.id} className={activeBuffetMenuGuestType?.id === guestType.id ? "active" : ""} onClick={() => setActiveBuffetMenuGuestTypeId(guestType.id)}><b>{locale === "de" ? guestType.name_de || guestType.name_vi : guestType.name_vi || tr("Nhóm mới", "Neue Gruppe")}</b><small>{selectedCount}/{buffetMenuItems.length} {tr("món", "Gerichte")}</small></button>;
            })}</div>
            {activeBuffetMenuGuestType && <><div className="buffet-menu-tools"><label><Search size={15} /><input value={buffetMenuQuery} onChange={event => setBuffetMenuQuery(event.target.value)} placeholder={tr("Tìm món…", "Gericht suchen…")} /></label><select value={buffetMenuCategoryId} onChange={event => setBuffetMenuCategoryId(event.target.value)}><option value="all">{tr("Tất cả danh mục", "Alle Kategorien")}</option>{buffetMenuCategories.map(category => <option key={category.id} value={category.id}>{locale === "de" ? category.name_de || category.name : category.name}</option>)}</select><span>{selectedVisibleBuffetMenuCount}/{filteredBuffetMenuItems.length} {tr("đang chọn", "ausgewählt")}</span><button className="secondary-btn" onClick={() => setVisibleBuffetMenuItems(activeBuffetMenuGuestType.id, selectedVisibleBuffetMenuCount !== filteredBuffetMenuItems.length)}>{selectedVisibleBuffetMenuCount === filteredBuffetMenuItems.length && filteredBuffetMenuItems.length ? tr("Bỏ chọn kết quả", "Auswahl aufheben") : tr("Chọn tất cả kết quả", "Alle Ergebnisse wählen")}</button></div>
              <div className="buffet-menu-item-grid">{filteredBuffetMenuItems.map(item => {
                const checked = buffetMenuAssignments.has(buffetMenuKey(activeBuffetMenuGuestType.id, item.id));
                const category = buffetMenuCategories.find(entry => entry.id === item.category_id);
                return <label key={item.id} className={checked ? "selected" : ""}><input type="checkbox" checked={checked} onChange={() => toggleBuffetMenuItem(activeBuffetMenuGuestType.id, item.id)} /><span><b>{locale === "de" ? item.name_de || item.name : item.name}</b><small>{locale === "de" ? category?.name_de || category?.name : category?.name}{!item.is_available ? ` · ${tr("Tạm hết", "Inaktiv")}` : ""}</small></span></label>;
              })}{!filteredBuffetMenuItems.length && <p className="buffet-menu-empty">{tr("Không tìm thấy món phù hợp.", "Keine passenden Gerichte gefunden.")}</p>}</div></>}
          </div>
          <div className="buffet-save-bar"><span>{tr("Giá trên bàn đã mở luôn được giữ nguyên dù cấu hình thay đổi.", "Preise bereits geöffneter Tische bleiben bei Änderungen unverändert.")}</span><button className="primary-btn" disabled={saving} onClick={saveBuffetConfiguration}><Save size={15} />{saving ? tr("Đang lưu…", "Speichern…") : tr("Lưu cấu hình buffet", "Buffet speichern")}</button></div>
        </>}
        {tab === "receipt" && <><header><h2>{tr("Report Builder", "Report Builder")}</h2><p>{tr("Mỗi thao tác POS sử dụng một mẫu in độc lập.", "Jede POS-Aktion verwendet eine eigene Druckvorlage.")}</p></header><div className="print-template-tabs"><button className={templateKind === "kitchen" ? "active" : ""} onClick={() => setTemplateKind("kitchen")}><ChefHat size={15} />{tr("Phiếu Bếp / Bar", "Küche / Bar")}</button><button className={templateKind === "provisional" ? "active" : ""} onClick={() => setTemplateKind("provisional")}><Printer size={15} />{tr("Tạm tính", "Proforma")}</button><button className={templateKind === "receipt" ? "active" : ""} onClick={() => setTemplateKind("receipt")}><ReceiptText size={15} />{tr("Thanh toán", "Rechnung")}</button></div><div className="receipt-template-layout"><div className="receipt-template-editor"><div className="report-toolbar">
          <label>{tr("Khổ giấy", "Papierbreite")}<select value={receipt.paper_width_mm} onChange={event => setReceipt({ ...receipt, paper_width_mm: Number(event.target.value) })}><option value={58}>58 mm</option><option value={80}>80 mm</option></select></label>
          <label>{tr("Ngôn ngữ", "Sprache")}<select value={receipt.default_language} onChange={event => setReceipt({ ...receipt, default_language: event.target.value as "vi" | "de" })}><option value="vi">Tiếng Việt</option><option value="de">Deutsch</option></select></label>
          <label>{tr("Cỡ chữ", "Schriftgröße")}<select value={receipt.font_size} onChange={event => setReceipt({ ...receipt, font_size: Number(event.target.value) })}><option value={10}>10 px</option><option value={11}>11 px</option><option value={12}>12 px</option><option value={13}>13 px</option><option value={14}>14 px</option></select></label>
          <label>{tr("Khoảng cách", "Abstand")}<select value={receipt.density} onChange={event => setReceipt({ ...receipt, density: event.target.value as "compact" | "comfortable" })}><option value="compact">{tr("Gọn", "Kompakt")}</option><option value="comfortable">{tr("Thoáng", "Komfortabel")}</option></select></label>
        </div><div className="report-add-actions"><label className="secondary-btn report-upload-button"><Plus size={14} />{receipt.logo_data_url ? tr("Đổi logo", "Logo ändern") : tr("Upload logo", "Logo hochladen")}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => uploadReceiptLogo(event.target.files?.[0])} /></label>{receipt.logo_data_url && <button className="secondary-btn" onClick={() => setReceipt(current => ({ ...current, logo_data_url: "", report_blocks: current.report_blocks.filter(block => (block.type || block.id) !== "logo") }))}><Trash2 size={14} />{tr("Xóa logo", "Logo löschen")}</button>}<button className="secondary-btn" onClick={showAddressBlock}><Plus size={14} />{tr("Địa chỉ", "Adresse")}</button><button className="secondary-btn" onClick={addCustomTextBlock}><Plus size={14} />{tr("Thêm văn bản", "Text hinzufügen")}</button><select className="report-add-select" value="" onChange={event => { addStandardBlock(event.target.value); event.target.value = ""; }}><option value="">＋ {tr("Thêm trường", "Feld hinzufügen")}</option>{defaultReportBlocks.filter(definition => !normalizeReportBlocks(receipt.report_blocks).some(block => (block.type || block.id) === definition.id)).map(definition => <option key={definition.id} value={definition.id}>{tr(definition.label_vi, definition.label_de)}</option>)}</select></div><DndContext sensors={reportSensors} collisionDetection={closestCenter} onDragEnd={dropReportBlock}><SortableContext items={normalizeReportBlocks(receipt.report_blocks).map(block => block.id)} strategy={verticalListSortingStrategy}><div className="report-block-list">{normalizeReportBlocks(receipt.report_blocks).map((block, index, blocks) => <SortableReportBlock key={block.id} block={block} index={index} count={blocks.length} language={locale} onToggle={() => setReceipt(current => ({ ...current, report_blocks: normalizeReportBlocks(current.report_blocks).map(item => item.id === block.id ? { ...item, visible: !item.visible } : item) }))} onChange={(field, value) => setReceipt(current => ({ ...current, report_blocks: normalizeReportBlocks(current.report_blocks).map(item => item.id === block.id ? { ...item, [field]: value } : item) }))} onMove={direction => moveReportBlock(index, direction)} onRemove={() => setReceipt(current => ({ ...current, report_blocks: current.report_blocks.filter(item => item.id !== block.id) }))} />)}</div></SortableContext></DndContext><div className="settings-form-grid report-footer-fields">
          <label>Footer VI<input value={receipt.footer_vi} onChange={event => setReceipt({ ...receipt, footer_vi: event.target.value })} /></label>
          <label>Footer DE<input value={receipt.footer_de} onChange={event => setReceipt({ ...receipt, footer_de: event.target.value })} /></label>
        </div><div className="settings-inline-actions"><button className="secondary-btn" onClick={() => setReceipt(current => ({ ...(templateKind === "kitchen" ? defaultKitchen : defaultReceipt), footer_vi: current.footer_vi, footer_de: current.footer_de }))}>{tr("Khôi phục bố cục", "Layout zurücksetzen")}</button><button className="primary-btn" disabled={saving} onClick={() => save(templateKind === "receipt" ? "receipt" : `print_template_${templateKind}`, receipt)}><Save size={15} />{tr("Lưu mẫu", "Vorlage speichern")}</button></div></div><div className="receipt-preview-wrap"><span>{templateKind === "kitchen" ? tr("Phiếu Bếp / Bar", "Küche / Bar") : templateKind === "provisional" ? tr("Tạm tính", "Proforma") : tr("Hóa đơn thanh toán", "Rechnung")} · {receipt.paper_width_mm} mm</span><iframe title="Receipt preview" sandbox="" style={{ width: `${receipt.paper_width_mm * 3.2}px` }} srcDoc={receiptPreview(receipt, store, templateKind)} /></div></div></>}
        {tab === "kitchen" && <><header><h2>{tr("Nhóm in bếp / bar", "Druckgruppen Küche / Bar")}</h2><p>{tr("Mỗi món sẽ được chuyển tới đúng trạm in.", "Jeder Artikel wird an die richtige Druckstation gesendet.")}</p></header><div className="kitchen-category-list">{kitchenCategories.map((category, index) => <div key={`${category.id}-${index}`}><input value={category.id} onChange={event => setKitchenCategories(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, id: event.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_") } : item))} /><input value={category.label_vi} onChange={event => setKitchenCategories(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, label_vi: event.target.value } : item))} /><input value={category.label_de} onChange={event => setKitchenCategories(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, label_de: event.target.value } : item))} /><select value={category.printer_dest} onChange={event => setKitchenCategories(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, printer_dest: event.target.value } : item))}><option value="KITCHEN">KITCHEN</option><option value="BAR">BAR</option><option value="CASHIER">CASHIER</option></select><button onClick={() => setKitchenCategories(current => current.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={14} /></button></div>)}</div><div className="settings-inline-actions"><button className="secondary-btn" onClick={addKitchenCategory}><Plus size={14} />{tr("Thêm nhóm", "Gruppe hinzufügen")}</button><button className="primary-btn" disabled={saving} onClick={() => save("kitchen_categories", { items: kitchenCategories.map((item, index) => ({ ...item, sort_order: index })) })}><Save size={15} />{tr("Lưu nhóm bếp", "Druckgruppen speichern")}</button></div></>}
        {tab === "printers" && <><header><div className="printer-header-row"><div><h2>{tr("Máy in tại quán", "Lokale Drucker")}</h2><p>{tr("Quét máy in đã cài trên Windows hoặc nhập tên thiết bị thủ công.", "Installierte Windows-Drucker scannen oder den Gerätenamen manuell eingeben.")}</p></div><button className="secondary-btn" disabled={scanningPrinters} onClick={scanWindowsPrinters}><RefreshCw size={14} className={scanningPrinters ? "spin" : ""} />{scanningPrinters ? tr("Đang quét...", "Suche...") : tr("Quét máy in Windows", "Windows-Drucker scannen")}</button></div></header><div className="printer-create-row"><input placeholder={tr("Tên hiển thị", "Anzeigename")} value={newPrinter.name} onChange={event => setNewPrinter({ ...newPrinter, name: event.target.value })} />{windowsPrinters.length > 0 ? <select aria-label="Windows device name" value={newPrinter.device_name} onChange={event => { const selected = windowsPrinters.find(printer => printer.name === event.target.value); setNewPrinter(current => ({ ...current, device_name: event.target.value, name: current.name || selected?.display_name || event.target.value })); }}><option value="">{tr("Chọn máy in Windows", "Windows-Drucker wählen")}</option>{windowsPrinters.map(printer => <option key={printer.name} value={printer.name}>{printer.display_name}{printer.is_default ? tr(" (mặc định)", " (Standard)") : ""}</option>)}</select> : <input placeholder="Windows device name" value={newPrinter.device_name} onChange={event => setNewPrinter({ ...newPrinter, device_name: event.target.value })} />}<select value={newPrinter.station} onChange={event => setNewPrinter({ ...newPrinter, station: event.target.value })}><option value="CASHIER">CASHIER</option><option value="KITCHEN">KITCHEN</option><option value="BAR">BAR</option></select><select value={newPrinter.paper_width_mm} onChange={event => setNewPrinter({ ...newPrinter, paper_width_mm: Number(event.target.value) })}><option value={58}>58 mm</option><option value={80}>80 mm</option></select><button className="primary-btn" onClick={addPrinter}><Plus size={14} />{tr("Thêm", "Neu")}</button></div><div className="printer-list">{printers.map(row => <div key={row.id}><span><Printer size={16} /></span><p><b>{row.name}</b><small>{row.device_name} · {row.station} · {row.paper_width_mm}mm</small></p><button className={`printer-state ${row.is_active ? "online" : ""}`} onClick={() => togglePrinter(row)}>{row.is_active ? "ONLINE" : "OFF"}</button><button onClick={() => removePrinter(row.id)}><Trash2 size={14} /></button></div>)}</div><div className="print-jobs-head"><h3>{tr("Lệnh in gần đây", "Letzte Druckaufträge")}</h3><button className="secondary-btn" onClick={load}>{tr("Làm mới", "Aktualisieren")}</button></div><div className="print-job-list">{printJobs.map(job => <div key={job.id}><i className={job.status}>{job.status}</i><p><b>{job.job_type} · {job.station}</b><small>{new Date(job.created_at).toLocaleString(locale === "de" ? "de-DE" : "vi-VN")}{job.error_message ? ` · ${job.error_message}` : ""}</small></p>{job.status === "failed" && <button onClick={() => retryPrintJob(job)}>{tr("Thử lại", "Wiederholen")}</button>}</div>)}</div></>}
        {tab === "notifications" && <><header><h2>{tr("Thông báo trên điện thoại", "Benachrichtigungen auf dem Telefon")}</h2><p>{tr("Mỗi điện thoại admin cần bật một lần.", "Jedes Admin-Telefon muss einmal aktiviert werden.")}</p></header><PushNotificationSettings /></>}
        {tab === "security" && <><header><h2>{tr("Bảo mật phiên đăng nhập", "Sitzungssicherheit")}</h2><p>{tr("Tự đăng xuất tài khoản không hoạt động trên POS.", "Inaktive POS-Sitzungen automatisch abmelden.")}</p></header><div className="settings-form-grid"><label>{tr("Thời gian không hoạt động (phút)", "Inaktivitätszeit (Minuten)")}<input type="number" min={5} max={1440} value={security.idle_timeout_minutes} onChange={event => setSecurity({ idle_timeout_minutes: Math.max(5, Number(event.target.value) || 5) })} /></label></div><button className="primary-btn" disabled={saving} onClick={() => save("security", security)}><Save size={15} />{tr("Lưu bảo mật", "Sicherheit speichern")}</button></>}
        {message && <p className="settings-message">{message}</p>}
      </section>
    </div>
  </AdminShell>;
}
