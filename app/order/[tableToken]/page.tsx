"use client";

import Link from "next/link";
import { use, useEffect, useMemo, useState } from "react";
import { ArrowRight, BellRing, Check, ChefHat, CircleCheckBig, ClipboardList, Clock3, FileX2, HandCoins, Minus, Plus, Search, ShoppingBag, Sparkles, Utensils, X } from "lucide-react";
import { demoCategories, demoMenu } from "@/lib/demo-data";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { BuffetGuestType, Category, MenuItem } from "@/lib/types";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";
import pushStyles from "@/components/push-notification-settings.module.css";
import accessStyles from "./guest-access.module.css";

type CartLine = { item: MenuItem; quantity: number; note: string };
type GuestOrderState = "available" | "not_open" | "open" | "ordering_locked" | "payment_pending" | "paying" | "cleaning" | "paid" | "invalid" | "stale_session" | "code_required";
type BoundSession = { id: string; nonce: string };
type BuffetGuestSummary = { name_vi: string; name_de: string; quantity: number; unit_price: number };
type GuestOrderItem = {
  id: string;
  name_vi: string;
  name_de: string | null;
  quantity: number;
  note: string | null;
  unit_price: number;
  status: "confirmed" | "pending" | "cooking" | "ready" | "served" | "paid" | "cancelled";
  submitted_at: string | null;
};
const demoGuestOrderItems: GuestOrderItem[] = [
  { id: "demo-ready", name_vi: "Aburi Salmon Roll", name_de: "Aburi Lachsrolle", quantity: 2, note: null, unit_price: 0, status: "ready", submitted_at: "2026-08-13T08:03:00Z" },
  { id: "demo-cooking", name_vi: "Ebi Tempura Maki", name_de: "Ebi Tempura Maki", quantity: 1, note: "Không wasabi", unit_price: 0, status: "cooking", submitted_at: "2026-08-13T08:03:00Z" },
  { id: "demo-served", name_vi: "Yuzu Soda", name_de: "Yuzu Soda", quantity: 1, note: null, unit_price: 350, status: "served", submitted_at: "2026-08-13T07:51:00Z" },
];
const money = (value: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value / 100);
const menuItemCode = (name: string) => name.match(/^\s*([A-Za-z]?\d+(?:[.-]\d+)?)/)?.[1] ?? null;

