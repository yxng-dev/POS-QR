import { escapeHtml, localizedItemName, money } from "./print-core.mjs";

const COPY = {
  vi: {
    kitchen: "PHIẾU BẾP / BAR",
    provisional: "PHIẾU TẠM TÍNH",
    receipt: "HÓA ĐƠN THANH TOÁN",
    reprint: "BẢN SAO HÓA ĐƠN",
    order: "Mã phiếu",
    invoice: "Số hóa đơn",
    table: "Bàn",
    time: "Thời gian",
    item: "Món",
    amount: "Thành tiền",
    payment: "Thanh toán",
    cash: "Tiền mặt",
    card: "Thẻ",
    given: "Tiền khách đưa",
    change: "Tiền thừa",
    note: "Ghi chú",
  },
  de: {
    kitchen: "KÜCHENBON / BAR",
    provisional: "PROFORMA",
    receipt: "RECHNUNG",
    reprint: "RECHNUNGSKOPIE",
    order: "Bonnummer",
    invoice: "Rechnungsnr.",
    table: "Tisch",
    time: "Zeit",
    item: "Artikel",
    amount: "Betrag",
    payment: "Zahlung",
    cash: "Bar",
    card: "Karte",
    given: "Gegeben",
    change: "Rückgeld",
    note: "Hinweis",
  },
};

function templateKind(jobType) {
  return ["kitchen", "provisional", "reprint"].includes(jobType) ? jobType : "receipt";
}

function brandClass(value) {
  const length = Array.from(String(value || "").trim()).length;
  if (length > 22) return "brand brand-extra-long";
  if (length > 12) return "brand brand-long";
  return "brand";
}

function timestampFor(job) {
  const payload = job.payload || {};
  return payload.paid_at || payload.submitted_at || payload.created_at || job.created_at;
}

function localizedDate(value, language, timeZone) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const options = { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: timeZone || "Europe/Berlin" };
  try {
    return new Intl.DateTimeFormat(language === "de" ? "de-DE" : "vi-VN", options).format(date);
  } catch {
    options.timeZone = "Europe/Berlin";
    return new Intl.DateTimeFormat(language === "de" ? "de-DE" : "vi-VN", options).format(date);
  }
}

function paymentLabel(method, copy) {
  const normalized = String(method || "").toLowerCase();
  if (normalized === "cash") return copy.cash;
  if (["card", "credit_card", "debit_card"].includes(normalized)) return copy.card;
  return String(method || "").toUpperCase();
}

function renderMeta(job, language, invoiceNumber, table, timeZone) {
  const kind = templateKind(job.job_type);
  const copy = COPY[language] || COPY.vi;
  const reference = invoiceNumber || job.payload?.order_number || "—";
  const time = localizedDate(timestampFor(job), language, timeZone);
  const referenceLabel = ["receipt", "reprint"].includes(kind) ? copy.invoice : copy.order;
  return `<section class="receipt-meta">
    <div class="receipt-type">${escapeHtml(copy[kind])}</div>
    <div class="meta-grid">
      <div class="meta-cell"><span>${escapeHtml(referenceLabel)}</span><b>#${escapeHtml(reference)}</b></div>
      <div class="meta-cell meta-table"><span>${escapeHtml(copy.table)}</span><b>${escapeHtml(table || "—")}</b></div>
      ${time ? `<div class="meta-cell meta-time"><span>${escapeHtml(copy.time)}</span><b>${escapeHtml(time)}</b></div>` : ""}
    </div>
  </section>`;
}

function renderItems(job, items, language) {
  const copy = COPY[language] || COPY.vi;
  const payload = job.payload || {};
  if (job.job_type === "kitchen") {
    // Grouped payloads carry an items array and print as ONE ticket per
    // station; legacy payloads hold a single item at the top level.
    const lines = items.length ? items : [payload];
    const rows = lines.map(item => `<div class="kitchen-line">
        <b class="kitchen-quantity">${escapeHtml(item.quantity || 1)}×</b>
        <span class="item-name">${escapeHtml(localizedItemName(item, language))}</span>
      </div>
      ${item.note ? `<div class="note"><span>${escapeHtml(copy.note)}</span>${escapeHtml(item.note)}</div>` : ""}`).join("");
    return `<div class="items kitchen-items">${rows}
    </div>`;
  }
  const rows = items.map(item => `<div class="item">
    <div class="item-main"><b class="item-quantity">${escapeHtml(item.quantity)}×</b><span class="item-name">${escapeHtml(localizedItemName(item, language))}${item.note ? `<small>${escapeHtml(item.note)}</small>` : ""}</span></div>
    <b class="item-price">${money(item.line_total)}</b>
  </div>`).join("");
  return `<div class="items"><div class="items-head"><span>${escapeHtml(copy.item)}</span><span>${escapeHtml(copy.amount)}</span></div>${rows}</div>`;
}

