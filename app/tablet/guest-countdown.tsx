"use client";

import { useEffect, useState } from "react";

export function GuestCountdown({ deadline, serverOffsetMs, hours = false }: {
  deadline: number | null; serverOffsetMs: number; hours?: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = deadline ? Math.max(0, Math.ceil((deadline - now - serverOffsetMs) / 1000)) : 0;
  const parts = hours ? [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60]
    : [Math.floor(seconds / 60), seconds % 60];
  return <>{parts.map(value => String(value).padStart(2, "0")).join(":")}</>;
}
