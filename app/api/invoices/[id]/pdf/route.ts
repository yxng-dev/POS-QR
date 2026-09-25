import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import PDFDocument from "pdfkit";
import { RESTAURANT_TIME_ZONE } from "@/lib/restaurant-time";

export const runtime = "nodejs";

type Language = "vi" | "de";
type InvoiceItem = {
  item_name: string; item_name_de: string | null; quantity: number; unit_price: number; original_unit_price: number | null;
  item_discount_percent: number; item_discount_amount: number; note: string | null; line_total: number;
};
type Invoice = {
  id: string; invoice_number: number; subtotal: number; discount_amount: number; total: number;
  payment_method: string; cash_given: number; change_due: number; paid_at: string;
  table: { number: string; label: string | null } | null;
  creator: { name: string } | null;
  invoice_items: InvoiceItem[];
};

const COPY = {
  vi: {
    title: "HÓA ĐƠN THANH TOÁN", invoice: "Số hóa đơn", table: "Bàn", time: "Thời gian", cashier: "Thu ngân",
    item: "Món", amount: "Thành tiền", subtotal: "Tạm tính", discount: "Giảm giá", total: "TỔNG CỘNG",
    payment: "Thanh toán", cash: "Tiền mặt", card: "Thẻ", given: "Tiền khách đưa", change: "Tiền thừa", continued: "tiếp theo",
  },
  de: {
    title: "RECHNUNG", invoice: "Rechnungsnr.", table: "Tisch", time: "Zeit", cashier: "Kasse",
    item: "Artikel", amount: "Betrag", subtotal: "Zwischensumme", discount: "Rabatt", total: "GESAMT",
    payment: "Zahlung", cash: "Bar", card: "Karte", given: "Gegeben", change: "Rückgeld", continued: "Fortsetzung",
  },
};

function money(value: number) {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(Number(value || 0) / 100);
}

function paymentLabel(method: string, language: Language) {
  const normalized = String(method || "").toLowerCase();
  if (normalized === "cash") return COPY[language].cash;
  if (["card", "credit_card", "debit_card"].includes(normalized)) return COPY[language].card;
  return String(method || "").toUpperCase();
}

function logoBuffer(value: unknown) {
  const match = String(value || "").match(/^data:image\/(png|jpeg);base64,([a-z0-9+/=]+)$/i);
  return match ? Buffer.from(match[2], "base64") : null;
}

