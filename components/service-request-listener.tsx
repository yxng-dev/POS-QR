"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BellRing, Check } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import styles from "./service-request-listener.module.css";

type ServiceRequest = { id: string; table_id: string; table_number: string; message: string; requested_at: string };

export function ServiceRequestListener() {
  const { locale } = useI18n();
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      const { data, error } = await supabase.from("guest_service_requests")
        .select("id,table_id,table_number,message,requested_at").is("resolved_at", null).order("requested_at").limit(20);
      loading = false;
      if (active && !error) setRequests(data ?? []);
    };
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 5000);
    const channel = supabase.channel("staff-guest-service-requests")
      .on("postgres_changes", { event: "*", schema: "public", table: "guest_service_requests" }, () => void load())
      .subscribe(status => { if (status === "SUBSCRIBED") void load(); });
    window.addEventListener("focus", load);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", load); void supabase.removeChannel(channel); };
  }, [refresh]);
  const request = requests[0];
  if (!request) return null;
  const acknowledge = async () => {
    if (saving) return;
    setSaving(true);
    const { error } = await supabase.rpc("resolve_guest_service_request", { p_request_id: request.id, p_requested_at: request.requested_at });
    setSaving(false);
    setError(Boolean(error));
    if (!error) setRefresh(value => value + 1);
  };
  return <aside className={styles.alert} role="status" aria-live="polite">
    <header><BellRing size={19} /><b>{locale === "vi" ? `Bàn ${request.table_number} gọi nhân viên` : `Tisch ${request.table_number} ruft das Personal`}</b><small>{requests.length}</small></header>
    <p>{request.message || (locale === "vi" ? "Khách cần hỗ trợ tại bàn." : "Der Gast benötigt Hilfe am Tisch.")}</p>
    {error && <p role="alert">{locale === "vi" ? "Chưa xác nhận được. Vui lòng thử lại." : "Bestätigung fehlgeschlagen. Bitte erneut versuchen."}</p>}
    <footer><Link href={`/pos?table=${encodeURIComponent(request.table_id)}`}>{locale === "vi" ? "Xem bàn" : "Tisch öffnen"}</Link>
      <button disabled={saving} onClick={() => void acknowledge()}><Check size={15} />{locale === "vi" ? "Đã hỗ trợ" : "Erledigt"}</button></footer>
  </aside>;
}
