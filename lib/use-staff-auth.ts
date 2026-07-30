"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { homeForRole, type StaffRole } from "@/lib/role-routes";

export type StaffProfile = {
  id: string;
  name: string;
  role: StaffRole;
};

export function useStaffAuth(allowedRoles?: StaffRole[]) {
  const router = useRouter();
  const allowedKey = allowedRoles?.join(",") ?? "";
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

      const profile = data as StaffProfile;
      if (allowedKey && !allowedKey.split(",").includes(profile.role)) {
        router.replace(homeForRole(profile.role));
        return;
      }

      if (active) {
        setStaff(profile);
        setLoading(false);
      }
    }

    verify();
    return () => { active = false; };
  }, [router, allowedKey]);

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  return { staff, loading, signOut };
}