function renderPayment(payload, language) {
  if (!payload.payment_method) return "";
  const copy = COPY[language] || COPY.vi;
  const cashRows = String(payload.payment_method).toLowerCase() === "cash"
    ? `<div class="payment-row"><span>${escapeHtml(copy.given)}</span><b>${money(payload.cash_given)}</b></div><div class="payment-row"><span>${escapeHtml(copy.change)}</span><b>${money(payload.change_due)}</b></div>`
    : "";
  return `<div class="payment-details"><div class="payment-row"><span>${escapeHtml(copy.payment)}</span><b>${escapeHtml(paymentLabel(payload.payment_method, copy))}</b></div>${cashRows}</div>`;
}

export function receiptCss(config = {}, jobType = "receipt") {
  const rowPadding = config.density === "compact" ? 5 : 8;
  const fontSize = Math.min(16, Math.max(9, Number(config.font_size) || 12));
  const kitchenCss = jobType === "kitchen" ? `.receipt-meta{margin-bottom:12px}.kitchen-items{border-block:2px solid #000}.kitchen-line{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:10px;padding:12px 0}.kitchen-line + .kitchen-line{border-top:1px dotted #777}.kitchen-quantity{font-size:2.5em;line-height:1}.kitchen-line .item-name{font-size:1.5em;font-weight:900;line-height:1.15}.note{margin-top:9px;padding:9px;border:2px solid #000;font-size:1.15em;font-weight:800}.note span{display:block;margin-bottom:3px;font-size:.68em;letter-spacing:.08em;text-transform:uppercase}` : "";
  return `#print-content{font-size:${fontSize}px;line-height:1.35;font-variant-numeric:tabular-nums}.receipt{width:100%}.receipt-logo-wrap{display:grid;place-items:center;margin:0 0 8px}.receipt-logo{display:block;max-width:68%;max-height:68px;object-fit:contain}.brand{text-align:center;max-width:100%;font-size:1.75em;font-weight:900;letter-spacing:.07em;line-height:1.05;overflow-wrap:normal;word-break:normal}.brand-long{font-size:1.35em;letter-spacing:.035em;white-space:nowrap}.brand-extra-long{font-size:1.08em;letter-spacing:0;line-height:1.1;overflow-wrap:anywhere}.subtitle{text-align:center;margin:4px 0 0;font-size:.82em;font-weight:800;letter-spacing:.1em;text-transform:uppercase}.address{text-align:center;margin:6px auto 0;max-width:92%;font-size:.82em;line-height:1.4}.address span{display:block}.custom-text{text-align:center;margin:9px 0;padding:7px 0;border-block:1px dashed #777;font-weight:700}.receipt-meta{margin:13px 0 5px;padding:9px 0;border-top:2px solid #000;border-bottom:1px solid #000}.receipt-type{text-align:center;margin-bottom:8px;font-size:1.08em;font-weight:900;letter-spacing:.08em}.meta-grid{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 12px}.meta-cell{min-width:0}.meta-cell span{display:block;font-size:.67em;font-weight:700;letter-spacing:.06em;text-transform:uppercase}.meta-cell b{display:block;margin-top:1px;overflow-wrap:anywhere}.meta-table{text-align:right}.meta-time{grid-column:1/-1;display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding-top:5px;border-top:1px dotted #777}.meta-time span,.meta-time b{display:inline;margin:0}.items{margin-top:4px}.items-head{display:flex;justify-content:space-between;gap:8px;padding:5px 0 4px;border-bottom:1px solid #000;font-size:.68em;font-weight:800;letter-spacing:.08em;text-transform:uppercase}.item{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:${rowPadding}px 0;border-bottom:1px dotted #777}.item-main{display:flex;min-width:0;flex:1;gap:6px}.item-quantity{flex:0 0 auto;min-width:2em}.item-name{min-width:0;flex:1;overflow-wrap:anywhere}.item-name small{display:block;margin-top:2px;font-size:.78em;font-weight:400}.item-price{flex:0 0 auto;white-space:nowrap}.row{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:${Math.max(4, rowPadding - 2)}px 0}.row span{min-width:0}.row b{flex:0 0 auto;white-space:nowrap}.summary-row{border-bottom:1px dotted #777}.discount-row{font-weight:700}.grand-total{margin-top:5px;padding:9px 0;border-block:2px solid #000;font-size:1.42em;font-weight:900}.payment-details{padding:6px 0;border-bottom:1px solid #000}.payment-row{display:flex;justify-content:space-between;gap:8px;padding:3px 0;font-size:.88em}.payment-row b{white-space:nowrap}.footer{text-align:center;margin-top:14px;padding-top:11px;border-top:1px dashed #777;font-weight:700;line-height:1.45}${kitchenCss}`;
}

