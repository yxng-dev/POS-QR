import { createClient } from "@supabase/supabase-js";

// Never attach a staff login to customer requests, even on a reused browser.
export const tabletClient = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://placeholder.supabase.co",
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "placeholder-key",
  { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "humami-tablet-anonymous" } },
);
export const tabletStorageKey = "humami-tablet-device";
export const tabletPendingOrderStorageKey = "humami-tablet-pending-order";
export const tabletTokenForTableStorageKey = (tableId: string) => `${tabletStorageKey}:${tableId}`;
