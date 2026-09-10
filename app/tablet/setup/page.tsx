"use client";

import { useRef, useState, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";
import { LockKeyhole, Tablet } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { tabletPendingOrderStorageKey, tabletStorageKey, tabletTokenForTableStorageKey } from "@/lib/tablet-client";
import { useI18n } from "@/lib/i18n";
import { LanguagePlugin } from "@/components/language-plugin";
import styles from "./setup.module.css";

type TableRow = { id: string; number: string; label: string | null; status: string };
const createSetupClient = () => createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://placeholder.supabase.co",
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "placeholder-key",
  { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "humami-tablet-setup" } },
);
export default function TabletSetup() {
  const { locale } = useI18n();
  const tr = (vi: string, de: string) => locale === "vi" ? vi : de;
  const authRef = useRef<ReturnType<typeof createSetupClient> | null>(null);
  const setupAuth = () => authRef.current ??= createSetupClient();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [verified, setVerified] = useState(false);
  const [tables, setTables] = useState<TableRow[]>([]);
  const [tableId, setTableId] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function login(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const auth = setupAuth();
      const normalized = username.trim().toLowerCase();
      const { data, error } = await auth.auth.signInWithPassword({ email: normalized.includes("@") ? normalized : `${normalized}@staff.humami.de`, password });
      setPassword("");
      if (error || !data.user) throw new Error(tr("Tài khoản hoặc mật khẩu không đúng.", "Benutzername oder Passwort ungültig."));
      const profile = await auth.from("staff").select("role,is_active").eq("id", data.user.id).single();
      if (!profile.data?.is_active || !["admin", "waiter", "cashier"].includes(profile.data.role)) {
        await auth.auth.signOut({ scope: "local" });
        throw new Error(tr("Tài khoản không có quyền thiết lập tablet.", "Keine Berechtigung zum Einrichten des Tablets."));
      }
      const result = await auth.from("restaurant_tables").select("id,number,label,status").order("sort_order").order("number");
      if (result.error) throw new Error(tr("Chưa tải được danh sách bàn. Vui lòng thử lại.", "Tische konnten nicht geladen werden."));
      const tableRows = (result.data ?? []) as TableRow[];
      const requestedTableId = new URLSearchParams(window.location.search).get("table");
      setTables(tableRows);
      if (requestedTableId && tableRows.some(table => table.id === requestedTableId)) setTableId(requestedTableId);
      setVerified(true);
    } catch (error) { setError(error instanceof Error ? error.message : tr("Không thể đăng nhập.", "Anmeldung fehlgeschlagen.")); }
    finally { setBusy(false); }
  }

  async function configure(event: FormEvent) {
    event.preventDefault();
    const auth = authRef.current;
    if (busy || !tableId || !auth) return;
    setBusy(true); setError("");
    try {
      const tableTokenKey = tabletTokenForTableStorageKey(tableId);
      const existing = localStorage.getItem(tableTokenKey) ?? "";
      const token = /^[0-9a-f]{64}$/.test(existing) ? existing : Array.from(crypto.getRandomValues(new Uint8Array(32)), value => value.toString(16).padStart(2, "0")).join("");
      const previousTabToken = sessionStorage.getItem(tabletStorageKey);
      // The table credential can persist in this browser, while the active
      // credential is isolated to this tab. This prevents one table setup from
      // moving every open tablet tab to the same table.
      localStorage.setItem(tableTokenKey, token);
      sessionStorage.setItem(tabletStorageKey, token);
      localStorage.removeItem(tabletStorageKey);
      const result = await auth.rpc("configure_ordering_tablet", { p_device_token: token, p_table_id: tableId, p_name: name.trim() });
      if (result.error) {
        if (previousTabToken) sessionStorage.setItem(tabletStorageKey, previousTabToken);
        else sessionStorage.removeItem(tabletStorageKey);
        throw new Error(tr("Chưa gán được tablet. Kiểm tra quyền nhân viên và migration database.", "Tablet konnte nicht zugewiesen werden. Bitte Berechtigungen und Datenbank prüfen."));
      }
      sessionStorage.removeItem(tabletPendingOrderStorageKey);
      localStorage.removeItem(tabletPendingOrderStorageKey);
      // Never hand a customer the staff session used to provision this device.
      const logout = await supabase.auth.signOut({ scope: "local" });
      if (logout.error) throw new Error(tr("Chưa đăng xuất được tài khoản nhân viên. Chưa bàn giao tablet cho khách.", "Personal-Sitzung konnte nicht beendet werden. Tablet noch nicht übergeben."));
      await auth.auth.signOut({ scope: "local" });
      window.location.replace("/tablet");
    } catch (error) { setError(error instanceof Error ? error.message : tr("Không thể lưu thiết lập.", "Einstellungen konnten nicht gespeichert werden.")); }
    finally { setBusy(false); }
  }

  return <main className={styles.page}><section className={styles.card}>
    <header><Tablet size={28} /><LanguagePlugin /></header>
    <h1>{tr("Thiết lập tablet", "Tablet einrichten")}</h1>
    <p>{tr("Chỉ nhân viên được gán hoặc đổi bàn. Tài khoản nhân viên sẽ đăng xuất khỏi trình duyệt này trước khi bàn giao cho khách.", "Nur das Personal darf den Tisch zuweisen oder ändern. Vor der Übergabe werden Personal-Konten in diesem Browser abgemeldet.")}</p>
    {!verified ? <form onSubmit={login}>
      <label>{tr("Tài khoản nhân viên", "Personal-Benutzername")}<input required autoComplete="off" value={username} disabled={busy} onChange={e => setUsername(e.target.value)} /></label>
      <label>{tr("Mật khẩu", "Passwort")}<input required type="password" autoComplete="off" value={password} disabled={busy} onChange={e => setPassword(e.target.value)} /></label>
      <button disabled={busy}><LockKeyhole size={17} />{busy ? "…" : tr("Xác thực nhân viên", "Personal bestätigen")}</button>
    </form> : <form onSubmit={configure}>
      <label>{tr("Tên thiết bị", "Gerätename")}<input required maxLength={80} value={name} disabled={busy} onChange={e => setName(e.target.value)} placeholder="Tablet 01" /></label>
      <label>{tr("Bàn sử dụng", "Zugewiesener Tisch")}<select required value={tableId} disabled={busy} onChange={e => setTableId(e.target.value)}><option value="">{tr("Chọn bàn", "Tisch auswählen")}</option>{tables.map(table => <option value={table.id} key={table.id}>{table.label || table.number} · {table.status === "available" ? tr("Chưa mở", "Noch geschlossen") : tr("Đang sử dụng", "In Benutzung")}</option>)}</select></label>
      <p>{tr("Tablet sẽ giữ bàn được gán. Khi nhân viên mở lượt khách mới trên POS, tablet tự làm mới giỏ và đơn hiển thị.", "Das Tablet behält diesen Tisch. Bei einem neuen Besuch im POS werden Warenkorb und Anzeige automatisch zurückgesetzt.")}</p>
      <button disabled={busy || !tableId || !name.trim()}>{busy ? "…" : tr("Lưu & mở chế độ khách", "Speichern & Gastmodus öffnen")}</button>
    </form>}
    {error && <p className={styles.error} role="alert">{error}</p>}
  </section></main>;
}
