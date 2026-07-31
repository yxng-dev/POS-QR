import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import PDFDocument from "pdfkit";

export const runtime = "nodejs";

type InvoiceItem = {
  item_name: string; quantity: number; unit_price: number; original_unit_price: number | null;
  item_discount_percent: number; item_discount_amount: number; note: string | null; line_total: number;
};
type Invoice = {
  id: string; invoice_number: number; subtotal: number; discount_amount: number; total: number;
  payment_method: string; cash_given: number; change_due: number; paid_at: string;
  table: { number: string; label: string | null } | null;
  creator: { name: string } | null;
  invoice_items: InvoiceItem[];
};

function money(value: number) {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value / 100);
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

  const regularFont = await readFile(path.join(process.cwd(), "node_modules/@fontsource/be-vietnam-pro/files/be-vietnam-pro-vietnamese-400-normal.woff"));
  const boldFont = await readFile(path.join(process.cwd(), "node_modules/@fontsource/be-vietnam-pro/files/be-vietnam-pro-vietnamese-700-normal.woff"));
  const doc = new PDFDocument({ size: [226.77, 650], margins: { top: 24, bottom: 24, left: 18, right: 18 } });
  doc.registerFont("Humami", regularFont);
  doc.registerFont("HumamiBold", boldFont);
  const chunks: Buffer[] = [];
  doc.on("data", chunk => chunks.push(Buffer.from(chunk)));
  const completed = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  doc.font("HumamiBold").fontSize(18).text(String(store.name || "HUMAMI").toUpperCase(), { align: "center" });
  doc.font("Humami").fontSize(8).text(String(store.subtitle || "Sushi Bar"), { align: "center" });
  if (store.address) doc.text(String(store.address), { align: "center" });
  if (store.phone) doc.text(String(store.phone), { align: "center" });
  doc.moveDown().font("HumamiBold").fontSize(11).text(`HÓA ĐƠN · RECHNUNG #${invoice.invoice_number}`, { align: "center" });
  doc.moveDown(.4).font("Humami").fontSize(8);
  doc.text(`Bàn · Tisch: ${invoice.table?.label || invoice.table?.number || "—"}`);
  doc.text(`Thời gian · Zeit: ${new Date(invoice.paid_at).toLocaleString("de-DE")}`);
  doc.text(`Thu ngân · Kasse: ${invoice.creator?.name || "—"}`);
  doc.moveDown().moveTo(18, doc.y).lineTo(209, doc.y).dash(2, { space: 2 }).stroke("#999").undash().moveDown(.5);
  for (const item of invoice.invoice_items) {
    const y = doc.y;
    doc.font("HumamiBold").fontSize(8).text(`${item.quantity} × ${item.item_name}`, 18, y, { width: 135 });
    doc.font("Humami").text(money(item.line_total), 153, y, { width: 56, align: "right" });
    if (item.item_discount_percent > 0) {
      doc.fontSize(7).fillColor("#666").text(
        `${money(item.original_unit_price ?? item.unit_price)} · Rabatt −${item.item_discount_percent}%`,
        30, doc.y, { width: 120 },
      ).fillColor("#000");
    }
    if (item.note) doc.fontSize(7).fillColor("#666").text(item.note, 30, doc.y, { width: 120 }).fillColor("#000");
    doc.moveDown(.4);
  }
  doc.moveTo(18, doc.y).lineTo(209, doc.y).dash(2, { space: 2 }).stroke("#999").undash().moveDown(.5);
  const row = (label: string, value: string, bold = false) => {
    const y = doc.y;
    doc.font(bold ? "HumamiBold" : "Humami").fontSize(bold ? 11 : 8).text(label, 18, y, { width: 120 });
    doc.text(value, 138, y, { width: 71, align: "right" }).moveDown(bold ? .7 : .4);
  };
  row("Tạm tính · Zwischensumme", money(invoice.subtotal));
  if (invoice.discount_amount) row("Giảm giá · Rabatt", `− ${money(invoice.discount_amount)}`);
  row("TỔNG · GESAMT", money(invoice.total), true);
  row("Thanh toán · Zahlung", invoice.payment_method.toUpperCase());
  if (invoice.payment_method === "cash") {
    row("Tiền khách đưa · Gegeben", money(invoice.cash_given));
    row("Tiền thừa · Rückgeld", money(invoice.change_due));
  }
  doc.moveDown().font("Humami").fontSize(8).text(String(receipt.footer_vi || "Cảm ơn quý khách!"), { align: "center" });
  doc.text(String(receipt.footer_de || "Vielen Dank!"), { align: "center" });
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
