import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createServiceClient } from "@/lib/server-admin";
import { sendPaymentRequestPush } from "@/lib/server-push";

export const runtime = "nodejs";

const requestSchema = z.object({
  deviceToken: z.string().regex(/^[0-9a-f]{64}$/),
  expectedSessionId: z.string().uuid(),
  expectedSessionNonce: z.string().uuid(),
});

type PaymentRequestResult = {
  request_id: string;
  session_id: string;
  table_id: string;
  table_number: string;
  guest_count: number;
  requested_at: string;
  should_notify: boolean;
  already_requested: boolean;
};

function statusForRpcError(message: string) {
  if (message.includes("TABLET_NOT_AUTHORIZED")) return 403;
  if (message.includes("STALE_TABLE_SESSION")) return 409;
  if (message.includes("TABLE_NOT_OPEN") || message.includes("cannot request payment")) return 409;
  if (message.includes("invalid") || message.includes("required")) return 400;
  return 500;
}

export async function POST(request: NextRequest) {
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid payment request" }, { status: 400 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });

  const guest = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await guest.rpc("tablet_operation", {
    p_device_token: parsed.data.deviceToken,
    p_action: "payment",
    p_expected_session_id: parsed.data.expectedSessionId,
    p_expected_session_nonce: parsed.data.expectedSessionNonce,
  });
  if (error || !data) {
    const message = error?.message ?? "Payment request failed";
    return NextResponse.json({ error: message }, { status: statusForRpcError(message) });
  }

  const result = data as PaymentRequestResult;
  let push = { configured: false, delivered: 0 };
  if (result.should_notify) {
    const admin = createServiceClient();
    if (admin) {
      try {
        push = await sendPaymentRequestPush(admin, {
          requestId: result.request_id,
          sessionId: result.session_id,
          tableId: result.table_id,
          tableNumber: result.table_number,
          guestCount: result.guest_count,
        });
      } catch (pushError) {
        console.error("Payment request push failed", pushError);
      }
    }
  }

  return NextResponse.json({
    ok: true,
    alreadyRequested: result.already_requested,
    requestedAt: result.requested_at,
    push,
  });
}