function localizedDate(value: string, language: Language, timeZone?: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try {
    return new Intl.DateTimeFormat(language === "de" ? "de-DE" : "vi-VN", {
      dateStyle: "short", timeStyle: "short", timeZone: timeZone || RESTAURANT_TIME_ZONE,
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat(language === "de" ? "de-DE" : "vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: RESTAURANT_TIME_ZONE }).format(date);
  }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!url || !key || !token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const client = createClient(url, key, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: user } = await client.auth.getUser(token);
  if (!user.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const [{ data, error }, { data: settings }] = await Promise.all([
    client.from("invoices")
      .select("*,table:restaurant_tables(number,label),creator:staff!invoices_created_by_fkey(name),invoice_items(*)")
      .eq("id", id).maybeSingle(),
    client.from("app_settings").select("key,value").in("key", ["store_profile", "receipt"]),
  ]);
  if (error || !data) return NextResponse.json({ error: error?.message || "Invoice not found" }, { status: 404 });
  const invoice = data as unknown as Invoice;
  const settingMap = Object.fromEntries((settings ?? []).map(row => [row.key, row.value as Record<string, unknown>]));
  const store = settingMap.store_profile ?? {};
  const receipt = settingMap.receipt ?? {};
  const language: Language = receipt.default_language === "de" ? "de" : "vi";
  const copy = COPY[language];
  const paperWidthMm = Number(receipt.paper_width_mm) === 58 ? 58 : 80;
  const pageWidth = paperWidthMm * 72 / 25.4;
  const pageHeight = 650;
  const margin = paperWidthMm === 58 ? 14 : 18;
  const right = pageWidth - margin;
  const contentWidth = pageWidth - margin * 2;

  const regularFont = await readFile(path.join(process.cwd(), "node_modules/@fontsource/manrope/files/manrope-vietnamese-400-normal.woff"));
  const boldFont = await readFile(path.join(process.cwd(), "node_modules/@fontsource/manrope/files/manrope-vietnamese-700-normal.woff"));
  const doc = new PDFDocument({ size: [pageWidth, pageHeight], margins: { top: 24, bottom: 24, left: margin, right: margin }, bufferPages: true, info: { Title: `${copy.title} #${invoice.invoice_number}`, Author: String(store.name || "Humami") } });
  doc.registerFont("Humami", regularFont);
  doc.registerFont("HumamiBold", boldFont);
  const chunks: Buffer[] = [];
  doc.on("data", chunk => chunks.push(Buffer.from(chunk)));
  const completed = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const rule = (width = 1, dashed = false) => {
    doc.save().lineWidth(width).strokeColor("#111111");
    if (dashed) doc.dash(2, { space: 2 });
    doc.moveTo(margin, doc.y).lineTo(right, doc.y).stroke().restore();
  };
  const itemHeader = () => {
    doc.moveDown(.45).font("HumamiBold").fontSize(6.7).fillColor("#222222");
    const y = doc.y;
    doc.text(copy.item.toUpperCase(), margin, y, { width: contentWidth - 58, characterSpacing: .45 });
    doc.text(copy.amount.toUpperCase(), right - 58, y, { width: 58, align: "right", characterSpacing: .45 });
    doc.y = y + 11;
    rule(1);
    doc.moveDown(.15).fillColor("#000000");
  };
  const continuationHeader = () => {
    doc.font("HumamiBold").fontSize(9).text(`${copy.title} #${invoice.invoice_number}`, { align: "center" });
    doc.font("Humami").fontSize(6.5).text(copy.continued, { align: "center" });
    doc.moveDown(.4);
    rule(1.5);
    itemHeader();
  };
  const ensureSpace = (needed: number, showItemHeader = false) => {
    if (doc.y + needed <= doc.page.height - 28) return;
    doc.addPage();
    if (showItemHeader) continuationHeader();
  };

  const logo = logoBuffer(receipt.logo_data_url);
  if (logo) {
    try {
      doc.image(logo, margin, doc.y, { fit: [contentWidth, 45], align: "center", valign: "center" });
      doc.y += 52;
    } catch {
      // Unsupported or invalid logo data should not prevent invoice download.
    }
  }
  const storeName = String(store.name || "HUMAMI").toUpperCase();
  doc.font("HumamiBold").fontSize(18);
  const naturalBrandWidth = doc.widthOfString(storeName, { characterSpacing: .8 });
  const brandFontSize = Math.max(10, Math.min(18, 18 * contentWidth / Math.max(contentWidth, naturalBrandWidth)));
  const brandSpacing = brandFontSize < 15 ? .25 : .8;
  doc.fontSize(brandFontSize).fillColor("#000000").text(storeName, { align: "center", characterSpacing: brandSpacing, lineBreak: false });
  if (store.subtitle) doc.moveDown(.15).font("HumamiBold").fontSize(7).text(String(store.subtitle).toUpperCase(), { align: "center", characterSpacing: .8 });
  const contact = [store.address, store.phone].filter(Boolean).map(String).join("\n");
  if (contact) doc.moveDown(.35).font("Humami").fontSize(7).lineGap(1).text(contact, { align: "center" });

  doc.moveDown(.75);
  rule(1.5);
  doc.moveDown(.55).font("HumamiBold").fontSize(10.5).text(copy.title, { align: "center", characterSpacing: .7 });
  doc.moveDown(.6);
  const metaY = doc.y;
  const metaWidth = (contentWidth - 10) / 2;
  const metaCell = (x: number, label: string, value: string, width: number, align: "left" | "right" = "left") => {
    doc.font("HumamiBold").fontSize(6.2).fillColor("#555555").text(label.toUpperCase(), x, metaY, { width, align, characterSpacing: .3 });
    doc.font("HumamiBold").fontSize(8.5).fillColor("#000000").text(value, x, metaY + 9, { width, align });
  };
  metaCell(margin, copy.invoice, `#${invoice.invoice_number}`, metaWidth);
  metaCell(margin + metaWidth + 10, copy.table, invoice.table?.label || invoice.table?.number || "—", metaWidth, "right");
  doc.y = metaY + 25;
  doc.font("Humami").fontSize(7).fillColor("#333333");
  doc.text(`${copy.time}: ${localizedDate(invoice.paid_at, language, typeof store.timezone === "string" ? store.timezone : undefined)}`);
  doc.text(`${copy.cashier}: ${invoice.creator?.name || "—"}`);
  doc.moveDown(.65);
  rule(1);
  itemHeader();

  for (const item of invoice.invoice_items) {
    const itemName = language === "de" ? item.item_name_de || item.item_name : item.item_name;
    const detailLines = [
      item.item_discount_percent > 0 ? `${money(item.original_unit_price ?? item.unit_price)} · -${item.item_discount_percent}%` : "",
      item.note || "",
    ].filter(Boolean);
    doc.font("HumamiBold").fontSize(8.2);
    const nameWidth = contentWidth - 66;
    const nameHeight = doc.heightOfString(`${item.quantity}×  ${itemName}`, { width: nameWidth, lineGap: 1 });
    const detailHeight = detailLines.length * 9;
    const rowHeight = Math.max(14, nameHeight + detailHeight + 8);
    ensureSpace(rowHeight + 8, true);
    const y = doc.y + 5;
    doc.font("HumamiBold").fontSize(8.2).fillColor("#000000").text(`${item.quantity}×  ${itemName}`, margin, y, { width: nameWidth, lineGap: 1 });
    doc.font("HumamiBold").fontSize(8.2).text(money(item.line_total), right - 58, y, { width: 58, align: "right" });
    let detailY = y + nameHeight + 1;
    for (const detail of detailLines) {
      doc.font("Humami").fontSize(6.6).fillColor("#555555").text(detail, margin + 18, detailY, { width: nameWidth - 18 });
      detailY += 9;
    }
    doc.y = y + rowHeight - 2;
    doc.save().strokeColor("#777777").dash(1, { space: 2 }).moveTo(margin, doc.y).lineTo(right, doc.y).stroke().restore();
  }

  ensureSpace(invoice.payment_method === "cash" ? 150 : 118);
  doc.moveDown(.55);
  const summaryRow = (label: string, value: string, bold = false) => {
    const y = doc.y;
    doc.font(bold ? "HumamiBold" : "Humami").fontSize(bold ? 11 : 8).fillColor("#000000").text(label, margin, y, { width: contentWidth - 74 });
    doc.font(bold ? "HumamiBold" : "Humami").text(value, right - 74, y, { width: 74, align: "right" });
    doc.y = y + (bold ? 21 : 15);
  };
  summaryRow(copy.subtotal, money(invoice.subtotal));
  if (invoice.discount_amount) summaryRow(copy.discount, `- ${money(invoice.discount_amount)}`);
  rule(1.5);
  doc.moveDown(.45);
  summaryRow(copy.total, money(invoice.total), true);
  rule(1.5);
  doc.moveDown(.45);
  summaryRow(copy.payment, paymentLabel(invoice.payment_method, language));
  if (invoice.payment_method === "cash") {
    summaryRow(copy.given, money(invoice.cash_given));
    summaryRow(copy.change, money(invoice.change_due));
  }

  ensureSpace(58);
  doc.moveDown(.35);
  doc.save().strokeColor("#777777").dash(2, { space: 2 }).moveTo(margin, doc.y).lineTo(right, doc.y).stroke().restore();
  doc.moveDown(.7).font("HumamiBold").fontSize(8).lineGap(2).fillColor("#000000").text(String(language === "de" ? receipt.footer_de || "Vielen Dank!" : receipt.footer_vi || "Cảm ơn quý khách!"), { align: "center" });
  doc.end();

  const pdf = await completed;
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="humami-invoice-${invoice.invoice_number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
