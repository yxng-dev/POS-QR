"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRing, BellOff, CheckCircle2, Send, Smartphone } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useI18n } from "@/lib/i18n";
import styles from "./push-notification-settings.module.css";

type PushState = "checking" | "unsupported" | "needs_install" | "disabled" | "enabled" | "denied";
type NavigatorWithStandalone = Navigator & { standalone?: boolean };

function applicationServerKey(value: string) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const decoded = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index += 1) bytes[index] = decoded.charCodeAt(index);
  return bytes.buffer;
}

function deviceName() {
  const agent = navigator.userAgent;
  if (/iPhone/i.test(agent)) return "iPhone";
  if (/iPad/i.test(agent)) return "iPad";
  if (/Android/i.test(agent)) return "Android";
  return "Web browser";
}

export function PushNotificationSettings() {
  const { locale } = useI18n();
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const [state, setState] = useState<PushState>("checking");
  const [subscription, setSubscription] = useState<PushSubscription | null>(null);
  const [publicKey, setPublicKey] = useState("");
  const [serverConfigured, setServerConfigured] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  const authorize = useCallback(async (body: object) => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error(tr("Phiên đăng nhập đã hết hạn.", "Die Anmeldung ist abgelaufen."));
    const response = await fetch("/api/admin/push-subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Push request failed");
    return result;
  }, [tr]);

  useEffect(() => {
    let active = true;
    async function inspect() {
      const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as NavigatorWithStandalone).standalone === true;
      // iOS only exposes the Web Push APIs after the site is launched from the Home Screen.
      // Check this before feature detection so Safari/Chrome shows installation guidance
      // instead of incorrectly reporting that notifications are unsupported.
      if (isIOS && !standalone) { if (active) setState("needs_install"); return; }
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!supported) { if (active) setState("unsupported"); return; }
      const config = await fetch("/api/admin/push-subscriptions").then(response => response.json()).catch(() => ({ configured: false, publicKey: "" }));
      if (!active) return;
      setPublicKey(config.publicKey || "");
      setServerConfigured(config.configured === true);
      if (Notification.permission === "denied") { setState("denied"); return; }
      const registration = await navigator.serviceWorker.getRegistration("/");
      const current = await registration?.pushManager.getSubscription() ?? null;
      if (!active) return;
      setSubscription(current);
      setState(current ? "enabled" : "disabled");
    }
    void inspect();
    return () => { active = false; };
  }, []);

  async function enable() {
    setBusy(true); setMessage(""); setError(false);
    try {
      if (!serverConfigured || !publicKey) throw new Error(tr("Máy chủ chưa được cấu hình Web Push.", "Web Push ist auf dem Server noch nicht konfiguriert."));
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setState("denied"); throw new Error(tr("Bạn chưa cho phép thông báo.", "Benachrichtigungen wurden nicht erlaubt.")); }
      const registration = await navigator.serviceWorker.register("/push-sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const current = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey(publicKey),
      });
      const json = current.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error("Invalid browser push subscription");
      await authorize({ action: "register", subscription: { endpoint: json.endpoint, keys: json.keys }, deviceLabel: deviceName() });
      setSubscription(current);
      setState("enabled");
      setMessage(tr("Đã bật thông báo trên điện thoại này.", "Benachrichtigungen wurden auf diesem Gerät aktiviert."));
    } catch (enableError) {
      setError(true);
      setMessage(enableError instanceof Error ? enableError.message : tr("Không thể bật thông báo.", "Benachrichtigungen konnten nicht aktiviert werden."));
    } finally { setBusy(false); }
  }

  async function disable() {
    if (!subscription) return;
    setBusy(true); setMessage(""); setError(false);
    try {
      await authorize({ action: "unregister", endpoint: subscription.endpoint });
      await subscription.unsubscribe();
      setSubscription(null);
      setState("disabled");
      setMessage(tr("Đã tắt thông báo trên thiết bị này.", "Benachrichtigungen wurden auf diesem Gerät deaktiviert."));
    } catch (disableError) {
      setError(true);
      setMessage(disableError instanceof Error ? disableError.message : tr("Không thể tắt thông báo.", "Benachrichtigungen konnten nicht deaktiviert werden."));
    } finally { setBusy(false); }
  }

  async function test() {
    if (!subscription) return;
    setBusy(true); setMessage(""); setError(false);
    try {
      await authorize({ action: "test", endpoint: subscription.endpoint });
      setMessage(tr("Đã gửi thông báo thử. Hãy kiểm tra màn hình điện thoại.", "Testbenachrichtigung wurde gesendet."));
    } catch (testError) {
      setError(true);
      setMessage(testError instanceof Error ? testError.message : tr("Không thể gửi thông báo thử.", "Testbenachrichtigung konnte nicht gesendet werden."));
    } finally { setBusy(false); }
  }

  const stateLabel: Record<PushState, string> = {
    checking: tr("Đang kiểm tra…", "Wird geprüft…"),
    unsupported: tr("Trình duyệt không hỗ trợ", "Browser nicht unterstützt"),
    needs_install: tr("Cần thêm vào màn hình chính", "Zum Home-Bildschirm hinzufügen"),
    disabled: tr("Chưa bật thông báo", "Benachrichtigungen aus"),
    enabled: tr("Đang nhận thông báo", "Benachrichtigungen aktiv"),
    denied: tr("Quyền thông báo đã bị chặn", "Benachrichtigungen blockiert"),
  };

  return <div className={styles.card}>
    <div className={styles.hero}><span className={styles.icon}><BellRing size={23} /></span><div><h3>{tr("Thông báo yêu cầu thanh toán", "Zahlungsanfragen")}</h3><p>{tr("Nhận cảnh báo trên màn hình khóa khi khách gọi nhân viên thanh toán, kể cả khi không mở POS.", "Zahlungsanfragen erscheinen auf dem Sperrbildschirm, auch wenn das POS nicht geöffnet ist.")}</p></div></div>
    <div className={styles.status} data-enabled={state === "enabled"}><span><i />{stateLabel[state]}</span><small>{deviceName()}</small></div>
    {state === "needs_install" && <div className={styles.instructions}><b>{tr("Trên iPhone/iPad", "Auf iPhone/iPad")}</b><ol><li>{tr("Bấm nút Chia sẻ trong Safari hoặc Chrome.", "Im Browser auf Teilen tippen.")}</li><li>{tr("Chọn “Thêm vào Màn hình chính”.", "„Zum Home-Bildschirm“ wählen.")}</li><li>{tr("Mở HUMAMI POS từ biểu tượng mới rồi vào lại mục này.", "HUMAMI POS über das neue Symbol öffnen und hierher zurückkehren.")}</li></ol></div>}
    {state === "denied" && <div className={styles.instructions}><b>{tr("Mở Cài đặt điện thoại → Thông báo → trình duyệt/HUMAMI POS và cho phép thông báo.", "In den Systemeinstellungen Benachrichtigungen für HUMAMI POS erlauben.")}</b></div>}
    <div className={styles.actions}>
      {state === "disabled" && <button className={styles.primary} disabled={busy} onClick={enable}><Smartphone size={17} />{tr("Bật thông báo trên điện thoại", "Benachrichtigungen aktivieren")}</button>}
      {state === "enabled" && <><button className={styles.secondary} disabled={busy} onClick={test}><Send size={16} />{tr("Gửi thông báo thử", "Test senden")}</button><button className={styles.danger} disabled={busy} onClick={disable}><BellOff size={16} />{tr("Tắt trên thiết bị này", "Auf diesem Gerät ausschalten")}</button></>}
    </div>
    {message && <p className={styles.message} data-error={error}>{!error && <CheckCircle2 size={14} />} {message}</p>}
  </div>;
}