export function renderJobHtml(job, settings = []) {
  const payload = job.payload || {};
  const items = Array.isArray(payload.items) ? payload.items : [];
  const kind = templateKind(job.job_type);
  const templateKey = kind === "kitchen" ? "print_template_kitchen" : kind === "provisional" ? "print_template_provisional" : "receipt";
  const receipt = settings.find(row => row.key === templateKey)?.value || settings.find(row => row.key === "receipt")?.value || {};
  const store = settings.find(row => row.key === "store_profile")?.value || {};
  const language = payload.locale || receipt.default_language || "vi";
  const copy = COPY[language] || COPY.vi;
  const itemRows = renderItems(job, items, language);
  const values = {
    store_name: store.name || "HUMAMI",
    store_subtitle: store.subtitle || "SUSHI BAR",
    invoice_number: payload.invoice_number || payload.order_number || "",
    table: payload.table || "",
    subtotal: money(payload.subtotal),
    discount: money(payload.discount_amount),
    total: money(payload.total),
    footer: language === "de" ? receipt.footer_de || "Vielen Dank!" : receipt.footer_vi || "Cảm ơn quý khách!",
  };
  const defaultTemplate = `<div class="${brandClass(values.store_name)}">{{store_name}}</div><div class="subtitle">{{store_subtitle}}</div>${renderMeta(job, language, values.invoice_number, values.table, store.timezone)}${itemRows}<div class="row summary-row"><span>${language === "de" ? "Zwischensumme" : "Tạm tính"}</span><b>{{subtotal}}</b></div>${Number(payload.discount_amount || 0) ? `<div class="row summary-row discount-row"><span>${language === "de" ? "Rabatt" : "Giảm giá"}</span><b>- {{discount}}</b></div>` : ""}<div class="row grand-total"><span>${language === "de" ? "Gesamt" : "Tổng cộng"}</span><b>{{total}}</b></div>${renderPayment(payload, language)}<div class="footer">{{footer}}</div>`;
  const standardCss = receiptCss(receipt, kind);

  if (Array.isArray(receipt.report_blocks)) {
    const blocks = receipt.report_blocks.filter(block => block.visible !== false).map(block => {
      const label = language === "de" ? block.label_de || block.label_vi : block.label_vi || block.label_de;
      const type = block.type || block.id;
      if (type === "logo") return /^data:image\/(png|jpeg|webp);base64,/i.test(receipt.logo_data_url || "") ? `<div class="receipt-logo-wrap"><img class="receipt-logo" alt="" src="${receipt.logo_data_url}" /></div>` : "";
      if (type === "brand") return `<div class="${brandClass(values.store_name)}">${escapeHtml(values.store_name)}</div>`;
      if (type === "subtitle") return `<div class="subtitle">${escapeHtml(values.store_subtitle)}</div>`;
      if (type === "address") return store.address || store.phone ? `<div class="address">${store.address ? `<span>${escapeHtml(store.address)}</span>` : ""}${store.phone ? `<span>${escapeHtml(store.phone)}</span>` : ""}</div>` : "";
      if (type === "meta") return renderMeta(job, language, values.invoice_number, values.table, store.timezone);
      if (type === "items") return itemRows;
      if (type === "custom_text") return `<div class="custom-text">${escapeHtml(language === "de" ? block.content_de : block.content_vi)}</div>`;
      if (type === "footer") return `<div class="footer">${escapeHtml(values.footer)}</div>`;
      if (type === "subtotal") return `<div class="row summary-row"><span>${escapeHtml(label || (language === "de" ? "Zwischensumme" : "Tạm tính"))}</span><b>${escapeHtml(values.subtotal)}</b></div>`;
      if (type === "discount") return Number(payload.discount_amount || 0) ? `<div class="row summary-row discount-row"><span>${escapeHtml(label || (language === "de" ? "Rabatt" : "Giảm giá"))}</span><b>- ${escapeHtml(values.discount)}</b></div>` : "";
      if (type === "total") return `<div class="row grand-total"><span>${escapeHtml(label || copy.amount)}</span><b>${escapeHtml(values.total)}</b></div>${renderPayment(payload, language)}`;
      return "";
    }).join("");
    return { html: `<article class="receipt receipt-${kind}">${blocks}</article>`, css: standardCss, paper_width_mm: Number(receipt.paper_width_mm) || undefined, language };
  }

  const innerHtml = String(receipt.template_html || defaultTemplate).replace(/{{items}}/g, itemRows).replace(/{{(\w+)}}/g, (_, key) => escapeHtml(values[key] ?? ""));
  const customCss = String(receipt.template_css || "");
  return { html: `<article class="receipt receipt-${kind}">${innerHtml}</article>`, css: `${standardCss}${customCss}`, paper_width_mm: Number(receipt.paper_width_mm) || undefined, language };
}
