"use client";

import { useCallback, useEffect, useRef } from "react";
import { supabase } from "@/lib/supabase";
import { createLiveRefresh } from "@/lib/live-refresh";

type Source = { table: string; filter?: string };

// Keep sources at module scope so rendering does not recreate subscriptions.
export function useLiveQuery(
  name: string, sources: readonly Source[], load: () => Promise<void>,
  connectedIntervalMs = 60_000, fallbackIntervalMs = 10_000,
) {
  const controller = useRef<ReturnType<typeof createLiveRefresh> | null>(null);
  useEffect(() => {
    const query = createLiveRefresh(load, {
      isVisible: () => document.visibilityState === "visible",
      connectedIntervalMs, fallbackIntervalMs,
    });
    controller.current = query;
    const channel = supabase.channel(name);
    for (const source of sources) channel.on("postgres_changes", {
      event: "*", schema: "public", ...source,
    }, query.schedule);
    channel.subscribe(status => query.setConnected(status === "SUBSCRIBED"));
    void query.refresh();
    window.addEventListener("focus", query.schedule);
    window.addEventListener("online", query.schedule);
    document.addEventListener("visibilitychange", query.schedule);
    return () => {
      controller.current = null;
      query.dispose();
      window.removeEventListener("focus", query.schedule);
      window.removeEventListener("online", query.schedule);
      document.removeEventListener("visibilitychange", query.schedule);
      void supabase.removeChannel(channel);
    };
  }, [name, sources, load, connectedIntervalMs, fallbackIntervalMs]);
  return useCallback(() => controller.current?.refresh() ?? Promise.resolve(), []);
}
