import { app, BrowserWindow } from "electron";
import { createClient } from "@supabase/supabase-js";
import { createServer } from "node:http";
import "dotenv/config";

const required = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"];
for (const key of required) {
  if (!process.env[key]) throw new Error(`${key} is required`);
}

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const bridgeId = process.env.HUMAMI_BRIDGE_ID || "humami-bridge";
const pollInterval = Math.max(1000, Number(process.env.POLL_INTERVAL_MS || 2500));
const discoveryPort = Math.max(1, Number(process.env.DISCOVERY_PORT || 17831));
let busy = false;
let discoveryWindow;

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Private-Network": "true",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(payload));
}

function startDiscoveryServer() {
  discoveryWindow = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  const server = createServer(async (request, response) => {
    if (request.method === "OPTIONS") return sendJson(response, 204, {});
    if (request.method === "GET" && request.url === "/health") {
      return sendJson(response, 200, { ok: true, bridge_id: bridgeId });
    }
    if (request.method === "GET" && request.url === "/printers") {
      try {
        const printers = await discoveryWindow.webContents.getPrintersAsync();
        return sendJson(response, 200, {
          ok: true,
          printers: printers.map(printer => ({
            name: printer.name,
            display_name: printer.displayName || printer.name,
            description: printer.description || "",
            status: printer.status,
            is_default: Boolean(printer.isDefault),
          })),
        });
      } catch (error) {
        return sendJson(response, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return sendJson(response, 404, { ok: false, error: "Not found" });
  });
  server.listen(discoveryPort, "127.0.0.1", () => {
    console.log(`[Humami Bridge] printer discovery: http://127.0.0.1:${discoveryPort}`);
  });
  server.on("error", error => console.error("[Humami Bridge] discovery server", error));
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function money(cents) {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(Number(cents || 0) / 100);
}

function receiptHtml(job) {
  const payload = job.payload || {};
  if (job.job_type === "kitchen") {
    return `<!doctype html><html><head><meta charset="utf-8"><style>body{font:700 16px Arial;margin:6mm;color:#000}h1{font-size:25px;margin:0 0 8px}.meta{border-block:2px solid;padding:7px 0}.item{font-size:22px;margin:16px 0}.note{border:2px solid;padding:8px}</style></head><body><h1>${escapeHtml(payload.station)} · Tisch ${escapeHtml(payload.table)}</h1><div class="meta">Order #${escapeHtml(payload.order_number)}</div><div class="item">${escapeHtml(payload.quantity)} × ${escapeHtml(payload.item_name)}</div>${payload.note ? `<div class="note">${escapeHtml(payload.note)}</div>` : ""}</body></html>`;
  }
  const items = Array.isArray(payload.items) ? payload.items : [];
  return `<!doctype html><html><head><meta charset="utf-8"><style>body{font:12px Arial;margin:4mm;color:#000}h1{text-align:center;letter-spacing:2px}.row{display:flex;justify-content:space-between;gap:8px;padding:5px 0;border-bottom:1px dashed}.total{font-size:18px;font-weight:800;border-top:2px solid;margin-top:8px;padding-top:8px}.center{text-align:center}</style></head><body><h1>HUMAMI</h1><p class="center">SUSHI BAR</p><div>Rechnung #${escapeHtml(payload.invoice_number)} · Tisch ${escapeHtml(payload.table)}</div>${items.map(item => `<div class="row"><span>${escapeHtml(item.quantity)} × ${escapeHtml(item.name)}</span><b>${money(item.line_total)}</b></div>`).join("")}<div class="row"><span>Zwischensumme</span><b>${money(payload.subtotal)}</b></div><div class="row"><span>Rabatt</span><b>− ${money(payload.discount_amount)}</b></div><div class="row total"><span>Gesamt</span><b>${money(payload.total)}</b></div><p class="center">Vielen Dank!</p></body></html>`;
}

async function resolvePrinter(job) {
  if (job.printer_id) {
    const { data } = await supabase.from("printers").select("*").eq("id", job.printer_id).maybeSingle();
    if (data?.is_active) return data;
  }
  const { data } = await supabase.from("printers").select("*").eq("station", job.station).eq("is_active", true).limit(1).maybeSingle();
  return data;
}

async function printJob(job) {
  const printer = await resolvePrinter(job);
  if (!printer) throw new Error(`No active printer for station ${job.station}`);
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  try {
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(receiptHtml(job))}`);
    await new Promise((resolve, reject) => {
      window.webContents.print({
        silent: true,
        printBackground: true,
        deviceName: printer.device_name,
        margins: { marginType: "none" },
      }, (success, reason) => success ? resolve() : reject(new Error(reason || "Print failed")));
    });
  } finally {
    window.destroy();
  }
}

async function poll() {
  if (busy) return;
  busy = true;
  try {
    const { data: jobs, error } = await supabase.from("print_jobs").select("*").eq("status", "queued").order("created_at").limit(5);
    if (error) throw error;
    for (const job of jobs || []) {
      const { data: claimed } = await supabase.from("print_jobs")
        .update({ status: "processing", bridge_id: bridgeId, started_at: new Date().toISOString(), attempts: job.attempts + 1 })
        .eq("id", job.id).eq("status", "queued").select("*").maybeSingle();
      if (!claimed) continue;
      try {
        await printJob(claimed);
        await supabase.from("print_jobs").update({ status: "done", finished_at: new Date().toISOString(), error_message: null }).eq("id", claimed.id);
      } catch (error) {
        await supabase.from("print_jobs").update({
          status: claimed.attempts >= 2 ? "failed" : "queued",
          error_message: error instanceof Error ? error.message : String(error),
          finished_at: new Date().toISOString(),
        }).eq("id", claimed.id);
      }
    }
  } catch (error) {
    console.error("[Humami Bridge]", error);
  } finally {
    busy = false;
  }
}

app.whenReady().then(() => {
  console.log(`[Humami Bridge] ${bridgeId} started`);
  startDiscoveryServer();
  poll();
  setInterval(poll, pollInterval);
});
app.on("window-all-closed", event => event.preventDefault());
