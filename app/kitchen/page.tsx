"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BellRing, Check, ChefHat, Clock3, Flame, RotateCcw, Utensils } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";

type KitchenStatus = "pending" | "cooking" | "ready";
type KitchenLine = {
  id: string;
  quantity: number;
  note: string | null;
  status: KitchenStatus;
  submitted_at: string | null;
  custom_name: string | null;
  custom_name_de: string | null;
  custom_kitchen_category: string | null;
  menu_item: { name: string; name_de: string | null; kitchen_category: string | null } | null;
  order: {
    id: string;
    order_number: number;
    priority: number;
    submitted_at: string | null;
    table: { number: string; label: string | null } | null;
  } | null;
};

type Station = "ALL" | "KITCHEN" | "BAR";

function elapsedMinutes(value: string | null) {
  if (!value) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000));
}

export default function KitchenPage() {
  const { locale } = useI18n();
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const [lines, setLines] = useState<KitchenLine[]>([]);
  const [station, setStation] = useState<Station>("ALL");
  const [message, setMessage] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [, setTicker] = useState(0);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("order_items")
      .select("id,quantity,note,status,submitted_at,custom_name,custom_name_de,custom_kitchen_category,menu_item:menu_items(name,name_de,kitchen_category),order:orders!inner(id,order_number,priority,submitted_at,table:restaurant_tables(number,label))")
      .in("status", ["pending", "cooking", "ready"])
      .order("submitted_at", { ascending: true });
    if (error) setMessage(error.message);
    else {
      setLines((data ?? []) as unknown as KitchenLine[]);
      setMessage("");
    }
  }, []);

  useEffect(() => { queueMicrotask(load); }, [load]);
  useEffect(() => {
    const channel = supabase.channel("kitchen-display")
      .on("postgres_changes", { event: "*", schema: "public", table: "order_items" }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, load)
      .subscribe(status => { if (status === "SUBSCRIBED") void load(); });
    const timer = window.setInterval(() => setTicker(value => value + 1), 30_000);
    const fallbackTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 10000);
    const syncWhenVisible = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", syncWhenVisible);
    document.addEventListener("visibilitychange", syncWhenVisible);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(fallbackTimer);
      window.removeEventListener("focus", syncWhenVisible);
      document.removeEventListener("visibilitychange", syncWhenVisible);
      supabase.removeChannel(channel);
    };
  }, [load]);

  const visible = useMemo(() => lines.filter(line => {
    const lineStation = line.custom_kitchen_category ?? line.menu_item?.kitchen_category ?? "KITCHEN";
    return station === "ALL" || lineStation === station;
  }), [lines, station]);

  const tickets = useMemo(() => {
    const result = new Map<string, { order: NonNullable<KitchenLine["order"]>; lines: KitchenLine[] }>();
    visible.forEach(line => {
      if (!line.order) return;
      const current = result.get(line.order.id) ?? { order: line.order, lines: [] };
      current.lines.push(line);
      result.set(line.order.id, current);
    });
    return [...result.values()].sort((a, b) =>
      (b.order.priority - a.order.priority) ||
      new Date(a.order.submitted_at ?? 0).getTime() - new Date(b.order.submitted_at ?? 0).getTime()
    );
  }, [visible]);

  async function advance(line: KitchenLine, next: "cooking" | "ready" | "served") {
    setSavingId(line.id);
    const { error } = await supabase.rpc("advance_kitchen_item", {
      p_order_item_id: line.id,
      p_next_status: next,
    });
    if (error) setMessage(error.message); else await load();
    setSavingId(null);
  }

  async function bumpPriority(orderId: string, priority: number) {
    const { error } = await supabase.rpc("set_order_priority", {
      p_order_id: orderId,
      p_priority: priority > 0 ? 0 : 1,
    });
    if (error) setMessage(error.message); else await load();
  }

  const pending = lines.filter(line => line.status === "pending").length;
  const cooking = lines.filter(line => line.status === "cooking").length;
  const ready = lines.filter(line => line.status === "ready").length;

  return <main className="kds-page">
    <header className="kds-head">
      <div><p className="section-kicker">KITCHEN DISPLAY</p><h1>{tr("Bếp & Sushi Bar", "Küche & Sushi Bar")}</h1></div>
      <div className="kds-summary">
        <span><b>{pending}</b>{tr("Chờ", "Warten")}</span>
        <span><b>{cooking}</b>{tr("Đang làm", "In Arbeit")}</span>
        <span><b>{ready}</b>{tr("Sẵn sàng", "Fertig")}</span>
      </div>
    </header>
    <div className="kds-toolbar">
      {(["ALL", "KITCHEN", "BAR"] as Station[]).map(value => <button className={station === value ? "active" : ""} onClick={() => setStation(value)} key={value}>{value === "ALL" ? tr("Tất cả", "Alle") : value}</button>)}
      <button className="kds-refresh" onClick={load}><RotateCcw size={14} />{tr("Làm mới", "Aktualisieren")}</button>
    </div>
    {message && <p className="order-note">{message}</p>}
    <section className="kds-grid">
      {tickets.map(ticket => {
        const minutes = elapsedMinutes(ticket.order.submitted_at);
        return <article className={`kds-ticket ${minutes >= 20 ? "late" : minutes >= 10 ? "warning" : ""}`} key={ticket.order.id}>
          <header>
            <div><small>ORDER #{ticket.order.order_number}</small><h2>{tr("Bàn", "Tisch")} {ticket.order.table?.label || ticket.order.table?.number || "—"}</h2></div>
            <button className={ticket.order.priority ? "priority active" : "priority"} onClick={() => bumpPriority(ticket.order.id, ticket.order.priority)} title={tr("Ưu tiên", "Priorität")}><BellRing size={16} /></button>
          </header>
          <div className="kds-age"><Clock3 size={13} /><b>{minutes} min</b><span>{ticket.lines.length} {tr("món", "Artikel")}</span></div>
          <div className="kds-lines">{ticket.lines.map(line => {
            const name = line.custom_name ?? (locale === "de" && line.menu_item?.name_de ? line.menu_item.name_de : line.menu_item?.name) ?? "—";
            return <div className={`kds-line ${line.status}`} key={line.id}>
              <span className="kds-qty">{line.quantity}</span>
              <div><b>{name}</b>{line.note && <small>{line.note}</small>}</div>
              {line.status === "pending" && <button disabled={savingId === line.id} onClick={() => advance(line, "cooking")}><Flame size={14} />{tr("Làm", "Start")}</button>}
              {line.status === "cooking" && <button disabled={savingId === line.id} onClick={() => advance(line, "ready")}><Check size={14} />{tr("Xong", "Fertig")}</button>}
              {line.status === "ready" && <button disabled={savingId === line.id} onClick={() => advance(line, "served")}><Utensils size={14} />{tr("Đã giao", "Serviert")}</button>}
            </div>;
          })}</div>
        </article>;
      })}
      {!tickets.length && <div className="kds-empty"><ChefHat size={46} /><h2>{tr("Bếp đang trống", "Keine offenen Bestellungen")}</h2><p>{tr("Món mới sẽ xuất hiện tự động.", "Neue Artikel erscheinen automatisch.")}</p></div>}
    </section>
  </main>;
}
