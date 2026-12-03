import { app, BrowserWindow, Menu, Tray, nativeImage, shell } from "electron";
import { createClient } from "@supabase/supabase-js";
import { createServer } from "node:http";
import { appendFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { config as loadEnv } from "dotenv";
import { contentHeightMicrons, mergeInvoiceItemTranslations, staleBeforeIso, withTimeout, wrapPrintHtml } from "./lib/print-core.mjs";
import { renderJobHtml } from "./lib/receipt-renderer.mjs";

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
const processingLeaseMs = Math.max(60000, Number(process.env.PROCESSING_LEASE_MS || 300000));
const printTimeoutMs = Math.min(processingLeaseMs - 5000, Math.max(10000, Number(process.env.PRINT_TIMEOUT_MS || 120000)));
const reconnectDelays = [1000, 2000, 5000, 10000, 30000];
const supabase = missingConfig.length ? null : createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: true },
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
let activeJobId = null;
let authenticationPromise = null;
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
  const temporaryFile = `${completedPrintsFile}.${process.pid}.tmp`;
  await writeFile(temporaryFile, JSON.stringify(values), "utf8");
  await rename(temporaryFile, completedPrintsFile);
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

async function jobHtml(job) {
  const templateKey = job.job_type === "kitchen" ? "print_template_kitchen" : job.job_type === "provisional" ? "print_template_provisional" : "receipt";
  const { data: settings, error } = await supabase.from("app_settings").select("key,value").in("key", [templateKey, "receipt", "store_profile"]);
  if (error) throw error;
  return renderJobHtml(await enrichLocalizedJob(job), settings || []);
}

