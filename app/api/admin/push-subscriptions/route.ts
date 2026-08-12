import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/server-admin";
import { getVapidPublicKey, pushIsConfigured, sendPush, type StoredPushSubscription } from "@/lib/server-push";

export const runtime = "nodejs";

const subscriptionSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({ p256dh: z.string().min(16), auth: z.string().min(8) }),
});

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("register"), subscription: subscriptionSchema, deviceLabel: z.string().max(120).optional() }),
  z.object({ action: z.literal("unregister"), endpoint: z.string().url() }),
  z.object({ action: z.literal("test"), endpoint: z.string().url() }),
]);

export function GET() {
  return NextResponse.json({ configured: pushIsConfigured(), publicKey: getVapidPublicKey() });
}

export async function POST(request: NextRequest) {
  const context = await requireAdmin(request.headers.get("authorization"));
  if (!context) return NextResponse.json({ error: "Unauthorized or server not configured" }, { status: 401 });

  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid push subscription request" }, { status: 400 });

  if (parsed.data.action === "register") {
    const { endpoint, keys } = parsed.data.subscription;
    const { error } = await context.admin.from("staff_push_subscriptions").upsert({
      staff_id: context.userId,
      endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      user_agent: request.headers.get("user-agent"),
      device_label: parsed.data.deviceLabel ?? null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "endpoint" });
    return error
      ? NextResponse.json({ error: error.message }, { status: 400 })
      : NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "unregister") {
    const { error } = await context.admin.from("staff_push_subscriptions")
      .delete().eq("staff_id", context.userId).eq("endpoint", parsed.data.endpoint);
    return error
      ? NextResponse.json({ error: error.message }, { status: 400 })
      : NextResponse.json({ ok: true });
  }

  const { data, error } = await context.admin.from("staff_push_subscriptions")
    .select("id,endpoint,p256dh,auth")
    .eq("staff_id", context.userId)
    .eq("endpoint", parsed.data.endpoint)
    .maybeSingle();
  if (error || !data) return NextResponse.json({ error: error?.message ?? "Subscription not found" }, { status: 404 });

  try {
    const delivered = await sendPush(context.admin, data as StoredPushSubscription, {
      title: "Thông báo HUMAMI hoạt động",
      body: "Điện thoại này sẽ nhận yêu cầu thanh toán của khách.",
      tag: "humami-push-test",
      icon: "/favicon.svg",
      badge: "/favicon.svg",
      url: "/admin/settings?tab=notifications",
    });
    return NextResponse.json({ ok: delivered });
  } catch (pushError) {
    const message = pushError instanceof Error ? pushError.message : "Test notification failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
