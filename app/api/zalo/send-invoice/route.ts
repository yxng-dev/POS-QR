import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isActiveStaffRole } from "@/lib/staff-validation";
import { RESTAURANT_TIME_ZONE } from "@/lib/restaurant-time";

const money = (value: number) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value / 100);

export async function POST(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const botToken = process.env.ZALO_BOT_TOKEN;
  const chatId = process.env.ZALO_BOT_CHAT_ID;
  if (!url || !anonKey || !serviceKey) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  if (!botToken || !chatId) return NextResponse.json({ error: "Zalo Bot is not configured" }, { status: 503 });

  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!bearer) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const authClient = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data: userData } = await authClient.auth.getUser(bearer);
  if (!userData.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: staff } = await admin.from("staff").select("name,role,is_active").eq("id", userData.user.id).maybeSingle();
  if (!staff || !isActiveStaffRole(staff, ["admin", "cashier"])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json() as { invoiceId?: string };
  const { data: invoice, error } = await admin.from("invoices")
    .select("*,table:restaurant_tables(number,label),invoice_items(*)")
    .eq("id", body.invoiceId ?? "").maybeSingle();
  if (error || !invoice) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });

  const separator = "━━━━━━━━━━━━━━";
  const lines = [
    `🧾 HUMAMI BILL #${invoice.invoice_number}`, separator,
    `🪑 Bàn: ${invoice.table?.label || invoice.table?.number || "-"}`,
    `🕒 ${new Date(invoice.paid_at).toLocaleString("de-DE", { timeZone: RESTAURANT_TIME_ZONE })}`,
    `👤 Nhân viên: ${staff.name}`, separator,
    ...invoice.invoice_items.flatMap((item: { item_name: string; quantity: number; unit_price: number; item_discount_percent?: number; line_total: number }) => [
      `${item.quantity} × ${item.item_name}`,
      `   ${money(item.unit_price)}${item.item_discount_percent ? ` (-${item.item_discount_percent}%)` : ""} = ${money(item.line_total)}`,
    ]),
    separator,
    `Tạm tính: ${money(invoice.subtotal)}`,
    `Giảm giá: -${money(invoice.discount_amount)}`,
    `✅ Tổng cộng: ${money(invoice.total)}`,
    "Cảm ơn quý khách!",
  ];

  const response = await fetch(`https://bot-api.zapps.me/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: lines.join("\n") }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.ok === false) {
    return NextResponse.json({ error: payload?.description || "Zalo request failed" }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
