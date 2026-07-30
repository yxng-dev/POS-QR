"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { homeForRole, type StaffRole } from "@/lib/role-routes";

export type StaffProfile = {
  id: string;
  name: string;
  role: StaffRole;
  username?: string;
  is_active?: boolean;
};

let cachedStaffProfile: StaffProfile | null = null;

export function useStaffAuth(allowedRoles?: StaffRole[]) {
  const router = useRouter();
  const allowedKey = allowedRoles?.join(",") ?? "";
  const [staff, setStaff] = useState<StaffProfile | null>(cachedStaffProfile);
  const [loading, setLoading] = useState(!cachedStaffProfile);

  useEffect(() => {
    let active = true;
    let timeoutMinutes = 480;
    const activityKey = "humami:last-activity";
    let lastPersisted = 0;

    function recordActivity() {
      const now = Date.now();
      if (now - lastPersisted < 15_000) return;
      lastPersisted = now;
      window.localStorage.setItem(activityKey, String(now));
    }

    async function expireIdleSession() {
      const lastActivity = Number(window.localStorage.getItem(activityKey) || Date.now());
      if (Date.now() - lastActivity >= timeoutMinutes * 60_000) {
        await supabase.auth.signOut();
        window.localStorage.removeItem(activityKey);
        router.replace("/login?reason=expired");
      }
    }

    async function verify() {
      if (cachedStaffProfile) {
        if (allowedKey && !allowedKey.split(",").includes(cachedStaffProfile.role)) {
          router.replace(homeForRole(cachedStaffProfile.role));
          return;
        }
        if (active) {
          setStaff(cachedStaffProfile);
          setLoading(false);
        }
        return;
      }

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }

      let { data, error } = await supabase
        .from("staff")
        .select("id,name,role,username,is_active")
        .eq("id", user.id)
        .maybeSingle();
      if (error?.code === "42703") {
        const fallback = await supabase.from("staff").select("id,name,role").eq("id", user.id).maybeSingle();
        data = fallback.data as typeof data;
        error = fallback.error;
      }

      if (error || !data || data.is_active === false) {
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
        const { data: security } = await supabase.from("app_settings").select("value").eq("key", "security").maybeSingle();
        const configured = Number((security?.value as { idle_timeout_minutes?: number } | null)?.idle_timeout_minutes);
        if (Number.isFinite(configured) && configured >= 5) timeoutMinutes = configured;
        if (!window.localStorage.getItem(activityKey)) recordActivity();
        cachedStaffProfile = profile;
        setStaff(profile);
        setLoading(false);
      }
    }

    const events = ["pointerdown", "keydown", "touchstart"] as const;
    events.forEach(event => window.addEventListener(event, recordActivity, { passive: true }));
    const interval = window.setInterval(expireIdleSession, 30_000);
    verify();
    return () => {
      active = false;
      events.forEach(event => window.removeEventListener(event, recordActivity));
      window.clearInterval(interval);
    };
  }, [router, allowedKey]);

  async function signOut() {
    cachedStaffProfile = null;
    await supabase.auth.signOut();
    window.localStorage.removeItem("humami:last-activity");
    router.replace("/login");
  }

  return { staff, loading, signOut };
}
