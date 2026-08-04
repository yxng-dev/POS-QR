import { app, BrowserWindow, Menu, Tray, nativeImage, shell } from "electron";
import { createClient } from "@supabase/supabase-js";
import { createServer } from "node:http";
import { appendFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { config as loadEnv } from "dotenv";

loadEnv();
loadEnv({ path: join(app.getPath("userData"), ".env"), override: true });
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
const usesStaffLogin = !process.env.SUPABASE_SERVICE_ROLE_KEY;
const missingConfig = [
  ...(!supabaseUrl ? ["SUPABASE_URL"] : []),
  ...(!supabaseKey ? ["SUPABASE_PUBLISHABLE_KEY"] : []),
  ...(usesStaffLogin && !process.env.BRIDGE_USERNAME ? ["BRIDGE_USERNAME"] : []),
  ...(usesStaffLogin && !process.env.BRIDGE_PASSWORD ? ["BRIDGE_PASSWORD"] : []),
];

const bridgeId = process.env.HUMAMI_BRIDGE_ID || "humami-bridge";
const discoveryPort = Math.max(1, Number(process.env.DISCOVERY_PORT || 17831));
const heartbeatMs = Math.max(5000, Number(process.env.HEARTBEAT_INTERVAL_MS || 15000));
const recoveryMs = Math.max(10000, Number(process.env.RECOVERY_INTERVAL_MS || 30000));
const reconnectDelays = [1000, 2000, 5000, 10000, 30000];
const supabase = missingConfig.length ? null : createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: {
    heartbeatIntervalMs: heartbeatMs,
    reconnectAfterMs: tries => reconnectDelays[Math.min(tries, reconnectDelays.length - 1)],
  },
});

let tray;
let discoveryWindow;
let realtimeChannel;
let connectionStatus = "starting";
let processing = false;
let shuttingDown = false;
const queue = [];
const queuedIds = new Set();
const completedPrints = new Set();
const completedPrintsFile = join(app.getPath("userData"), "completed-print-jobs.json");

async function loadCompletedPrints() {
  try {
    const values = JSON.parse(await readFile(completedPrintsFile, "utf8"));
    for (const value of Array.isArray(values) ? values : []) completedPrints.add(String(value));
  } catch { /* first run or an unreadable cache starts clean */ }
}

async function rememberCompletedPrint(job) {
  completedPrints.add(String(job.id));
  if (job.idempotency_key) completedPrints.add(`key:${job.idempotency_key}`);
  const values = [...completedPrints].slice(-4000);
  completedPrints.clear();
  for (const value of values) completedPrints.add(value);
  await writeFile(completedPrintsFile, JSON.stringify(values), "utf8");
}

function wasAlreadyPrinted(job) {
  return completedPrints.has(String(job.id)) || (job.idempotency_key && completedPrints.has(`key:${job.idempotency_key}`));
}

