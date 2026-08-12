import { app, BrowserWindow } from "electron";
import { createClient } from "@supabase/supabase-js";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { config as loadEnv } from "dotenv";
import { contentHeightMicrons, withTimeout, wrapPrintHtml } from "../lib/print-core.mjs";
import { renderJobHtml } from "../lib/receipt-renderer.mjs";

app.setName("humami-print-bridge");
loadEnv();
loadEnv({ path: join(app.getPath("userData"), ".env"), override: true });

const outputArgument = process.argv.find(value => value.startsWith("--output="));
const outputDir = resolve(outputArgument?.slice("--output=".length) || "../output/pdf");
const offline = process.argv.includes("--offline");
const timeoutMs = 120000;

app.on("window-all-closed", event => event.preventDefault());

const sampleItems = [
  { name: "1. Premium Selection (Mẹt tổng hợp)", name_de: "1. Premium Auswahl", quantity: 2, line_total: 2400 },
  { name: "151. Affogato Vanille", name_de: "151. Affogato Vanille", quantity: 1, line_total: 650 },
  { name: "402. Trà bạc hà", name_de: "402. Minztee", quantity: 1, line_total: 450 },
  { name: "152. Mochi Mix", name_de: "152. Mochi Mix", quantity: 2, line_total: 900 },
];

const samples = [
  {
    filename: "humami-kitchen-preview.pdf",
    job: { id: "preview-kitchen", job_type: "kitchen", station: "KITCHEN", payload: { locale: "de", order_number: "K-1001", table: "03", submitted_at: "2026-08-07T12:30:00+02:00", station: "KITCHEN", quantity: 2, item_name: "151. Cà phê Affogato", item_name_de: "151. Affogato Vanille", note: "Ohne Zucker" } },
  },
  {
    filename: "humami-provisional-preview.pdf",
    job: { id: "preview-provisional", job_type: "provisional", station: "CASHIER", payload: { locale: "de", order_number: "P-1001", table: "03", created_at: "2026-08-07T12:30:00+02:00", items: sampleItems, subtotal: 4350, discount_amount: 0, total: 4350 } },
  },
  {
    filename: "humami-receipt-preview.pdf",
    job: { id: "preview-receipt", job_type: "receipt", station: "CASHIER", payload: { locale: "de", invoice_number: "R-1001", table: "03", paid_at: "2026-08-07T12:30:00+02:00", payment_method: "cash", cash_given: 5000, change_due: 1000, items: sampleItems, subtotal: 4350, discount_amount: 350, total: 4000 } },
  },
  {
    filename: "humami-reprint-preview.pdf",
    job: { id: "preview-reprint", job_type: "reprint", station: "CASHIER", payload: { locale: "vi", invoice_number: "R-1001", table: "03", paid_at: "2026-08-07T12:30:00+02:00", payment_method: "card", items: sampleItems, subtotal: 4350, discount_amount: 350, total: 4000 } },
  },
];

const standardBlocks = [
  { id: "brand", visible: true },
  { id: "subtitle", visible: true },
  { id: "address", visible: true },
  { id: "meta", visible: true },
  { id: "items", visible: true },
  { id: "subtotal", label_vi: "Tạm tính", label_de: "Zwischensumme", visible: true },
  { id: "discount", label_vi: "Giảm giá", label_de: "Rabatt", visible: true },
  { id: "total", label_vi: "Tổng cộng", label_de: "Gesamt", visible: true },
  { id: "footer", visible: true },
];

const offlineSettings = [
  { key: "store_profile", value: { name: "humamirestaurant", subtitle: "Sushi Bar", address: "Musterstraße 1 · Berlin", phone: "+49 30 123456", timezone: "Europe/Berlin" } },
  { key: "receipt", value: { default_language: "vi", paper_width_mm: 80, font_size: 12, density: "comfortable", footer_vi: "Cảm ơn quý khách!", footer_de: "Vielen Dank!", report_blocks: standardBlocks } },
  { key: "print_template_provisional", value: { default_language: "vi", paper_width_mm: 80, font_size: 12, density: "comfortable", footer_vi: "Đây chưa phải hóa đơn thanh toán.", footer_de: "Dies ist noch keine Rechnung.", report_blocks: standardBlocks } },
  { key: "print_template_kitchen", value: { default_language: "vi", paper_width_mm: 80, font_size: 13, density: "comfortable", report_blocks: standardBlocks.filter(block => ["meta", "items"].includes(block.id)) } },
];

async function loadSettings() {
  if (offline) return offlineSettings;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Missing Supabase bridge configuration");
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const username = process.env.BRIDGE_USERNAME?.trim().toLowerCase();
    const email = username?.includes("@") ? username : `${username}@staff.humami.de`;
    const { error } = await client.auth.signInWithPassword({ email, password: process.env.BRIDGE_PASSWORD });
    if (error) throw error;
  }
  const { data, error } = await client.from("app_settings").select("key,value").in("key", ["print_template_kitchen", "print_template_provisional", "receipt", "store_profile"]);
  if (error) throw error;
  await client.auth.signOut({ scope: "local" }).catch(() => undefined);
  return data || [];
}

async function renderPdf(sample, settings) {
  const rendered = renderJobHtml(sample.job, settings);
  const paperWidth = Number(rendered.paper_width_mm) === 58 ? 58 : 80;
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  try {
    const document = wrapPrintHtml(rendered.html, paperWidth, rendered.css);
    await withTimeout(window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(document)}`), timeoutMs, "Loading preview");
    const heightPixels = await window.webContents.executeJavaScript("document.getElementById('print-content').getBoundingClientRect().height");
    const pageSize = { width: paperWidth / 25.4, height: contentHeightMicrons(heightPixels) / 25400 };
    const pdf = await withTimeout(window.webContents.printToPDF({ printBackground: true, pageSize, margins: { top: 0, bottom: 0, left: 0, right: 0 } }), timeoutMs, "Creating preview PDF");
    const outputPath = join(outputDir, sample.filename);
    await writeFile(outputPath, pdf);
    return { outputPath, paperWidth, pageHeightMm: pageSize.height * 25.4 };
  } finally {
    window.destroy();
  }
}

app.whenReady().then(async () => {
  try {
    await mkdir(outputDir, { recursive: true });
    const settings = await loadSettings();
    const results = [];
    for (const sample of samples) results.push(await renderPdf(sample, settings));
    console.log(JSON.stringify(results, null, 2));
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
