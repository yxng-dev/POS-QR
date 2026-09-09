"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Tablet } from "lucide-react";
import { tabletStorageKey } from "@/lib/tablet-client";
import { TabletMenu } from "./tablet-menu";
import styles from "./guest-menu.module.css";

const subscribe = (notify: () => void) => { window.addEventListener("storage", notify); return () => window.removeEventListener("storage", notify); };
function readDevice() { try { return localStorage.getItem(tabletStorageKey) ?? ""; } catch { return ""; } }

export default function TabletPage() {
  const token = useSyncExternalStore(subscribe, readDevice, () => null);
  if (token === null) return <main className={styles.statePage}>Đang khởi động tablet…</main>;
  if (!/^[0-9a-f]{64}$/.test(token)) return <main className={styles.statePage}><section>
    <Tablet size={52} /><h1>Tablet chưa được thiết lập</h1><p>Nhân viên đăng nhập một lần để gán thiết bị này cho bàn. Khách không cần tài khoản hoặc mã truy cập.</p>
    <Link className={styles.primary} href="/tablet/setup">Thiết lập dành cho nhân viên</Link>
  </section></main>;
  return <TabletMenu key={token} deviceToken={token} />;
}
