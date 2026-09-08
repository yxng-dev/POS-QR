import webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";

export type StoredPushSubscription = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type PaymentPushPayload = {
  requestId: string;
  sessionId: string;
  tableId: string;
  tableNumber: string;
  guestCount: number;
};

export function getVapidPublicKey() {
  return process.env.VAPID_PUBLIC_KEY ?? "";
}

export function pushIsConfigured() {
  return Boolean(getVapidPublicKey() && process.env.VAPID_PRIVATE_KEY);
}

function configureWebPush() {
  const publicKey = getVapidPublicKey();
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@humami.de", publicKey, privateKey);
  return true;
}

function statusCode(error: unknown) {
  if (!error || typeof error !== "object" || !("statusCode" in error)) return 0;
  return Number(error.statusCode) || 0;
}

export async function sendPush(admin: SupabaseClient, subscription: StoredPushSubscription, payload: object) {
  if (!configureWebPush()) throw new Error("Web Push is not configured");
  try {
    await webpush.sendNotification({
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.p256dh, auth: subscription.auth },
    }, JSON.stringify(payload), { TTL: 120, urgency: "high" });
    return true;
  } catch (error) {
    if ([404, 410].includes(statusCode(error))) {
      await admin.from("staff_push_subscriptions").delete().eq("id", subscription.id);
      return false;
    }
    throw error;
  }
}

export async function sendPaymentRequestPush(admin: SupabaseClient, payment: PaymentPushPayload) {
  if (!configureWebPush()) return { delivered: 0, configured: false };
  const { data, error } = await admin
    .from("staff_push_subscriptions")
    .select("id,endpoint,p256dh,auth,staff!inner(role,is_active)")
    .eq("staff.is_active", true)
    .eq("staff.role", "admin")
    .order("updated_at", { ascending: false });
  if (error) throw error;

  const subscriptions = (data ?? []) as StoredPushSubscription[];
  const notification = {
    title: `Bàn ${payment.tableNumber} yêu cầu thanh toán`,
    body: payment.guestCount > 0
      ? `${payment.guestCount} khách đang chờ nhân viên hỗ trợ.`
      : "Khách đang chờ nhân viên hỗ trợ.",
    tag: `payment-request-${payment.sessionId}`,
    icon: "/favicon.svg",
    badge: "/favicon.svg",
    url: `/pos?table=${encodeURIComponent(payment.tableId)}&payment=requested`,
    tableId: payment.tableId,
    requestId: payment.requestId,
  };

  const results = await Promise.allSettled(subscriptions.map(subscription => sendPush(admin, subscription, notification)));
  const delivered = results.reduce((sum, result) => sum + (result.status === "fulfilled" && result.value ? 1 : 0), 0);

  await admin.from("guest_payment_requests").update({
    delivery_count: delivered,
    last_delivery_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).eq("id", payment.requestId);

  return { delivered, configured: true };
}
