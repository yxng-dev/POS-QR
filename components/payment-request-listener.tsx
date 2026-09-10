"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, BellRing } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import styles from "./push-notification-settings.module.css";

type PaymentRequestRow = {
  id: string;
  table_id: string;
  table_number: string;
  guest_count: number;
  requested_at: string;
  resolved_at: string | null;
};

function playAlertTone() {
  try {
    const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(880, context.currentTime);
    oscillator.frequency.setValueAtTime(660, context.currentTime + .16);
    gain.gain.setValueAtTime(.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(.18, context.currentTime + .02);
    gain.gain.exponentialRampToValueAtTime(.0001, context.currentTime + .42);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + .44);
    oscillator.addEventListener("ended", () => void context.close());
  } catch {
    // Browsers may block audio before the first user interaction; the visual alert still appears.
  }
}

export function PaymentRequestListener() {
  const { locale } = useI18n();
  const tr = (vi: string, de: string) => locale === "de" ? de : vi;
  const [request, setRequest] = useState<PaymentRequestRow | null>(null);
  const seen = useRef(new Set<string>());

  useEffect(() => {
    const channel = supabase.channel("staff-guest-payment-requests")
      .on("postgres_changes", { event: "*", schema: "public", table: "guest_payment_requests" }, payload => {
        const row = payload.new as PaymentRequestRow;
        if (!row?.id || row.resolved_at) return;
        const key = `${row.id}:${row.requested_at}`;
        if (seen.current.has(key)) return;
        seen.current.add(key);
        setRequest(row);
        playAlertTone();
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, []);

  useEffect(() => {
    if (!request) return;
    const timer = window.setTimeout(() => setRequest(null), 15_000);
    return () => window.clearTimeout(timer);
  }, [request]);

  if (!request) return null;
  const openTable = () => {
    window.localStorage.setItem("humami-pos-table", request.table_id);
    window.location.assign(`/pos?table=${encodeURIComponent(request.table_id)}&payment=requested`);
  };

  return <aside className={styles.adminToast} role="alert">
    <span><BellRing size={20} /></span>
    <div><b>{tr(`Bàn ${request.table_number} yêu cầu thanh toán`, `Tisch ${request.table_number} möchte bezahlen`)}</b><small>{request.guest_count > 0 ? tr(`${request.guest_count} khách đang chờ nhân viên`, `${request.guest_count} Gäste warten auf das Personal`) : tr("Khách đang chờ nhân viên", "Gäste warten auf das Personal")}</small></div>
    <button onClick={openTable} aria-label={tr(`Mở bàn ${request.table_number}`, `Tisch ${request.table_number} öffnen`)}><ArrowRight size={17} /></button>
  </aside>;
}
