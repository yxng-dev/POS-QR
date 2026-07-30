import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { StaffRole } from "@/lib/role-routes";

async function clients(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anonKey || !serviceKey) return null;
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const auth = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data } = await auth.auth.getUser(token);
  if (!data.user) return null;
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: staff } = await admin.from("staff").select("role").eq("id", data.user.id).maybeSingle();
  if (staff?.role !== "admin") return null;
  return { admin, currentUserId: data.user.id };
}

async function audit(
  context: NonNullable<Awaited<ReturnType<typeof clients>>>,
  action: string,
  entityId: string,
  values?: Record<string, unknown>,
) {
  await context.admin.from("audit_logs").insert({
    actor_id: context.currentUserId,
    action,
    entity_type: "staff",
    entity_id: entityId,
    new_data: values ?? null,
  });
}

export async function POST(request: NextRequest) {
  const context = await clients(request);
  if (!context) return NextResponse.json({ error: "Unauthorized or server not configured" }, { status: 401 });
  const body = await request.json() as { username?: string; password?: string; name?: string; role?: StaffRole };
  const username = String(body.username || "").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
  if (username.length < 3 || String(body.password || "").length < 8 || !body.name || !body.role) {
    return NextResponse.json({ error: "Invalid staff data" }, { status: 400 });
  }
  const email = `${username}@staff.humami.de`;
  const created = await context.admin.auth.admin.createUser({
    email, password: body.password, email_confirm: true,
    user_metadata: { username, name: body.name },
  });
  if (created.error) return NextResponse.json({ error: created.error.message }, { status: 400 });
  const { error } = await context.admin.from("staff").insert({ id: created.data.user.id, username, name: body.name, role: body.role });
  if (error) {
    await context.admin.auth.admin.deleteUser(created.data.user.id);
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  await audit(context, "create_account", created.data.user.id, { username, name: body.name, role: body.role });
  return NextResponse.json({ id: created.data.user.id, username, name: body.name, role: body.role });
}

export async function PATCH(request: NextRequest) {
  const context = await clients(request);
  if (!context) return NextResponse.json({ error: "Unauthorized or server not configured" }, { status: 401 });
  const body = await request.json() as { id?: string; password?: string; is_active?: boolean; name?: string; role?: StaffRole };
  if (!body.id) return NextResponse.json({ error: "Missing account id" }, { status: 400 });
  if (body.id === context.currentUserId && body.is_active === false) {
    return NextResponse.json({ error: "Cannot lock the current account" }, { status: 400 });
  }
  if (body.password !== undefined) {
    if (body.password.length < 8) return NextResponse.json({ error: "Password must contain at least 8 characters" }, { status: 400 });
    const changed = await context.admin.auth.admin.updateUserById(body.id, { password: body.password });
    if (changed.error) return NextResponse.json({ error: changed.error.message }, { status: 400 });
  }
  const staffValues = Object.fromEntries(
    Object.entries({ is_active: body.is_active, name: body.name, role: body.role }).filter(([, value]) => value !== undefined),
  );
  if (Object.keys(staffValues).length) {
    const { error } = await context.admin.from("staff").update({ ...staffValues, updated_at: new Date().toISOString() }).eq("id", body.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }
  await audit(context, body.password !== undefined ? "reset_password" : "update_account", body.id, {
    ...staffValues,
    password_changed: body.password !== undefined,
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const context = await clients(request);
  if (!context) return NextResponse.json({ error: "Unauthorized or server not configured" }, { status: 401 });
  const body = await request.json() as { id?: string };
  if (!body.id || body.id === context.currentUserId) return NextResponse.json({ error: "Cannot delete this account" }, { status: 400 });
  await audit(context, "delete_account", body.id);
  const result = await context.admin.auth.admin.deleteUser(body.id);
  return result.error ? NextResponse.json({ error: result.error.message }, { status: 400 }) : NextResponse.json({ ok: true });
}
