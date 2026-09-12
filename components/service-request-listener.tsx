"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { BellRing, Check } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import { useLiveQuery } from "@/lib/use-live-query";
import styles from "./service-request-listener.module.css";

type ServiceRequest = { id: string; table_id: string; table_number: string; message: string; requested_at: string };
const serviceSources = [{ table: "guest_service_requests" }];

export function ServiceRequestListener() {
  const { locale } = useI18n();
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("guest_service_requests")
      .select("id,table_id,table_number,message,requested_at").is("resolved_at", null).order("requested_at").limit(20);
    if (!error) setRequests(data ?? []);
  }, []);
  const refresh = useLiveQuery("staff-guest-service-requests", serviceSources, load);
  const request = requests[0];
  if (!request) return null;
  const acknowledge = async () => {
    if (saving) return;
    setSaving(true);
    const { error } = await supabase.rpc("resolve_guest_service_request", { p_request_id: request.id, p_requested_at: request.requested_at });
    setSaving(false);
    setError(Boolean(error));
    if (!error) await refresh();
  };
  return <aside className={styles.alert} role="status" aria-live="polite">
    <header><BellRing size={19} /><b>{locale === "vi" ? `Bàn ${request.table_number} gọi nhân viên` : `Tisch ${request.table_number} ruft das Personal`}</b><small>{requests.length}</small></header>
    <p>{request.message || (locale === "vi" ? "Khách cần hỗ trợ tại bàn." : "Der Gast benötigt Hilfe am Tisch.")}</p>
    {error && <p role="alert">{locale === "vi" ? "Chưa xác nhận được. Vui lòng thử lại." : "Bestätigung fehlgeschlagen. Bitte erneut versuchen."}</p>}
    <footer><Link href={`/pos?table=${encodeURIComponent(request.table_id)}`}>{locale === "vi" ? "Xem bàn" : "Tisch öffnen"}</Link>
      <button disabled={saving} onClick={() => void acknowledge()}><Check size={15} />{locale === "vi" ? "Đã hỗ trợ" : "Erledigt"}</button></footer>
  </aside>;
}
