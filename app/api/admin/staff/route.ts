import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/server-admin";
import { staffCreateSchema, staffUpdateSchema, staffDeleteSchema } from "@/lib/staff-validation";

async function clients(request: NextRequest) {
  const context = await requireAdmin(request.headers.get("authorization"));
  return context ? { admin: context.admin, currentUserId: context.userId } : null;
}

export async function POST(request: NextRequest) {
  const context = await clients(request);
  if (!context) return NextResponse.json({ error: "Unauthorized or server not configured" }, { status: 401 });
  const parsed = staffCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid staff data" }, { status: 400 });
  const body = parsed.data;
  const { username } = body;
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
  return NextResponse.json({ id: created.data.user.id, username, name: body.name, role: body.role });
}

export async function PATCH(request: NextRequest) {
  const context = await clients(request);
  if (!context) return NextResponse.json({ error: "Unauthorized or server not configured" }, { status: 401 });
  const parsed = staffUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid staff data" }, { status: 400 });
  const body = parsed.data;
  if (body.id === context.currentUserId && (body.is_active === false || (body.role && body.role !== "admin"))) {
    return NextResponse.json({ error: "Cannot lock or demote the current account" }, { status: 400 });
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
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const context = await clients(request);
  if (!context) return NextResponse.json({ error: "Unauthorized or server not configured" }, { status: 401 });
  const parsed = staffDeleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid account id" }, { status: 400 });
  const body = parsed.data;
  if (body.id === context.currentUserId) return NextResponse.json({ error: "Cannot delete this account" }, { status: 400 });
  const result = await context.admin.auth.admin.deleteUser(body.id);
  return result.error ? NextResponse.json({ error: result.error.message }, { status: 400 }) : NextResponse.json({ ok: true });
}