async function enrichLocalizedJob(job) {
  const payload = job.payload || {};
  if ((job.job_type === "receipt" || job.job_type === "reprint") && job.invoice_id && Array.isArray(payload.items) && payload.items.some(item => !item.name_de)) {
    const { data, error } = await supabase.from("invoice_items").select("item_name,item_name_de").eq("invoice_id", job.invoice_id).order("id");
    if (error) await log("error", "invoice translation lookup failed", { id: job.id, error: error.message });
    else return { ...job, payload: { ...payload, items: mergeInvoiceItemTranslations(payload.items, data || []) } };
  }
  if (job.job_type === "kitchen" && job.order_id && !Array.isArray(payload.items) && payload.item_name && !payload.item_name_de) {
    const { data, error } = await supabase.from("order_items").select("custom_name,custom_name_de,menu_item:menu_items(name,name_de)").eq("order_id", job.order_id).limit(100);
    if (error) await log("error", "kitchen translation lookup failed", { id: job.id, error: error.message });
    else {
      const match = data?.find(row => (row.custom_name || row.menu_item?.name) === payload.item_name);
      const translatedName = match?.custom_name_de || match?.menu_item?.name_de;
      if (translatedName) return { ...job, payload: { ...payload, item_name_de: translatedName } };
    }
  }
  return job;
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
    await withTimeout(printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(wrapPrintHtml(body, paperWidth, rendered.css))}`), printTimeoutMs, "Loading print document");
    const contentHeightPixels = await withTimeout(printWindow.webContents.executeJavaScript("document.getElementById('print-content').getBoundingClientRect().height"), printTimeoutMs, "Measuring print document");
    const pageHeightMicrons = contentHeightMicrons(contentHeightPixels);
    if (/microsoft print to pdf/i.test(printer.device_name)) {
      const outputDir = join(app.getPath("downloads"), "Humami Print Tests");
      const outputPath = join(outputDir, `${job.job_type || "print"}-${job.id}.pdf`);
      await mkdir(outputDir, { recursive: true });
      const pageWidthInches = paperWidth / 25.4;
      const pageHeightInches = pageHeightMicrons / 25400;
      const pdf = await withTimeout(printWindow.webContents.printToPDF({ printBackground: true, pageSize: { width: pageWidthInches, height: pageHeightInches }, margins: { top: 0, bottom: 0, left: 0, right: 0 } }), printTimeoutMs, "Creating print PDF");
      await writeFile(outputPath, pdf);
      return { device_name: printer.device_name, paper_width_mm: paperWidth, output_path: outputPath };
    }
    await withTimeout(new Promise((resolve, reject) => printWindow.webContents.print({
      silent: true,
      printBackground: true,
      deviceName: printer.device_name,
      pageSize: { width: paperWidth * 1000, height: pageHeightMicrons },
      margins: { marginType: "none" },
    }, (success, reason) => success ? resolve() : reject(new Error(reason || "Print failed")))), printTimeoutMs, "Sending document to printer");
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
  await supabase.auth.startAutoRefresh();
  await log("info", "bridge account authenticated", { username: normalized });
}

async function ensureAuthenticated() {
  if (!supabase || !usesStaffLogin) return;
  if (authenticationPromise) return authenticationPromise;
  authenticationPromise = (async () => {
    const { data, error } = await supabase.auth.getSession();
    if (!error && data.session) return;
    await authenticate();
  })();
  try {
    await authenticationPromise;
  } finally {
    authenticationPromise = null;
  }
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
      activeJobId = claimed.id;
      if (wasAlreadyPrinted(claimed)) {
        await reportResult(claimed.id, "done", null);
        await log("info", "duplicate print suppressed", { id: claimed.id, idempotency_key: claimed.idempotency_key });
        continue;
      }
      await log("info", "printing job", { id: claimed.id, type: claimed.job_type, station: claimed.station });
      const printed = await silentPrint(claimed);
      printCompleted = true;
      await rememberCompletedPrint(claimed).catch(cacheError => log("error", "completed print cache write failed", { id: claimed.id, error: errorText(cacheError) }));
      await reportResult(claimed.id, "done", null);
      await log("info", "job done", { id: claimed.id, ...printed });
    } catch (error) {
      const message = errorText(error);
      if (!printCompleted && claimed) await reportFailure(claimed, message).catch(reportError => log("error", "failed result callback", { id: claimed.id, error: errorText(reportError) }));
      await log("error", printCompleted ? "done result callback failed" : "job failed", { id: job.id, error: message });
    } finally {
      if (activeJobId === claimed?.id) activeJobId = null;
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
  try {
    await ensureAuthenticated();
  } catch (error) {
    connectionStatus = "authentication_error";
    updateTray();
    return log("error", "queue recovery authentication failed", { error: errorText(error) });
  }
  await recoverStaleProcessingJobs();
  const { data, error } = await supabase.from("print_jobs").select("*").eq("status", "queued").or(`next_retry_at.is.null,next_retry_at.lte.${new Date().toISOString()}`).order("created_at").limit(100);
  if (error) return log("error", "queue recovery failed", { error: error.message });
  for (const job of data || []) enqueue(job);
}

async function recoverStaleProcessingJobs() {
  let query = supabase.from("print_jobs").select("*").eq("status", "processing").lt("started_at", staleBeforeIso(processingLeaseMs)).order("started_at").limit(100);
  if (activeJobId) query = query.neq("id", activeJobId);
  const { data, error } = await query;
  if (error) return log("error", "stale processing scan failed", { error: error.message });
  for (const job of data || []) {
    const exhausted = Number(job.attempts || 0) >= Number(job.max_attempts || 5);
    const patch = exhausted
      ? { status: "failed", error_message: "Bridge lease expired after maximum attempts", finished_at: new Date().toISOString(), dead_lettered_at: new Date().toISOString(), last_attempt_at: new Date().toISOString() }
      : { status: "queued", error_message: "Recovered after bridge lease expired", bridge_id: null, started_at: null, finished_at: null, next_retry_at: null, last_attempt_at: new Date().toISOString() };
    let update = supabase.from("print_jobs").update(patch).eq("id", job.id).eq("status", "processing");
    if (job.started_at) update = update.eq("started_at", job.started_at);
    const { error: updateError } = await update;
    if (updateError) await log("error", "stale processing recovery failed", { id: job.id, error: updateError.message });
    else await log(exhausted ? "error" : "info", exhausted ? "stale job moved to dead letter" : "stale processing job recovered", { id: job.id, attempts: job.attempts });
  }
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