export default function OrderPage({ params }: { params: Promise<{ tableToken: string }> }) {
  const { tableToken } = use(params);
  const { locale } = useI18n();
  const [categories, setCategories] = useState<Category[]>(demoCategories);
  const [menu, setMenu] = useState<MenuItem[]>(demoMenu);
  const [active, setActive] = useState("all");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [drawer, setDrawer] = useState(false);
  const [toast, setToast] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [guestState, setGuestState] = useState<GuestOrderState>("available");
  const [guestStateReady, setGuestStateReady] = useState(false);
  const [guestTableStatus, setGuestTableStatus] = useState("available");
  const [guestCount, setGuestCount] = useState(0);
  const [isBuffet, setIsBuffet] = useState(false);
  const [buffetTimeSlotName, setBuffetTimeSlotName] = useState<string | null>(null);
  const [buffetTimeSlotNameDe, setBuffetTimeSlotNameDe] = useState<string | null>(null);
  const [buffetGuests, setBuffetGuests] = useState<BuffetGuestSummary[]>([]);
  const [buffetGuestTypes, setBuffetGuestTypes] = useState<BuffetGuestType[]>([]);
  const [activeBuffetGuestTypeId, setActiveBuffetGuestTypeId] = useState("");
  const [guestTableNumber, setGuestTableNumber] = useState<string | null>(null);
  const [roundLimit, setRoundLimit] = useState(0);
  const [nextRoundAt, setNextRoundAt] = useState<number | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [boundSession, setBoundSession] = useState<BoundSession | null>(tableToken.startsWith("demo") ? { id: "demo", nonce: "demo" } : null);
  const [paymentDialog, setPaymentDialog] = useState(false);
  const [requestingPayment, setRequestingPayment] = useState(false);
  const [guestOrderItems, setGuestOrderItems] = useState<GuestOrderItem[]>(tableToken.startsWith("demo") ? demoGuestOrderItems : []);
  const [orderHistoryReady, setOrderHistoryReady] = useState(tableToken.startsWith("demo"));
  const [orderHistoryOpen, setOrderHistoryOpen] = useState(true);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [accessCode, setAccessCode] = useState("");
  const [accessError, setAccessError] = useState("");
  const [binding, setBinding] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured || tableToken.startsWith("demo")) return;
    let active = true;
    const refreshState = async () => {
      const guestToken = window.localStorage.getItem("humami-guest-token");
      const bindingKey = `humami-bound-session:${tableToken}`;
      let expected: BoundSession | null = null;
      try {
        expected = JSON.parse(window.sessionStorage.getItem(bindingKey) ?? "null") as BoundSession | null;
      } catch {
        window.sessionStorage.removeItem(bindingKey);
      }
      const { data, error } = await supabase.rpc("get_guest_qr_state", {
        p_table_token: tableToken,
        p_guest_token: guestToken,
        p_expected_session_id: expected?.id ?? null,
        p_expected_session_nonce: expected?.nonce ?? null,
      });
      if (!active) return;
      if (error || !data) {
        setGuestStateReady(true);
        setGuestState("invalid");
        setToast(error?.message ?? (locale === "vi" ? "Không thể kiểm tra phiên bàn" : "Tischsitzung konnte nicht geprüft werden"));
        return;
      }
      const state = data as { state?: GuestOrderState; table_status?: string; table_number?: string; guest_count?: number; round_item_limit?: number; next_round_at?: string; expires_at?: string; server_time?: string; session_id?: string; session_nonce?: string; is_buffet?: boolean; buffet_time_slot_name?: string; buffet_time_slot_name_de?: string; buffet_guests?: BuffetGuestSummary[] };
      const nextState = state.state ?? "available";
      const authenticatedSession = expected && state.session_id === expected.id && state.session_nonce === expected.nonce;
      if (authenticatedSession && expected) {
        const { data: historyData, error: historyError } = await supabase.rpc("get_guest_order_status", {
          p_table_token: tableToken,
          p_guest_token: guestToken,
          p_expected_session_id: expected.id,
          p_expected_session_nonce: expected.nonce,
        });
        if (!active) return;
        if (!historyError) {
          const history = historyData as { items?: GuestOrderItem[] } | null;
          setGuestOrderItems(history?.items ?? []);
          setOrderHistoryReady(true);
        }
      } else {
        setGuestOrderItems([]);
        setOrderHistoryReady(true);
      }
      setBoundSession(authenticatedSession ? expected : null);
      setGuestTableStatus(state.table_status ?? "available");
      setGuestTableNumber(state.table_number ?? null);
      setGuestCount(state.guest_count ?? 0);
      setIsBuffet(state.is_buffet === true);
      setBuffetTimeSlotName(state.buffet_time_slot_name ?? null);
      setBuffetTimeSlotNameDe(state.buffet_time_slot_name_de ?? null);
      setBuffetGuests(state.buffet_guests ?? []);
      setRoundLimit(state.round_item_limit ?? 0);
      setNextRoundAt(state.next_round_at ? Date.parse(state.next_round_at) : null);
      setExpiresAt(state.expires_at ? Date.parse(state.expires_at) : null);
      if (state.server_time) {
        const serverNow = Date.parse(state.server_time);
        if (Number.isFinite(serverNow)) {
          setServerOffsetMs(serverNow - Date.now());
          setNow(serverNow);
        }
      }
      setGuestState(nextState);
      setGuestStateReady(true);
      if (["payment_pending", "paying", "cleaning", "paid", "stale_session", "code_required"].includes(nextState)) {
        setCart([]);
        setDrawer(false);
      }
    };
    void refreshState();
    const timer = window.setInterval(refreshState, 3000);
    const channel = supabase.channel(`guest-table-state:${tableToken}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "restaurant_tables" }, () => void refreshState())
      .subscribe(status => { if (status === "SUBSCRIBED") void refreshState(); });
    const onFocus = () => void refreshState();
    const onVisibility = () => { if (document.visibilityState === "visible") void refreshState(); };
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [tableToken, locale, historyRefreshKey]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now() + serverOffsetMs), 1000);
    return () => window.clearInterval(timer);
  }, [serverOffsetMs]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    fetch("/api/menu").then(response => response.ok ? response.json() : null).then(data => {
      if (data?.categories?.length) setCategories(data.categories);
      if (data?.menu?.length) setMenu(data.menu);
      if (data?.buffetGuestTypes?.length) setBuffetGuestTypes(data.buffetGuestTypes);
    }).catch(() => undefined);
  }, []);

  const selectedBuffetGuestTypeId = buffetGuestTypes.some(guestType => guestType.id === activeBuffetGuestTypeId)
    ? activeBuffetGuestTypeId
    : buffetGuestTypes[0]?.id ?? "";
  const guestTypeMenu = menu.filter(item => !isBuffet || !selectedBuffetGuestTypeId || item.buffet_guest_type_ids?.includes(selectedBuffetGuestTypeId));
  const menuCategories = categories.filter(category => guestTypeMenu.some(item => item.category_id === category.id));
  const visible = guestTypeMenu.filter((item) => {
    const inCategory = active === "all" || item.category_id === active;
    const query = search.trim().toLocaleLowerCase(locale);
    return inCategory && (!query || item.name.toLocaleLowerCase(locale).includes(query) || item.name_de?.toLocaleLowerCase(locale).includes(query));
  });
  const quantity = cart.reduce((sum, line) => sum + line.quantity, 0);
  const itemPrice = (item: MenuItem) => isBuffet ? item.included_in_buffet !== false ? 0 : item.extra_price ?? 0 : item.price;
  const total = cart.reduce((sum, line) => sum + itemPrice(line.item) * line.quantity, 0);
  const buffetCoverTotal = buffetGuests.reduce((sum, guest) => sum + guest.quantity * guest.unit_price, 0);
  const countedQuantity = cart.reduce((sum, line) => sum + (line.item.item_type === "DRINK" ? 0 : line.quantity), 0);
  const drinkQuantity = quantity - countedQuantity;
  const cartQuantityLabel = locale === "vi"
    ? `${countedQuantity} món ăn${drinkQuantity ? ` + ${drinkQuantity} đồ uống` : ""}`
    : `${countedQuantity} Speisen${drinkQuantity ? ` + ${drinkQuantity} Getränke` : ""}`;
  const cooldownSeconds = nextRoundAt ? Math.max(0, Math.ceil((nextRoundAt - now) / 1000)) : 0;
  const remainingSeconds = expiresAt ? Math.max(0, Math.ceil((expiresAt - now) / 1000)) : 0;
  const canOrder = tableToken.startsWith("demo") || (guestStateReady && guestState === "open" && cooldownSeconds === 0 && remainingSeconds > 0);
  const clock = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
  const sessionClock = (seconds: number) => `${Math.floor(seconds / 3600).toString().padStart(2, "0")}:${Math.floor((seconds % 3600) / 60).toString().padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;

  function add(item: MenuItem) {
    if (!canOrder) { setToast(cooldownSeconds ? `Vòng tiếp theo sau ${clock(cooldownSeconds)}` : "Hiện chưa thể gọi món"); return; }
    if (item.item_type !== "DRINK" && roundLimit && countedQuantity >= roundLimit) { setToast(locale === "vi" ? `Đã đủ ${roundLimit} món ăn. Đồ uống không tính vào giới hạn vòng.` : `${roundLimit} Speisen erreicht. Getränke zählen nicht zum Rundenlimit.`); return; }
    setCart((current) => {
      const found = current.find((line) => line.item.id === item.id);
      return found
        ? current.map((line) => line.item.id === item.id ? { ...line, quantity: line.quantity + 1 } : line)
        : [...current, { item, quantity: 1, note: "" }];
    });
    setToast(`Đã thêm ${item.name}`);
    setTimeout(() => setToast(""), 1800);
  }

  function update(id: string, delta: number) {
    const line = cart.find(entry => entry.item.id === id);
    if (delta > 0 && line?.item.item_type !== "DRINK" && roundLimit && countedQuantity >= roundLimit) { setToast(locale === "vi" ? `Đã đủ ${roundLimit} món ăn. Đồ uống không tính vào giới hạn vòng.` : `${roundLimit} Speisen erreicht. Getränke zählen nicht zum Rundenlimit.`); return; }
    setCart((current) => current
      .map((line) => line.item.id === id ? { ...line, quantity: line.quantity + delta } : line)
      .filter((line) => line.quantity > 0));
  }

  function startNewVisit() {
    window.localStorage.setItem("humami-guest-token", crypto.randomUUID());
    window.localStorage.removeItem(`humami-pending-order:${tableToken}`);
    window.sessionStorage.removeItem(`humami-bound-session:${tableToken}`);
    setCart([]);
    setDrawer(false);
    setToast("");
    setBoundSession(null);
    window.location.reload();
  }

  async function bindVisit() {
    if (binding) return;
    setBinding(true);
    setAccessError("");
    try {
      let guestToken = window.localStorage.getItem("humami-guest-token");
      if (!guestToken) {
        guestToken = crypto.randomUUID();
        window.localStorage.setItem("humami-guest-token", guestToken);
      }
      const { data, error } = await supabase.rpc("bind_guest_qr_session", {
        p_table_token: tableToken, p_guest_token: guestToken, p_access_code: accessCode,
      });
      if (error) throw new Error(error.message);
      const result = data as { session_id?: string; session_nonce?: string; retry_after_seconds?: number } | null;
      if (!result?.session_id || !result.session_nonce) {
        setAccessError(result?.retry_after_seconds
          ? (locale === "vi" ? `Nhập sai quá nhiều lần. Thử lại sau ${result.retry_after_seconds} giây.` : `Zu viele Versuche. Bitte nach ${result.retry_after_seconds} Sekunden erneut versuchen.`)
          : (locale === "vi" ? "Mã không đúng hoặc bàn chưa mở. Vui lòng hỏi nhân viên." : "Code ungültig oder Tisch nicht geöffnet. Bitte fragen Sie das Personal."));
        return;
      }
      const nextBinding = { id: result.session_id, nonce: result.session_nonce };
      window.sessionStorage.setItem(`humami-bound-session:${tableToken}`, JSON.stringify(nextBinding));
      window.localStorage.removeItem(`humami-pending-order:${tableToken}`);
      setBoundSession(nextBinding);
      setAccessCode("");
      setCart([]);
      setHistoryRefreshKey(current => current + 1);
    } catch {
      setAccessError(locale === "vi" ? "Không thể xác nhận mã. Vui lòng thử lại." : "Code konnte nicht bestätigt werden. Bitte erneut versuchen.");
    } finally {
      setBinding(false);
    }
  }

  async function submitOrder() {
    setSubmitting(true);
    try {
      if (isSupabaseConfigured && !tableToken.startsWith("demo")) {
        const guestStorageKey = "humami-guest-token";
        const requestStorageKey = `humami-pending-order:${tableToken}`;
        let guestToken = window.localStorage.getItem(guestStorageKey);
        if (!guestToken) {
          guestToken = crypto.randomUUID();
          window.localStorage.setItem(guestStorageKey, guestToken);
        }
        let requestId = window.localStorage.getItem(requestStorageKey);
        if (!requestId) {
          requestId = crypto.randomUUID();
          window.localStorage.setItem(requestStorageKey, requestId);
        }
        if (!boundSession) throw new Error(locale === "vi" ? "Phiên bàn chưa được xác nhận. Vui lòng tải lại trang." : "Tischsitzung nicht bestätigt. Bitte Seite neu laden.");
        const { error } = await supabase.rpc("place_guest_qr_order", {
          p_table_token: tableToken,
          p_guest_token: guestToken,
          p_idempotency_key: requestId,
          p_expected_session_id: boundSession.id,
          p_expected_session_nonce: boundSession.nonce,
          p_items: cart.map((line) => ({
            menu_item_id: line.item.id,
            quantity: line.quantity,
            note: line.note.trim() || null,
          })),
        });
        if (error) throw error;
        window.localStorage.removeItem(requestStorageKey);
        setGuestState("open");
        setNextRoundAt(Date.now() + 10 * 60 * 1000);
        setHistoryRefreshKey(current => current + 1);
      }
      setCart([]);
      setDrawer(false);
      setToast("Bếp đã nhận đơn của bạn");
      setTimeout(() => setToast(""), 3000);
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : error && typeof error === "object" && "message" in error && typeof error.message === "string"
          ? error.message
          : locale === "vi" ? "Chưa thể gửi đơn" : "Bestellung konnte nicht gesendet werden";
      setToast(message);
    } finally {
      setSubmitting(false);
    }
  }

  const tableNumber = useMemo(() => guestTableNumber ?? (tableToken.startsWith("demo") ? tableToken.match(/\d+/)?.[0] ?? "01" : "--"), [guestTableNumber, tableToken]);
  const orderedQuantity = guestOrderItems.filter(item => item.status !== "cancelled").reduce((sum, item) => sum + item.quantity, 0);
  const orderStatusCounts = guestOrderItems.reduce((counts, item) => {
    const status = item.status === "confirmed" ? "pending" : item.status;
    counts[status] = (counts[status] ?? 0) + item.quantity;
    return counts;
  }, {} as Record<string, number>);
  const orderStatusMeta = (status: GuestOrderItem["status"]) => {
    if (status === "cooking") return { label: locale === "vi" ? "Đang chế biến" : "In Zubereitung", className: "cooking", icon: <ChefHat size={14} /> };
    if (status === "ready") return { label: locale === "vi" ? "Sẵn sàng" : "Abholbereit", className: "ready", icon: <BellRing size={14} /> };
    if (["served", "paid"].includes(status)) return { label: locale === "vi" ? "Đã phục vụ" : "Serviert", className: "served", icon: <CircleCheckBig size={14} /> };
    if (status === "cancelled") return { label: locale === "vi" ? "Đã hủy" : "Storniert", className: "cancelled", icon: <X size={14} /> };
    return { label: locale === "vi" ? "Bếp đã nhận" : "Angenommen", className: "pending", icon: <Clock3 size={14} /> };
  };
  const submittedTime = (value: string | null) => value
    ? new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "de-DE", { hour: "2-digit", minute: "2-digit" }).format(new Date(value))
    : "--:--";

  if (guestStateReady && (guestState === "not_open" || (guestState === "stale_session" && guestTableStatus === "available"))) {
    return (
      <main className="guest-unavailable-page">
        <section className="guest-unavailable-content" role="status" aria-live="polite">
          <FileX2 aria-hidden="true" />
          <h1>{locale === "vi" ? "Không thể gọi món lúc này" : "Bestellung derzeit nicht möglich"}</h1>
          <p>
            {locale === "vi"
              ? `Bàn ${tableNumber} chưa được nhân viên mở. Vui lòng liên hệ nhân viên để mở bàn và nhập số lượng khách.`
              : `Tisch ${tableNumber} wurde vom Personal noch nicht geöffnet. Bitte wenden Sie sich an das Personal.`}
          </p>
          <code>TABLE_NOT_OPEN</code>
          <small><span aria-hidden="true" />{locale === "vi" ? "Trang sẽ tự động cập nhật khi bàn được mở." : "Die Seite aktualisiert sich automatisch, sobald der Tisch geöffnet wurde."}</small>
        </section>
      </main>
    );
  }

  if (guestStateReady && ["code_required", "stale_session"].includes(guestState)) {
    return <main className="guest-unavailable-page">
      <section className="guest-unavailable-content">
        <LanguageSwitcher />
        <Utensils aria-hidden="true" />
        <h1>{locale === "vi" ? `Xác nhận lượt khách · Bàn ${tableNumber}` : `Besuch bestätigen · Tisch ${tableNumber}`}</h1>
        <p>{locale === "vi" ? "Vui lòng nhập mã 6 số do nhân viên cung cấp cho lượt khách hiện tại." : "Bitte geben Sie den sechsstelligen Code ein, den Sie für diesen Besuch vom Personal erhalten haben."}</p>
        <form className={accessStyles.form} onSubmit={event => { event.preventDefault(); void bindVisit(); }}>
          <label htmlFor="visit-code">{locale === "vi" ? "Mã lượt khách" : "Besuchscode"}</label>
          <input id="visit-code" type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="off" value={accessCode} disabled={binding} onChange={event => setAccessCode(event.target.value.replace(/\D/g, ""))} aria-describedby={accessError ? "visit-code-error" : undefined} />
          {accessError && <p id="visit-code-error" role="alert">{accessError}</p>}
          <button type="submit" className="primary-btn" disabled={binding || accessCode.length !== 6}>{binding ? (locale === "vi" ? "Đang xác nhận…" : "Wird bestätigt…") : (locale === "vi" ? "Vào thực đơn" : "Zur Speisekarte")}</button>
        </form>
      </section>
    </main>;
  }

  async function requestPayment() {
    if (tableToken.startsWith("demo")) {
      setPaymentDialog(false);
      setGuestState("payment_pending");
      return;
    }
    if (!boundSession) {
      setToast(locale === "vi" ? "Phiên bàn chưa được xác nhận. Vui lòng tải lại trang." : "Die Tischsitzung ist noch nicht bestätigt.");
      return;
    }
    setRequestingPayment(true);
    try {
      const response = await fetch("/api/guest/payment-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tableToken,
          guestToken: window.localStorage.getItem("humami-guest-token"),
          expectedSessionId: boundSession.id,
          expectedSessionNonce: boundSession.nonce,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || (locale === "vi" ? "Không thể gửi yêu cầu thanh toán" : "Zahlungsanfrage konnte nicht gesendet werden"));
      setPaymentDialog(false);
      setCart([]);
      setDrawer(false);
      setGuestState("payment_pending");
    } catch (requestError) {
      setToast(requestError instanceof Error ? requestError.message : (locale === "vi" ? "Không thể gửi yêu cầu thanh toán" : "Zahlungsanfrage konnte nicht gesendet werden"));
    } finally {
      setRequestingPayment(false);
    }
  }

  return (
    <main className="app-shell">
      <nav className="app-nav">
        <Link className="brand" href="/">HUMAMI<span>●</span></Link>
        <div className="nav-actions">
          <LanguageSwitcher />
          <span className="status-pill">Bàn {tableNumber}</span>
          <button className="icon-btn" onClick={() => setDrawer(true)} aria-label="Mở giỏ hàng">
            <ShoppingBag size={18} /><span className="badge">{quantity}</span>
          </button>
        </div>
      </nav>
      {guestCount > 0 && <><div className="guest-round-status"><span>{guestCount} {locale === "vi" ? "khách" : "Gäste"} · <strong>{countedQuantity}/{roundLimit}</strong> {locale === "vi" ? "món ăn vòng này" : "Speisen dieser Runde"}{drinkQuantity > 0 && <small>{locale === "vi" ? ` + ${drinkQuantity} đồ uống` : ` + ${drinkQuantity} Getränke`}</small>}</span><span className={cooldownSeconds > 0 ? "round-waiting" : "round-ready"}>{cooldownSeconds > 0 ? `${locale === "vi" ? "Chờ vòng mới" : "Nächste Runde"}: ${clock(cooldownSeconds)}` : (locale === "vi" ? "Có thể gửi đơn ngay" : "Bestellung jetzt möglich")}</span><span>{locale === "vi" ? "Phiên còn" : "Sitzung übrig"}: {sessionClock(remainingSeconds)}</span></div>{isBuffet && <div className="guest-buffet-summary"><b>{locale === "de" ? buffetTimeSlotNameDe || buffetTimeSlotName : buffetTimeSlotName}</b><span>{buffetGuests.map(guest => `${guest.quantity} ${locale === "de" ? guest.name_de || guest.name_vi : guest.name_vi} × ${money(guest.unit_price)}`).join(" · ")}</span><strong>{locale === "vi" ? "Tổng buffet" : "Buffet gesamt"}: {money(buffetCoverTotal)}</strong></div>}</>}
      {boundSession && <section className="guest-order-status-panel" aria-live="polite">
        <button className="guest-order-status-head" type="button" onClick={() => setOrderHistoryOpen(current => !current)} aria-expanded={orderHistoryOpen}>
          <span className="guest-order-status-title"><ClipboardList size={20} /><span><b>{locale === "vi" ? "Món đã gọi" : "Ihre Bestellungen"}</b><small>{orderHistoryReady ? (orderedQuantity ? `${orderedQuantity} ${locale === "vi" ? "món · tự động cập nhật" : "Artikel · automatisch aktualisiert"}` : (locale === "vi" ? "Chưa có món nào được gửi" : "Noch keine Bestellung gesendet")) : (locale === "vi" ? "Đang tải trạng thái…" : "Status wird geladen…")}</small></span></span>
          <span className="guest-order-status-summary">
            {!!orderStatusCounts.pending && <i className="pending">{orderStatusCounts.pending} {locale === "vi" ? "đã nhận" : "angenommen"}</i>}
            {!!orderStatusCounts.cooking && <i className="cooking">{orderStatusCounts.cooking} {locale === "vi" ? "đang làm" : "in Arbeit"}</i>}
            {!!orderStatusCounts.ready && <i className="ready">{orderStatusCounts.ready} {locale === "vi" ? "sẵn sàng" : "bereit"}</i>}
            {!!((orderStatusCounts.served ?? 0) + (orderStatusCounts.paid ?? 0)) && <i className="served">{(orderStatusCounts.served ?? 0) + (orderStatusCounts.paid ?? 0)} {locale === "vi" ? "đã phục vụ" : "serviert"}</i>}
            <ArrowRight size={17} className={orderHistoryOpen ? "open" : ""} />
          </span>
        </button>
        {orderHistoryOpen && <div className="guest-order-status-body">
          {!orderHistoryReady ? <div className="guest-order-status-empty"><Clock3 size={20} />{locale === "vi" ? "Đang đồng bộ với bếp…" : "Wird mit der Küche synchronisiert…"}</div> : guestOrderItems.length === 0 ? <div className="guest-order-status-empty"><ShoppingBag size={20} />{locale === "vi" ? "Sau khi gửi đơn, món và trạng thái sẽ xuất hiện tại đây." : "Nach dem Senden erscheinen Ihre Gerichte und deren Status hier."}</div> : guestOrderItems.map(item => {
            const meta = orderStatusMeta(item.status);
            return <article className={`guest-order-status-item ${meta.className}`} key={item.id}>
              <span className="guest-order-item-qty">{item.quantity}×</span>
              <span className="guest-order-item-copy"><b>{locale === "de" ? item.name_de || item.name_vi : item.name_vi}</b>{item.note && <small>{locale === "vi" ? "Ghi chú" : "Hinweis"}: {item.note}</small>}</span>
              <time dateTime={item.submitted_at ?? undefined}>{submittedTime(item.submitted_at)}</time>
              <span className={`guest-order-item-state ${meta.className}`}>{meta.icon}{meta.label}</span>
            </article>;
          })}
        </div>}
      </section>}
      {(tableToken.startsWith("demo") || (guestStateReady && guestState === "open")) && <div className={pushStyles.requestBar}>
        <div className={pushStyles.requestCopy}><span><HandCoins size={18} /></span><div><b>{locale === "vi" ? "Bạn đã dùng bữa xong?" : "Möchten Sie bezahlen?"}</b><small>{locale === "vi" ? "Gọi nhân viên tới bàn để thanh toán" : "Rufen Sie das Personal zum Bezahlen"}</small></div></div>
        <button className={pushStyles.requestButton} onClick={() => setPaymentDialog(true)}><BellRing size={16} />{locale === "vi" ? "Yêu cầu thanh toán" : "Zahlung anfordern"}</button>
      </div>}
      <section className="page-wrap order-page-wrap">
        <header className="order-hero">
          <div className="order-hero-copy">
            <p className="section-kicker">{locale === "vi" ? `Xin chào, bàn ${tableNumber}` : `Willkommen, Tisch ${tableNumber}`}</p>
            <h1 className="page-title">{locale === "vi" ? "Bạn muốn dùng món gì?" : "Was möchten Sie genießen?"}</h1>
            <p>{locale === "vi" ? "Chọn thực đơn phù hợp, tìm món yêu thích và thêm vào giỏ." : "Wählen Sie das passende Menü und legen Sie Ihre Favoriten in den Warenkorb."}</p>
          </div>
          <div className="order-hero-result"><Sparkles size={18} /><span><b>{visible.length}</b>{locale === "vi" ? " món đang hiển thị" : " Gerichte angezeigt"}</span></div>
        </header>

        {isBuffet && buffetGuestTypes.length > 0 && <div className="guest-type-menu order-guest-menu">
          <div className="order-section-head"><span className="order-step">1</span><div><b>{locale === "vi" ? "Chọn thực đơn" : "Menü auswählen"}</b><small>{locale === "vi" ? "Mỗi nhóm khách có danh sách món riêng" : "Jede Gästegruppe hat eine eigene Auswahl"}</small></div></div>
          <div className="order-guest-tabs">{buffetGuestTypes.map((guestType, index) => {
            const guestMenuCount = menu.filter(item => item.buffet_guest_type_ids?.includes(guestType.id)).length;
            const selected = selectedBuffetGuestTypeId === guestType.id;
            return <button key={guestType.id} className={selected ? "active" : ""} onClick={() => { setActiveBuffetGuestTypeId(guestType.id); setActive("all"); }}><span className="order-guest-index">{index + 1}</span><span><b>{locale === "de" ? guestType.name_de || guestType.name_vi : guestType.name_vi}</b><small>{guestMenuCount} {locale === "vi" ? "món" : "Gerichte"}</small></span>{selected && <Check size={16} />}</button>;
          })}</div>
        </div>}

        <div className="order-menu-browser">
          <div className="order-menu-toolbar">
            <div className="order-section-head"><span className="order-step">{isBuffet ? "2" : "1"}</span><div><b>{locale === "vi" ? "Tìm món bạn thích" : "Gericht auswählen"}</b><small>{locale === "vi" ? `${guestTypeMenu.length} món trong thực đơn này` : `${guestTypeMenu.length} Gerichte in diesem Menü`}</small></div></div>
            <label className="menu-search"><Search size={18} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={locale === "vi" ? "Tìm tên hoặc số món…" : "Name oder Nummer suchen…"} />{search && <button type="button" onClick={() => setSearch("")} aria-label={locale === "vi" ? "Xóa tìm kiếm" : "Suche löschen"}><X size={15} /></button>}</label>
          </div>
          <div className="tabs order-category-tabs">
            <button className={`tab ${active === "all" ? "active" : ""}`} onClick={() => setActive("all")}><span>{locale === "vi" ? "Tất cả" : "Alle"}</span><small>{guestTypeMenu.length}</small></button>
            {menuCategories.map((category) => {
              const count = guestTypeMenu.filter(item => item.category_id === category.id).length;
              return <button key={category.id} className={`tab ${active === category.id ? "active" : ""}`} onClick={() => setActive(category.id)}><span>{locale === "de" ? category.name_de ?? category.name : category.name}</span><small>{count}</small></button>;
            })}
          </div>
        </div>

        <div className="food-grid order-food-grid">
          {visible.map((item) => {
            const itemName = locale === "de" ? item.name_de ?? item.name : item.name;
            const itemDescription = locale === "de" ? item.description_de ?? item.description : item.description;
            const category = categories.find(entry => entry.id === item.category_id);
            const categoryName = locale === "de" ? category?.name_de ?? category?.name : category?.name;
            const cartLine = cart.find(line => line.item.id === item.id);
            const code = menuItemCode(item.name);
            return <article className={`food-card order-food-card ${item.image_url ? "has-image" : "no-image"}`} key={item.id}>
              <div className={`food-image ${item.image_url ? "" : "food-image-empty"}`} style={item.image_url ? { backgroundImage: `url("${item.image_url}")` } : undefined}>
                {!item.image_url && <><span className="food-placeholder-code">{code ?? "•"}</span><Utensils size={24} /></>}
                {categoryName && <span className="food-category-badge">{categoryName}</span>}
              </div>
              <div className="food-body">
                <div className="food-copy"><h3>{itemName}</h3>{itemDescription && <p>{itemDescription}</p>}</div>
                <footer className="food-card-footer">
                  <span className={`price ${isBuffet ? item.included_in_buffet !== false ? "buffet-included" : "buffet-extra" : ""}`}>{isBuffet ? item.included_in_buffet !== false ? (locale === "vi" ? "Đã bao gồm" : "Inklusive") : `+${money(item.extra_price ?? 0)}` : money(item.price)}</span>
                  {cartLine ? <div className="food-card-qty-control"><button onClick={() => update(item.id, -1)} aria-label={locale === "vi" ? `Giảm ${itemName}` : `${itemName} reduzieren`}><Minus size={14} /></button><strong>{cartLine.quantity}</strong><button disabled={!canOrder} onClick={() => update(item.id, 1)} aria-label={locale === "vi" ? `Thêm ${itemName}` : `${itemName} hinzufügen`}><Plus size={14} /></button></div> : <button className="order-add-btn" disabled={!canOrder} onClick={() => add(item)} aria-label={locale === "vi" ? `Thêm ${itemName}` : `${itemName} hinzufügen`}><Plus size={16} />{locale === "vi" ? "Thêm" : "Hinzufügen"}</button>}
                </footer>
              </div>
            </article>;
          })}
          {!visible.length && <div className="guest-menu-empty"><Utensils size={26} /><b>{locale === "vi" ? "Không tìm thấy món phù hợp" : "Keine passenden Gerichte gefunden"}</b><span>{locale === "vi" ? "Thử từ khóa khác, đổi danh mục hoặc chọn thực đơn khác." : "Versuchen Sie einen anderen Suchbegriff, eine Kategorie oder ein anderes Menü."}</span></div>}
        </div>
      </section>
      {quantity > 0 && <button className="cart-bar" onClick={() => setDrawer(true)}><span className="cart-bar-summary"><ShoppingBag size={20} /><span><b>{cartQuantityLabel}</b><small>{locale === "vi" ? `${quantity} mục trong giỏ · Đồ uống không tính giới hạn vòng` : `${quantity} Positionen · Getränke zählen nicht zum Rundenlimit`}</small></span></span><strong>{isBuffet && total === 0 ? (locale === "vi" ? "Đã bao gồm" : "Inklusive") : money(total)}</strong><span className="cart-bar-action">{locale === "vi" ? "Xem giỏ" : "Warenkorb"}<ArrowRight size={17} /></span></button>}
      {drawer && (
        <div className="cart-panel" onClick={() => setDrawer(false)}>
          <aside className="cart-drawer" onClick={(event) => event.stopPropagation()}>
            <div className="drawer-head"><h2>{locale === "vi" ? "Giỏ món" : "Warenkorb"}</h2><button className="icon-btn" onClick={() => setDrawer(false)}><X size={18} /></button></div>
            {cart.length === 0 ? <div className="empty-state">{locale === "vi" ? "Giỏ hàng đang trống." : "Ihr Warenkorb ist leer."}</div> : cart.map((line) => (
              <div className="cart-row" key={line.item.id}>
                <div>
                  <h3>{locale === "de" ? line.item.name_de ?? line.item.name : line.item.name}</h3><span className="price">{money(itemPrice(line.item) * line.quantity)}</span>
                  <input className="note-input" placeholder={locale === "vi" ? "Ghi chú món…" : "Hinweis zum Gericht…"} value={line.note} onChange={(e) => setCart((current) => current.map((x) => x.item.id === line.item.id ? { ...x, note: e.target.value } : x))} />
                </div>
                <div className="qty-control"><button onClick={() => update(line.item.id, -1)}><Minus size={13} /></button><strong>{line.quantity}</strong><button onClick={() => update(line.item.id, 1)}><Plus size={13} /></button></div>
              </div>
            ))}
            {cart.length > 0 && <><div className="cart-round-breakdown"><b>{cartQuantityLabel}</b><span>{locale === "vi" ? `Giới hạn vòng chỉ áp dụng cho món ăn: ${countedQuantity}/${roundLimit}` : `Das Rundenlimit gilt nur für Speisen: ${countedQuantity}/${roundLimit}`}</span></div><div className="checkout-summary"><span>{isBuffet ? (locale === "vi" ? "Phụ thu món" : "Artikelzuschläge") : (locale === "vi" ? "Tạm tính" : "Zwischensumme")}</span><strong>{money(total)}</strong></div><button className="primary-btn full" disabled={submitting || !canOrder || countedQuantity > roundLimit} onClick={submitOrder}><Check size={17} />{submitting ? (locale === "vi" ? "Đang gửi…" : "Wird gesendet…") : cooldownSeconds ? `${locale === "vi" ? "Chờ vòng mới" : "Warten"} ${clock(cooldownSeconds)}` : (locale === "vi" ? "Gửi đơn" : "Bestellung senden")}</button></>}
          </aside>
        </div>
      )}
      {paymentDialog && <div className={pushStyles.dialogBackdrop} onClick={() => !requestingPayment && setPaymentDialog(false)}>
        <section className={pushStyles.dialog} role="dialog" aria-modal="true" aria-labelledby="payment-request-title" onClick={event => event.stopPropagation()}>
          <span className={pushStyles.dialogIcon}><HandCoins size={23} /></span>
          <h2 id="payment-request-title">{locale === "vi" ? "Gọi nhân viên thanh toán?" : "Personal zum Bezahlen rufen?"}</h2>
          <p>{locale === "vi" ? "Sau khi xác nhận, bàn sẽ chuyển sang chờ thanh toán và bạn không thể gọi thêm món." : "Nach der Bestätigung wartet der Tisch auf die Zahlung und weitere Bestellungen sind nicht mehr möglich."}</p>
          <div className={pushStyles.dialogActions}><button disabled={requestingPayment} onClick={() => setPaymentDialog(false)}>{locale === "vi" ? "Chưa, quay lại" : "Zurück"}</button><button disabled={requestingPayment} onClick={requestPayment}>{requestingPayment ? (locale === "vi" ? "Đang gửi…" : "Wird gesendet…") : (locale === "vi" ? "Gọi nhân viên" : "Personal rufen")}</button></div>
        </section>
      </div>}
      {toast && <div className="toast">{toast}</div>}
      {!guestStateReady && !tableToken.startsWith("demo") && <div className="guest-session-closed"><div><Utensils size={34} /><h2>{locale === "vi" ? "Đang kiểm tra bàn" : "Tisch wird geprüft"}</h2><p>{locale === "vi" ? "Vui lòng chờ trong giây lát…" : "Bitte einen Moment warten…"}</p></div></div>}
      {guestState === "stale_session" && <div className="guest-session-closed"><div><X size={34} /><h2>{locale === "vi" ? "Phiên gọi món đã thay đổi" : "Die Tischsitzung wurde geändert"}</h2><p>{locale === "vi" ? "Phiên cũ đã kết thúc. Vui lòng quét lại mã QR trên bàn để bắt đầu lượt mới." : "Die vorherige Sitzung ist beendet. Bitte scannen Sie den QR-Code am Tisch erneut."}</p><button className="guest-new-visit" onClick={startNewVisit}>{locale === "vi" ? "Bắt đầu phiên mới" : "Neue Sitzung starten"}</button></div></div>}
      {guestState === "ordering_locked" && <div className="guest-session-closed"><div><Check size={34} /><h2>{locale === "vi" ? "Đã hết thời gian gọi món" : "Bestellzeit beendet"}</h2><p>{locale === "vi" ? "Phiên bàn vẫn giữ nguyên để thanh toán, nhưng không thể gọi thêm món." : "Die Sitzung bleibt zur Zahlung offen, weitere Bestellungen sind gesperrt."}</p><button className="guest-new-visit" onClick={() => setPaymentDialog(true)}>{locale === "vi" ? "Yêu cầu thanh toán" : "Zahlung anfordern"}</button></div></div>}
      {["payment_pending", "paying"].includes(guestState) && <div className="guest-session-closed"><div><BellRing size={34} /><h2>{locale === "vi" ? "Nhân viên đã nhận yêu cầu" : "Zahlungswunsch gesendet"}</h2><p>{locale === "vi" ? "Vui lòng chờ tại bàn. Nhân viên sẽ đến hỗ trợ thanh toán trong ít phút." : "Bitte warten Sie am Tisch. Das Personal kommt in Kürze zum Bezahlen."}</p></div></div>}
      {["cleaning", "paid"].includes(guestState) && <div className="guest-session-closed"><div><Check size={34} /><h2>{locale === "vi" ? "Đã thanh toán" : "Bezahlt"}</h2><p>{guestTableStatus === "available" ? (locale === "vi" ? "Bàn đã sẵn sàng. Bạn có thể bắt đầu một lượt gọi món hoàn toàn mới." : "Der Tisch ist bereit. Sie können eine neue Bestellung beginnen.") : (locale === "vi" ? "Cảm ơn quý khách. Vui lòng chờ nhân viên chuẩn bị lại bàn nếu muốn gọi lượt mới." : "Vielen Dank. Bitte warten Sie, bis der Tisch wieder freigegeben wurde.")}</p>{guestTableStatus === "available" && <button className="guest-new-visit" onClick={startNewVisit}>{locale === "vi" ? "Bắt đầu lượt gọi món mới" : "Neue Bestellung beginnen"}</button>}</div></div>}
    </main>
  );
}
