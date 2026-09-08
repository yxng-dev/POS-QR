import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isActiveStaffRole } from "./staff-validation";

type AdminContext = {
  admin: SupabaseClient;
  userId: string;
};

export function createServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function requireAdmin(authorization: string | null): Promise<AdminContext | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const admin = createServiceClient();
  const token = authorization?.replace(/^Bearer\s+/i, "");
  if (!url || !anonKey || !admin || !token) return null;

  const auth = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data } = await auth.auth.getUser(token);
  if (!data.user) return null;

  const { data: staff } = await admin.from("staff").select("role,is_active").eq("id", data.user.id).maybeSingle();
  if (!isActiveStaffRole(staff, ["admin"])) return null;
  return { admin, userId: data.user.id };
}
