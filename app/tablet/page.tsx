"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
import { Tablet } from "lucide-react";
import { tabletPendingOrderStorageKey, tabletStorageKey } from "@/lib/tablet-client";
import { useI18n } from "@/lib/i18n";
import { TabletMenu } from "./tablet-menu";
import styles from "./guest-menu.module.css";

const subscribe = (notify: () => void) => { window.addEventListener("storage", notify); return () => window.removeEventListener("storage", notify); };
function readDevice() { try { return sessionStorage.getItem(tabletStorageKey) ?? ""; } catch { return ""; } }

export default function TabletPage() {
  const { locale } = useI18n();
  const tr = (vi: string, de: string) => locale === "de" ? de : vi;
  const token = useSyncExternalStore(subscribe, readDevice, () => null);
  useEffect(() => {
    // Device tokens used to live in localStorage and were therefore shared by
    // every tab. Ignore and remove that legacy value; each tab is configured
    // independently now.
    try {
      localStorage.removeItem(tabletStorageKey);
      localStorage.removeItem(tabletPendingOrderStorageKey);
    } catch { /* storage unavailable */ }
  }, []);
  if (token === null) return <main className={styles.statePage}>{tr("Đang khởi động tablet…", "Tablet wird gestartet…")}</main>;
  if (!/^[0-9a-f]{64}$/.test(token)) return <main className={styles.statePage}><section>
    <Tablet size={52} /><h1>{tr("Tablet chưa được thiết lập", "Tablet noch nicht eingerichtet")}</h1><p>{tr("Nhân viên đăng nhập một lần để gán thiết bị này cho bàn. Khách không cần tài khoản hoặc mã truy cập.", "Das Personal meldet sich einmalig an, um dieses Gerät einem Tisch zuzuweisen. Gäste benötigen weder Konto noch Zugangscode.")}</p>
    <Link className={styles.primary} href="/tablet/setup">{tr("Thiết lập dành cho nhân viên", "Einrichtung für Personal")}</Link>
  </section></main>;
  return <TabletMenu key={token} deviceToken={token} />;
}
