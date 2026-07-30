"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

export type StaffProfile = {
  id: string;
  name: string;
  role: "admin" | "kitchen" | "waiter" | "cashier";
};

export function useStaffAuth() {
  const router = useRouter();
  const [staff, setStaff] = useState<StaffProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function verify() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }

      const { data } = await supabase
        .from("staff")
        .select("id,name,role")
        .eq("id", user.id)
        .maybeSingle();

      if (!data) {
        await supabase.auth.signOut();
        router.replace("/login?reason=permission");
        return;
      }

      if (active) {
        setStaff(data as StaffProfile);
        setLoading(false);
      }
    }

    verify();
    return () => { active = false; };
  }, [router]);

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  return { staff, loading, signOut };
}