function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function log(level, message, details) {
  const line = JSON.stringify({ at: new Date().toISOString(), level, message, ...(details ? { details } : {}) });
  console[level === "error" ? "error" : "log"](`[Humami Bridge] ${message}`, details || "");
  try {
    const logDir = join(app.getPath("userData"), "logs");
    const logFile = join(logDir, "bridge.log");
    await mkdir(logDir, { recursive: true });
    const info = await stat(logFile).catch(() => null);
    if (info && info.size > 5 * 1024 * 1024) await rename(logFile, join(logDir, `bridge-${Date.now()}.log`));
    await appendFile(logFile, `${line}\n`, "utf8");
  } catch (writeError) {
    console.error("[Humami Bridge] log write failed", writeError);
  }
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function money(cents) {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(Number(cents || 0) / 100);
}

async function jobHtml(job) {
  const payload = job.payload || {};
  const items = Array.isArray(payload.items) ? payload.items : [];
  const templateKey = job.job_type === "kitchen" ? "print_template_kitchen" : job.job_type === "provisional" ? "print_template_provisional" : "receipt";
  const { data: settings } = await supabase.from("app_settings").select("key,value").in("key", [templateKey, "receipt", "store_profile"]);
  const receipt = settings?.find(row => row.key === templateKey)?.value || settings?.find(row => row.key === "receipt")?.value || {};
  const store = settings?.find(row => row.key === "store_profile")?.value || {};
  const defaultTemplate = `<div class="brand">{{store_name}}</div><div class="subtitle">{{store_subtitle}}</div><div class="meta">Bill #{{invoice_number}} · Bàn {{table}}</div><div class="items">{{items}}</div><div class="row"><span>Tạm tính</span><b>{{subtotal}}</b></div><div class="row"><span>Giảm giá</span><b>- {{discount}}</b></div><div class="row grand-total"><span>Tổng cộng</span><b>{{total}}</b></div><div class="footer">{{footer}}</div>`;
  const defaultCss = `.brand{text-align:center;font-size:24px;font-weight:900;letter-spacing:3px}.subtitle{text-align:center;margin:3px 0 14px}.meta{padding:8px 0;border-block:1px dashed #000}.item,.row{display:flex;justify-content:space-between;gap:8px;padding:7px 0;border-bottom:1px dashed #999}.grand-total{font-size:18px;border-top:2px solid #000;margin-top:5px}.footer{text-align:center;margin-top:16px}`;
  const itemRows = job.job_type === "kitchen"
    ? `<div class="item kitchen-item"><span>${escapeHtml(payload.quantity)} × ${escapeHtml(payload.item_name)}</span></div>${payload.note ? `<div class="note">${escapeHtml(payload.note)}</div>` : ""}`
    : items.map(item => `<div class="item"><span>${escapeHtml(item.quantity)} × ${escapeHtml(item.name)}</span><b>${money(item.line_total)}</b></div>`).join("");
  const language = payload.locale || receipt.default_language || "vi";
  const values = {
    store_name: store.name || "HUMAMI", store_subtitle: store.subtitle || "SUSHI BAR",
    invoice_number: payload.invoice_number || payload.order_number || "", table: payload.table || "",
    subtotal: money(payload.subtotal), discount: money(payload.discount_amount), total: money(payload.total),
    footer: language === "de" ? receipt.footer_de || "Vielen Dank!" : receipt.footer_vi || "Cảm ơn quý khách!",
  };
  if (Array.isArray(receipt.report_blocks)) {
    const html = receipt.report_blocks.filter(block => block.visible !== false).map(block => {
      const label = language === "de" ? block.label_de : block.label_vi;
      const type = block.type || block.id;
      if (type === "logo") return /^data:image\/(png|jpeg|webp);base64,/i.test(receipt.logo_data_url || "") ? `<img class="receipt-logo" src="${receipt.logo_data_url}" />` : "";
      if (type === "brand") return `<div class="brand">${escapeHtml(values.store_name)}</div>`;
      if (type === "subtitle") return `<div class="subtitle">${escapeHtml(values.store_subtitle)}</div>`;
      if (type === "address") return `<div class="address">${escapeHtml(store.address || "")}</div>`;
      if (type === "meta") return `<div class="meta">${job.job_type === "kitchen" ? escapeHtml(payload.station || job.station) : "Bill"} #${escapeHtml(values.invoice_number)} · ${language === "de" ? "Tisch" : "Bàn"} ${escapeHtml(values.table)}</div>`;
      if (type === "items") return itemRows;
      if (type === "custom_text") return `<div class="custom-text">${escapeHtml(language === "de" ? block.content_de : block.content_vi)}</div>`;
      if (type === "footer") return `<div class="footer">${escapeHtml(values.footer)}</div>`;
      if (type === "subtotal") return `<div class="row"><span>${escapeHtml(label)}</span><b>${escapeHtml(values.subtotal)}</b></div>`;
      if (type === "discount") return `<div class="row"><span>${escapeHtml(label)}</span><b>- ${escapeHtml(values.discount)}</b></div>`;
      if (type === "total") return `<div class="row grand-total"><span>${escapeHtml(label)}</span><b>${escapeHtml(values.total)}</b></div>`;
      return "";
    }).join("");
    const padding = receipt.density === "compact" ? 4 : 8;
    const css = `.receipt-logo{display:block;max-width:70%;max-height:80px;object-fit:contain;margin:0 auto 8px}.brand{text-align:center;font-size:2em;font-weight:900;letter-spacing:3px}.subtitle,.address,.custom-text{text-align:center;margin:3px 0 10px}.meta{padding:${padding}px 0;border-block:1px dashed #000}.item,.row{display:flex;justify-content:space-between;gap:8px;padding:${padding}px 0;border-bottom:1px dashed #999}.grand-total{font-size:1.5em;border-top:2px solid #000;margin-top:5px}.footer{text-align:center;margin-top:16px}#print-content{font-size:${Number(receipt.font_size) || 12}px}`;
    return { html, css, paper_width_mm: Number(receipt.paper_width_mm) || undefined };
  }
  const html = String(receipt.template_html || defaultTemplate).replace(/{{items}}/g, itemRows).replace(/{{(\w+)}}/g, (_, key) => escapeHtml(values[key] ?? ""));
  return { html, css: String(receipt.template_css || defaultCss), paper_width_mm: Number(receipt.paper_width_mm) || undefined };
}

function wrapPrintHtml(html, paperWidth, customCss = "") {
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${paperWidth}mm auto;margin:0}*{box-sizing:border-box}html,body{width:${paperWidth}mm;margin:0;padding:0;background:#fff;color:#000}body{font:12px Arial,sans-serif}#print-content{width:${paperWidth}mm;padding:4mm}h1{text-align:center;letter-spacing:2px}.row{display:flex;justify-content:space-between;gap:8px;padding:5px 0;border-bottom:1px dashed}.total{font-size:18px;font-weight:800;border-top:2px solid;margin-top:8px;padding-top:8px}.center{text-align:center}.meta{border-block:2px solid;padding:7px 0}.item{font-size:22px;font-weight:700;margin:16px 0}.note{border:2px solid;padding:8px;font-weight:700}${customCss}</style></head><body><div id="print-content">${html}</div></body></html>`;
}

async function resolvePrinter(job) {
  const directName = job.device_name || job.printer_name || job.payload?.device_name || job.payload?.printer_name;
  const directWidth = Number(job.paper_width_mm || job.payload?.paper_width_mm);
  if (directName) return { device_name: directName, paper_width_mm: directWidth || 80 };
  if (!supabase) throw new Error("Bridge is not configured");
  if (job.printer_id) {
    const { data } = await supabase.from("printers").select("*").eq("id", job.printer_id).maybeSingle();
    if (data?.is_active) return data;
  }
  const { data } = await supabase.from("printers").select("*").eq("station", job.station).eq("is_active", true).limit(1).maybeSingle();
  if (data) return data;
  if (job.station === "BAR") {
    const { data: kitchenPrinter } = await supabase.from("printers").select("*").eq("station", "KITCHEN").eq("is_active", true).limit(1).maybeSingle();
    return kitchenPrinter;
  }
  return null;
}

async function silentPrint(job) {
  const printer = await resolvePrinter(job);
  if (!printer) throw new Error(`No active printer for station ${job.station}`);
  const suppliedHtml = job.html || job.payload?.html;
  const rendered = suppliedHtml ? { html: suppliedHtml, css: "", paper_width_mm: Number(job.paper_width_mm || job.payload?.paper_width_mm) || undefined } : await jobHtml(job);
  const paperWidth = Number(rendered.paper_width_mm || printer.paper_width_mm) === 58 ? 58 : 80;
  const body = rendered.html.replace(/^.*?<body>/s, "").replace(/<\/body>.*$/s, "");
  const printWindow = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  try {
    await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(wrapPrintHtml(body, paperWidth, rendered.css))}`);
    if (/microsoft print to pdf/i.test(printer.device_name)) {
      const outputDir = join(app.getPath("downloads"), "Humami Print Tests");
      const outputPath = join(outputDir, `${job.job_type || "print"}-${job.id}.pdf`);
      await mkdir(outputDir, { recursive: true });
      const contentHeightPixels = await printWindow.webContents.executeJavaScript("document.getElementById('print-content').getBoundingClientRect().height");
      const pageWidthInches = paperWidth / 25.4;
      const pageHeightInches = Math.max(2, Number(contentHeightPixels || 192) / 96);
      const pdf = await printWindow.webContents.printToPDF({ printBackground: true, pageSize: { width: pageWidthInches, height: pageHeightInches }, margins: { top: 0, bottom: 0, left: 0, right: 0 } });
      await writeFile(outputPath, pdf);
      return { device_name: printer.device_name, paper_width_mm: paperWidth, output_path: outputPath };
    }
    await new Promise((resolve, reject) => printWindow.webContents.print({
      silent: true,
      printBackground: true,
      deviceName: printer.device_name,
      pageSize: { width: paperWidth * 1000, height: 297000 },
      margins: { marginType: "none" },
    }, (success, reason) => success ? resolve() : reject(new Error(reason || "Print failed"))));
  } finally {
    printWindow.destroy();
  }
  return { device_name: printer.device_name, paper_width_mm: paperWidth };
}

async function authenticate() {
  if (!supabase || !usesStaffLogin) return;
  const normalized = process.env.BRIDGE_USERNAME.trim().toLowerCase();
  const email = normalized.includes("@") ? normalized : `${normalized}@staff.humami.de`;
  const { error } = await supabase.auth.signInWithPassword({ email, password: process.env.BRIDGE_PASSWORD });
  if (error) throw new Error(`Bridge login failed: ${error.message}`);
  await log("info", "bridge account authenticated", { username: normalized });
}

function enqueue(job) {
  if (!job?.id || job.status !== "queued" || queuedIds.has(job.id)) return;
  if (job.next_retry_at && Date.parse(job.next_retry_at) > Date.now()) return;
  queuedIds.add(job.id);
  queue.push(job);
  updateTray();
  void processQueue();
}

async function processQueue() {
  if (processing || shuttingDown || !supabase) return;
  processing = true;
  updateTray();
  while (queue.length && !shuttingDown) {
    const job = queue.shift();
    queuedIds.delete(job.id);
    let claimed;
    let printCompleted = false;
    try {
      const { data, error: claimError } = await supabase.from("print_jobs")
        .update({ status: "processing", bridge_id: bridgeId, started_at: new Date().toISOString(), attempts: Number(job.attempts || 0) + 1 })
        .eq("id", job.id).eq("status", "queued").select("*").maybeSingle();
      if (claimError) throw claimError;
      claimed = data;
      if (!claimed) continue;
      if (wasAlreadyPrinted(claimed)) {
        await reportResult(claimed.id, "done", null);
        await log("info", "duplicate print suppressed", { id: claimed.id, idempotency_key: claimed.idempotency_key });
        continue;
      }
      await log("info", "printing job", { id: claimed.id, type: claimed.job_type, station: claimed.station });
      const printed = await silentPrint(claimed);
      printCompleted = true;
      await rememberCompletedPrint(claimed);
      await reportResult(claimed.id, "done", null);
      await log("info", "job done", { id: claimed.id, ...printed });
    } catch (error) {
      const message = errorText(error);
      if (!printCompleted && claimed) await reportFailure(claimed, message).catch(reportError => log("error", "failed result callback", { id: claimed.id, error: errorText(reportError) }));
      await log("error", printCompleted ? "done result callback failed" : "job failed", { id: job.id, error: message });
    }
    updateTray();
  }
  processing = false;
  updateTray();
}

async function reportFailure(job, errorMessage) {
  const attempts = Number(job.attempts || 1);
  const maxAttempts = Number(job.max_attempts || 5);
  const exhausted = attempts >= maxAttempts;
  const retryDelaySeconds = Math.min(300, 5 * (2 ** Math.max(0, attempts - 1)));
  const patch = exhausted
    ? { status: "failed", error_message: errorMessage, finished_at: new Date().toISOString(), dead_lettered_at: new Date().toISOString(), last_attempt_at: new Date().toISOString() }
    : { status: "queued", error_message: errorMessage, bridge_id: null, started_at: null, finished_at: null, last_attempt_at: new Date().toISOString(), next_retry_at: new Date(Date.now() + retryDelaySeconds * 1000).toISOString() };
  const { error } = await supabase.from("print_jobs").update(patch).eq("id", job.id);
  if (error) throw error;
  await log(exhausted ? "error" : "info", exhausted ? "job moved to dead letter" : "job scheduled for retry", { id: job.id, attempts, max_attempts: maxAttempts, retry_delay_seconds: exhausted ? null : retryDelaySeconds });
}

async function reportResult(jobId, status, errorMessage) {
  let lastError;
  for (let attempt = 0; attempt < reconnectDelays.length; attempt += 1) {
    const { error } = await supabase.from("print_jobs").update({ status, error_message: errorMessage, finished_at: new Date().toISOString() }).eq("id", jobId);
    if (!error) return;
    lastError = error;
    await wait(reconnectDelays[attempt]);
  }
  throw lastError || new Error("Result callback failed");
}

async function recoverQueuedJobs() {
  if (!supabase) return;
  const { data, error } = await supabase.from("print_jobs").select("*").eq("status", "queued").or(`next_retry_at.is.null,next_retry_at.lte.${new Date().toISOString()}`).order("created_at").limit(100);
  if (error) return log("error", "queue recovery failed", { error: error.message });
  for (const job of data || []) enqueue(job);
}

function connectRealtime() {
  if (!supabase) return;
  if (realtimeChannel) supabase.removeChannel(realtimeChannel);
  realtimeChannel = supabase.channel(`print-bridge:${bridgeId}`, { config: { presence: { key: bridgeId } } })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "print_jobs" }, payload => enqueue(payload.new))
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "print_jobs" }, payload => enqueue(payload.new))
    .subscribe(async status => {
      connectionStatus = status.toLowerCase();
      updateTray();
      await log(status === "SUBSCRIBED" ? "info" : "error", `websocket ${status.toLowerCase()}`);
      if (status === "SUBSCRIBED") {
        await realtimeChannel.track({ bridge_id: bridgeId, status: "online", at: new Date().toISOString() });
        await recoverQueuedJobs();
      }
    });
}

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Private-Network": "true", "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(payload));
}

function startDiscoveryServer() {
  discoveryWindow = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  const server = createServer(async (request, response) => {
    if (request.method === "OPTIONS") return sendJson(response, 204, {});
    if (request.method === "GET" && request.url === "/health") return sendJson(response, 200, { ok: true, bridge_id: bridgeId, websocket: connectionStatus, queue: queue.length, processing });
    if (request.method === "GET" && request.url === "/printers") {
      try {
        const printers = await discoveryWindow.webContents.getPrintersAsync();
        return sendJson(response, 200, { ok: true, printers: printers.map(printer => ({ name: printer.name, display_name: printer.displayName || printer.name, description: printer.description || "", status: printer.status, is_default: Boolean(printer.isDefault) })) });
      } catch (error) { return sendJson(response, 500, { ok: false, error: errorText(error) }); }
    }
    return sendJson(response, 404, { ok: false, error: "Not found" });
  });
  server.listen(discoveryPort, "127.0.0.1", () => void log("info", "local API started", { port: discoveryPort }));
  server.on("error", error => void log("error", "local API failed", { error: errorText(error) }));
}

function trayIcon() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="8" fill="#f4510b"/><path d="M9 11h14v10H9zM12 7h8v5h-8zm0 12h8v6h-8z" fill="white"/></svg>`;
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`).resize({ width: 16, height: 16 });
}

function updateTray() {
  if (!tray) return;
  const status = missingConfig.length ? "Chưa cấu hình" : connectionStatus === "subscribed" ? "Đã kết nối" : `Mất kết nối (${connectionStatus})`;
  tray.setToolTip(`Humami Print Bridge · ${status} · ${queue.length} job`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Humami Print Bridge", enabled: false },
    { label: `WebSocket: ${status}`, enabled: false },
    { label: `Hàng đợi: ${queue.length}${processing ? " · đang in" : ""}`, enabled: false },
    { type: "separator" },
    { label: "Quét lại hàng đợi", click: () => void recoverQueuedJobs() },
    { label: "Mở thư mục cấu hình", click: () => void shell.openPath(app.getPath("userData")) },
    { label: "Mở thư mục log", click: () => void shell.openPath(join(app.getPath("userData"), "logs")) },
    { type: "separator" },
    { label: "Thoát", click: () => { shuttingDown = true; app.quit(); } },
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
app.whenReady().then(async () => {
  app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true, name: "Humami Print Bridge" });
  tray = new Tray(trayIcon());
  await loadCompletedPrints();
  updateTray();
  startDiscoveryServer();
  if (missingConfig.length) {
    connectionStatus = "configuration_error";
    await log("error", "missing configuration", { keys: missingConfig, config_file: join(app.getPath("userData"), ".env") });
  } else {
    try {
      await authenticate();
      connectRealtime();
    } catch (error) {
      connectionStatus = "authentication_error";
      await log("error", "authentication failed", { error: errorText(error) });
    }
  }
  setInterval(() => { if (connectionStatus === "subscribed" && realtimeChannel) void realtimeChannel.track({ bridge_id: bridgeId, status: "online", at: new Date().toISOString() }); }, heartbeatMs);
  setInterval(() => void recoverQueuedJobs(), recoveryMs);
  await log("info", "bridge started", { bridge_id: bridgeId, version: app.getVersion() });
});
app.on("window-all-closed", event => event.preventDefault());
app.on("before-quit", () => { shuttingDown = true; });
