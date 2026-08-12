export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

export function money(cents) {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(Number(cents || 0) / 100);
}

export function localizedItemName(item, language) {
  if (language === "de") return item?.name_de || item?.item_name_de || item?.name || item?.item_name || "";
  return item?.name || item?.item_name || item?.name_de || item?.item_name_de || "";
}

export function mergeInvoiceItemTranslations(items, invoiceItems) {
  return (Array.isArray(items) ? items : []).map((item, index) => ({
    ...item,
    name_de: item?.name_de || invoiceItems?.[index]?.item_name_de || invoiceItems?.[index]?.item_name || item?.name,
  }));
}

export function contentHeightMicrons(heightPixels, minimumMm = 50.8, maximumMm = 2000) {
  const measuredMm = (Math.max(1, Number(heightPixels) || 1) / 96) * 25.4;
  const heightMm = Math.min(maximumMm, Math.max(minimumMm, measuredMm + 1));
  return Math.ceil(heightMm * 1000);
}

export function staleBeforeIso(leaseMs, now = Date.now()) {
  return new Date(now - Math.max(1, Number(leaseMs) || 1)).toISOString();
}

export function wrapPrintHtml(html, paperWidth, customCss = "") {
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${paperWidth}mm auto;margin:0}*{box-sizing:border-box}html,body{width:${paperWidth}mm;margin:0;padding:0;background:#fff;color:#000}body{font:12px Arial,Helvetica,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}#print-content{width:${paperWidth}mm;padding:3.5mm 3mm;overflow:hidden}${customCss}</style></head><body><div id="print-content">${html}</div></body></html>`;
}

export async function withTimeout(promise, timeoutMs, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
