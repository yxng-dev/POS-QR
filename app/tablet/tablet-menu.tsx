"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BellRing, ChefHat, CircleCheckBig, ClipboardList, Clock3, FileX2, HandCoins, Menu, Minus, Plus, RefreshCw, Search, ShoppingBag, Trash2, Utensils, X } from "lucide-react";
import { demoCategories, demoMenu } from "@/lib/demo-data";
import { tabletClient as supabase, tabletPendingOrderStorageKey } from "@/lib/tablet-client";
import type { BuffetGuestType, Category, MenuItem } from "@/lib/types";
import { useI18n } from "@/lib/i18n";
import { RESTAURANT_TIME_ZONE } from "@/lib/restaurant-time";
import { LanguagePlugin } from "@/components/language-plugin";
import styles from "./guest-menu.module.css";
import { GuestDialog } from "./guest-dialog";
import { GuestCountdown } from "./guest-countdown";
import { MenuImage } from "@/components/menu-image";

type CartLine = { item: MenuItem; quantity: number; note: string };
type GuestOrderState = "available" | "not_open" | "open" | "ordering_locked" | "payment_pending" | "paying" | "cleaning" | "paid" | "invalid";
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

export function TabletMenu({ deviceToken }: { deviceToken: string }) {
  const demo = deviceToken === "demo";
  const bindingRef = useRef<BoundSession | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const { locale } = useI18n();
  const [categories, setCategories] = useState<Category[]>(demo ? demoCategories : []);
  const [menu, setMenu] = useState<MenuItem[]>(demo ? demoMenu.map(item => ({ ...item, item_type: item.category_id === "cat-drink" ? "DRINK" : "FOOD" })) : []);
  const [catalogReady, setCatalogReady] = useState(demo);
  const [catalogError, setCatalogError] = useState(false);
  const [catalogRefreshKey, setCatalogRefreshKey] = useState(0);
  const [active, setActive] = useState("all");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [drawer, setDrawer] = useState(false);
  const [screen, setScreen] = useState<"search" | "history" | "categories" | null>(null);
  const [foodFilter, setFoodFilter] = useState<"all" | "food" | "drink">("all");
  const [staffDialog, setStaffDialog] = useState(false);
  const [staffMessage, setStaffMessage] = useState("");
  const [staffError, setStaffError] = useState("");
  const [requestingStaff, setRequestingStaff] = useState(false);
  const [toast, setToast] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [guestState, setGuestState] = useState<GuestOrderState>("available");
  const [guestStateReady, setGuestStateReady] = useState(false);
  const [guestCount, setGuestCount] = useState(0);
  const [isBuffet, setIsBuffet] = useState(false);
  const [buffetTimeSlotName, setBuffetTimeSlotName] = useState<string | null>(null);
  const [buffetTimeSlotNameDe, setBuffetTimeSlotNameDe] = useState<string | null>(null);
  const [buffetTimeSlotId, setBuffetTimeSlotId] = useState<string | null>(null);
  const [buffetGuests, setBuffetGuests] = useState<BuffetGuestSummary[]>([]);
  const [buffetGuestTypes, setBuffetGuestTypes] = useState<BuffetGuestType[]>([]);
  const [activeBuffetGuestTypeId, setActiveBuffetGuestTypeId] = useState("");
  const [guestTableNumber, setGuestTableNumber] = useState<string | null>(null);
  const [roundLimit, setRoundLimit] = useState(0);
  const [nextRoundAt, setNextRoundAt] = useState<number | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [boundSession, setBoundSession] = useState<BoundSession | null>(demo ? { id: "demo", nonce: "demo" } : null);
  const [paymentDialog, setPaymentDialog] = useState(false);
  const [requestingPayment, setRequestingPayment] = useState(false);
  const [guestOrderItems, setGuestOrderItems] = useState<GuestOrderItem[]>(demo ? demoGuestOrderItems : []);
  const [orderHistoryReady, setOrderHistoryReady] = useState(demo);
  const [historyError, setHistoryError] = useState(false);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  useEffect(() => {
    if (demo) return;
    let active = true;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retryMs = 10_000;
    const controller = new AbortController();
    const refreshState = async () => {
      if (inFlight || !active || document.visibilityState !== "visible") return;
      clearTimeout(timer);
      inFlight = true;
      try {
        const { data, error } = await supabase.rpc("tablet_operation", { p_device_token: deviceToken, p_action: "state" }).abortSignal(controller.signal);
        if (!active) return;
        if (error || !data) {
          retryMs = Math.min(retryMs * 2, 60_000);
          setUnauthorized(error?.message?.includes("TABLET_NOT_AUTHORIZED") ?? false);
          if (error?.message?.includes("TABLET_NOT_AUTHORIZED")) {
            bindingRef.current = null;
            setBoundSession(null);
            setCart([]);
            setGuestOrderItems([]);
            setDrawer(false);
            setScreen(null);
            setStaffDialog(false);
            setPaymentDialog(false);
          }
          setGuestState("invalid");
          setGuestStateReady(true);
          return;
        }
        retryMs = 10_000;
        setUnauthorized(false);
        const state = data as { state?: GuestOrderState; table_status?: string; table_number?: string; guest_count?: number; round_item_limit?: number; next_round_at?: string; expires_at?: string; server_time?: string; session_id?: string; session_nonce?: string; is_buffet?: boolean; buffet_time_slot_id?: string; buffet_time_slot_name?: string; buffet_time_slot_name_de?: string; buffet_guests?: BuffetGuestSummary[]; items?: GuestOrderItem[] };
        const nextBinding = state.session_id && state.session_nonce ? { id: state.session_id, nonce: state.session_nonce } : null;
        if (bindingRef.current?.id !== nextBinding?.id || bindingRef.current?.nonce !== nextBinding?.nonce) {
          setCart([]);
          setDrawer(false);
          setScreen(null);
          setStaffDialog(false);
          setPaymentDialog(false);
          setStaffMessage("");
          setToast("");
          setActive("all");
          setFoodFilter("all");
          setSearch("");
          setActiveBuffetGuestTypeId("");
          try { sessionStorage.removeItem(tabletPendingOrderStorageKey); } catch { /* no persisted retry available */ }
        }
        bindingRef.current = nextBinding;
        setBoundSession(nextBinding);
        setGuestOrderItems(state.items ?? []);
        setOrderHistoryReady(true);
        setHistoryError(false);
        setGuestTableNumber(state.table_number ?? null);
        setGuestCount(state.guest_count ?? 0);
        setIsBuffet(state.is_buffet === true);
        setBuffetTimeSlotName(state.buffet_time_slot_name ?? null);
        setBuffetTimeSlotNameDe(state.buffet_time_slot_name_de ?? null);
        setBuffetTimeSlotId(state.buffet_time_slot_id ?? null);
        setBuffetGuests(state.buffet_guests ?? []);
        setRoundLimit(state.round_item_limit ?? 0);
        setNextRoundAt(state.next_round_at ? Date.parse(state.next_round_at) : null);
        setExpiresAt(state.expires_at ? Date.parse(state.expires_at) : null);
        const serverNow = state.server_time ? Date.parse(state.server_time) : Date.now();
        if (Number.isFinite(serverNow)) { setServerOffsetMs(serverNow - Date.now()); setNow(serverNow); }
        const nextState = state.state ?? "not_open";
        setGuestState(nextState);
        setGuestStateReady(true);
        if (["payment_pending", "paying", "cleaning", "paid", "not_open"].includes(nextState)) {
          setCart([]);
          setDrawer(false);
        }
      } catch {
        retryMs = Math.min(retryMs * 2, 60_000);
        if (active) { setGuestState("invalid"); setHistoryError(true); setGuestStateReady(true); }
      } finally {
        inFlight = false;
        if (active && document.visibilityState === "visible") timer = setTimeout(refreshState, retryMs);
      }
    };
    void refreshState();
    const onFocus = () => void refreshState();
    const onVisibility = () => {
      clearTimeout(timer);
      if (document.visibilityState === "visible") void refreshState();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onFocus);
    window.addEventListener("online", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false; controller.abort(); clearTimeout(timer);
      window.removeEventListener("focus", onFocus); window.removeEventListener("pageshow", onFocus);
      window.removeEventListener("online", onFocus); document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [deviceToken, demo, historyRefreshKey]);

  useEffect(() => {
    // Only invalidate ordering controls at a deadline. The visible clock ticks
    // in its own component so the catalog does not render every second.
    const boundary = [nextRoundAt, expiresAt].filter((value): value is number => value !== null && value > now).sort((a, b) => a - b)[0];
    if (!boundary) return;
    const timer = window.setTimeout(() => setNow(Date.now() + serverOffsetMs), Math.max(0, boundary - Date.now() - serverOffsetMs) + 25);
    return () => window.clearTimeout(timer);
  }, [serverOffsetMs, nextRoundAt, expiresAt, now]);

  useEffect(() => {
    if (demo) return;
    let active = true;
    fetch("/api/menu").then(response => {
      if (!response.ok) throw new Error("Menu unavailable");
      return response.json();
    }).then(data => {
      if (!Array.isArray(data?.categories) || !Array.isArray(data?.menu)) throw new Error("Invalid menu");
      if (!active) return;
      setCategories(data.categories);
      setMenu(data.menu);
      setBuffetGuestTypes(data.buffetGuestTypes ?? []);
      setCatalogError(false);
    }).catch(() => { if (active) setCatalogError(true); })
      .finally(() => { if (active) setCatalogReady(true); });
    return () => { active = false; };
  }, [demo, catalogRefreshKey]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const selectedBuffetGuestTypeId = buffetGuestTypes.some(guestType => guestType.id === activeBuffetGuestTypeId)
    ? activeBuffetGuestTypeId
    : buffetGuestTypes[0]?.id ?? "";
  const guestTypeMenu = useMemo(() => menu.filter(item => item.is_available
    && (!isBuffet || item.buffet_availability !== "DINNER" || buffetTimeSlotId === "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4")
    && (!isBuffet || !selectedBuffetGuestTypeId || item.buffet_guest_type_ids?.includes(selectedBuffetGuestTypeId))), [menu, isBuffet, buffetTimeSlotId, selectedBuffetGuestTypeId]);
  const menuCategories = useMemo(() => {
    const ids = new Set(guestTypeMenu.map(item => item.category_id));
    return categories.filter(category => ids.has(category.id));
  }, [categories, guestTypeMenu]);
  const visible = useMemo(() => {
    const normalize = (value: string) => value.toLocaleLowerCase(locale).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
    const query = screen === "search" ? normalize(search.trim()) : "";
    return guestTypeMenu.filter((item) => {
      const inCategory = screen === "search" || active === "all" || item.category_id === active;
      const inType = screen === "search" || foodFilter === "all" || (foodFilter === "drink" ? item.item_type === "DRINK" : item.item_type !== "DRINK");
      return inCategory && inType && (!query || normalize(item.name).includes(query) || normalize(item.name_de ?? "").includes(query));
    });
  }, [guestTypeMenu, locale, screen, search, active, foodFilter]);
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
  const canOrder = !submitting && (demo ? !["payment_pending", "paying", "paid", "cleaning"].includes(guestState) : guestStateReady && guestState === "open" && cooldownSeconds === 0 && remainingSeconds > 0);
  const clock = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
  const isCurrentSession = () => demo || (Boolean(boundSession) && bindingRef.current?.id === boundSession?.id && bindingRef.current?.nonce === boundSession?.nonce);

  function add(item: MenuItem) {
    if (!canOrder) { setToast(cooldownSeconds ? (locale === "vi" ? `Vòng tiếp theo sau ${clock(cooldownSeconds)}` : `Nächste Runde in ${clock(cooldownSeconds)}`) : locale === "vi" ? "Hiện chưa thể gọi món" : "Bestellungen sind derzeit nicht möglich"); return; }
    if (item.item_type !== "DRINK" && roundLimit && countedQuantity >= roundLimit) { setToast(locale === "vi" ? `Đã đủ ${roundLimit} món ăn. Đồ uống không tính vào giới hạn vòng.` : `${roundLimit} Speisen erreicht. Getränke zählen nicht zum Rundenlimit.`); return; }
    setCart((current) => {
      const found = current.find((line) => line.item.id === item.id);
      return found
        ? current.map((line) => line.item.id === item.id ? { ...line, quantity: line.quantity + 1 } : line)
        : [...current, { item, quantity: 1, note: "" }];
    });
    setToast(locale === "vi" ? `Đã thêm ${item.name}` : `${item.name_de || item.name} hinzugefügt`);
  }

  function update(id: string, delta: number) {
    if (submitting || (delta > 0 && !canOrder)) return;
    const line = cart.find(entry => entry.item.id === id);
    if (delta > 0 && line?.item.item_type !== "DRINK" && roundLimit && countedQuantity >= roundLimit) { setToast(locale === "vi" ? `Đã đủ ${roundLimit} món ăn. Đồ uống không tính vào giới hạn vòng.` : `${roundLimit} Speisen erreicht. Getränke zählen nicht zum Rundenlimit.`); return; }
    setCart((current) => current
      .map((line) => line.item.id === id ? { ...line, quantity: line.quantity + delta } : line)
      .filter((line) => line.quantity > 0));
  }

  async function submitOrder() {
    if (!canOrder || !cart.length || (roundLimit > 0 && countedQuantity > roundLimit)) return;
    setSubmitting(true);
    try {
      if (!demo) {
        if (!boundSession) throw new Error(locale === "vi" ? "Tablet chưa có phiên bàn." : "Das Tablet hat keine aktive Tischsitzung.");
        const items = cart.map(line => ({ menu_item_id: line.item.id, quantity: line.quantity, note: line.note.trim() || null }));
        const fingerprint = JSON.stringify({ session: boundSession.id, items });
        let saved: { id?: string; fingerprint?: string } = {};
        try { saved = JSON.parse(sessionStorage.getItem(tabletPendingOrderStorageKey) ?? "{}"); } catch { /* generate a fresh request */ }
        const requestId = saved?.fingerprint === fingerprint && saved.id ? saved.id : crypto.randomUUID();
        sessionStorage.setItem(tabletPendingOrderStorageKey, JSON.stringify({ id: requestId, fingerprint }));
        const { error } = await supabase.rpc("tablet_operation", {
          p_device_token: deviceToken, p_action: "order", p_idempotency_key: requestId,
          p_expected_session_id: boundSession.id, p_expected_session_nonce: boundSession.nonce, p_items: items,
        });
        if (error) throw error;
        if (bindingRef.current?.id !== boundSession.id || bindingRef.current?.nonce !== boundSession.nonce) return;
        sessionStorage.removeItem(tabletPendingOrderStorageKey);
        setNextRoundAt(Date.now() + serverOffsetMs + 10 * 60 * 1000);
        setHistoryRefreshKey(current => current + 1);
      }
      if (demo) setGuestOrderItems(current => [...current, ...cart.map(line => ({
        id: crypto.randomUUID(), name_vi: line.item.name, name_de: line.item.name_de ?? null,
        quantity: line.quantity, note: line.note || null, unit_price: itemPrice(line.item), status: "pending" as const, submitted_at: new Date().toISOString(),
      }))]);
      setCart([]);
      setDrawer(false);
      setScreen("history");
      setToast(locale === "vi" ? "Bếp đã nhận đơn của bạn" : "Ihre Bestellung wurde an die Küche gesendet");
    } catch (error) {
      if (!isCurrentSession()) return;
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

  const tableNumber = useMemo(() => guestTableNumber ?? (demo ? "01" : "--"), [guestTableNumber, demo]);
  const orderedQuantity = guestOrderItems.filter(item => item.status !== "cancelled").reduce((sum, item) => sum + item.quantity, 0);
  const orderStatusMeta = (status: GuestOrderItem["status"]) => {
    if (status === "cooking") return { label: locale === "vi" ? "Đang chế biến" : "In Zubereitung", className: "cooking", icon: <ChefHat size={14} /> };
    if (status === "ready") return { label: locale === "vi" ? "Sẵn sàng" : "Abholbereit", className: "ready", icon: <BellRing size={14} /> };
    if (["served", "paid"].includes(status)) return { label: locale === "vi" ? "Đã phục vụ" : "Serviert", className: "served", icon: <CircleCheckBig size={14} /> };
    if (status === "cancelled") return { label: locale === "vi" ? "Đã hủy" : "Storniert", className: "cancelled", icon: <X size={14} /> };
    return { label: locale === "vi" ? "Bếp đã nhận" : "Angenommen", className: "pending", icon: <Clock3 size={14} /> };
  };
  const submittedTime = (value: string | null) => value
    ? new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "de-DE", { hour: "2-digit", minute: "2-digit", timeZone: RESTAURANT_TIME_ZONE }).format(new Date(value))
    : "--:--";

  if (guestStateReady && guestState === "not_open") {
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
          <small><span aria-hidden="true" />{locale === "vi" ? "Trang sẽ tự động cập nhật khi bàn được mở." : "Die Seite aktualisiert sich automatisch, sobald der Tisch geöffnet wurde."}</small>
        </section>
      </main>
    );
  }

  async function requestPayment() {
    if (requestingPayment) return;
    if (demo) {
      setPaymentDialog(false);
      setCart([]);
      setDrawer(false);
      setGuestState("payment_pending");
      return;
    }
    if (!boundSession) {
      setToast(locale === "vi" ? "Phiên bàn chưa được xác nhận. Vui lòng tải lại trang." : "Die Tischsitzung ist noch nicht bestätigt.");
      return;
    }
    setRequestingPayment(true);
    try {
      const response = await fetch("/api/tablet/payment-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceToken,
          expectedSessionId: boundSession.id,
          expectedSessionNonce: boundSession.nonce,
        }),
      });
      const result = await response.json();
      if (!isCurrentSession()) return;
      if (!response.ok) throw new Error(result.error || (locale === "vi" ? "Không thể gửi yêu cầu thanh toán" : "Zahlungsanfrage konnte nicht gesendet werden"));
      setPaymentDialog(false);
      setCart([]);
      setDrawer(false);
      setGuestState("payment_pending");
    } catch (requestError) {
      if (!isCurrentSession()) return;
      setToast(requestError instanceof Error ? requestError.message : (locale === "vi" ? "Không thể gửi yêu cầu thanh toán" : "Zahlungsanfrage konnte nicht gesendet werden"));
    } finally {
      setRequestingPayment(false);
    }
  }

  const tr = (vi: string, de: string) => locale === "vi" ? vi : de;
  const itemName = (item: MenuItem) => locale === "de" ? item.name_de || item.name : item.name;
  const nameOfCategory = (category: Category) => locale === "de" ? category.name_de || category.name : category.name;
  const canRequestService = Boolean(boundSession) && (demo || ["open", "ordering_locked", "payment_pending", "paying"].includes(guestState));
  const closePanel = () => { setScreen(null); setSearch(""); };
  const closeCart = () => { if (!submitting) setDrawer(false); };
  const openCart = () => { closePanel(); setDrawer(true); };

  async function requestStaff() {
    if (!canRequestService || requestingStaff) return;
    setRequestingStaff(true);
    setStaffError("");
    try {
      if (!demo) {
        const { error } = await supabase.rpc("tablet_operation", {
          p_device_token: deviceToken, p_action: "service",
          p_expected_session_id: boundSession!.id,
          p_expected_session_nonce: boundSession!.nonce,
          p_message: staffMessage.trim(),
        });
        if (error) throw new Error(error.message);
      }
      if (!isCurrentSession()) return;
      setStaffDialog(false);
      setStaffMessage("");
      setToast(tr("Đã gửi yêu cầu tới nhân viên.", "Ihre Anfrage wurde an das Personal gesendet."));
    } catch (error) {
      if (!isCurrentSession()) return;
      setStaffError(error instanceof Error && error.message.includes("RATE_LIMITED")
        ? tr("Vui lòng chờ 60 giây trước khi gửi yêu cầu tiếp theo.", "Bitte warten Sie 60 Sekunden vor der nächsten Anfrage.")
        : tr("Chưa gửi được yêu cầu. Vui lòng thử lại hoặc liên hệ trực tiếp nhân viên.", "Anfrage nicht gesendet. Bitte erneut versuchen oder das Personal direkt ansprechen."));
    } finally {
      setRequestingStaff(false);
    }
  }

  const thumbnail = (item: MenuItem) => <div className={styles.thumbnail} aria-hidden="true">
    {item.image_url ? <MenuImage src={item.image_url} /> : <><Utensils size={23} />{menuItemCode(item.name) && <b>{menuItemCode(item.name)}</b>}</>}
  </div>;
  const quantityControl = (item: MenuItem, amount: number) => <div className={styles.quantity}>
    <button disabled={submitting} onClick={() => update(item.id, -1)} aria-label={tr(`Giảm ${itemName(item)}`, `${itemName(item)} reduzieren`)}><Minus /></button>
    <strong>{amount}</strong>
    <button disabled={!canOrder} onClick={() => update(item.id, 1)} aria-label={tr(`Thêm ${itemName(item)}`, `${itemName(item)} hinzufügen`)}><Plus /></button>
  </div>;
  const renderItems = (items: MenuItem[]) => <div className={styles.itemList}>{items.map(item => {
    const line = cart.find(entry => entry.item.id === item.id);
    return <article className={styles.item} key={item.id}>
      {thumbnail(item)}
      <div className={styles.itemBody}>
        <h3>{itemName(item)}</h3>
        <div className={styles.itemBottom}>
          <span className={`${styles.price} ${isBuffet && itemPrice(item) === 0 ? styles.included : ""}`}>
            {isBuffet && itemPrice(item) === 0 ? tr("Đã bao gồm", "Inklusive") : `${isBuffet ? "+" : ""}${money(itemPrice(item))}`}
          </span>
          {line ? quantityControl(item, line.quantity) : <button className={styles.add} disabled={!canOrder} onClick={() => add(item)}
            aria-label={tr(`Thêm ${itemName(item)}`, `${itemName(item)} hinzufügen`)}><Plus /></button>}
        </div>
      </div>
    </article>;
  })}</div>;
  const empty = (kind: "search" | "cart" | "history", message: string, home = false) => <div className={styles.empty}>
    <div className={styles.emptyArtwork}>{kind === "search" ? <Search /> : kind === "cart" ? <ShoppingBag /> : <ClipboardList />}</div>
    <p>{message}</p>
    {home && <button className={styles.primary} onClick={() => { closePanel(); closeCart(); }}>{tr("Về thực đơn", "Zur Speisekarte")}</button>}
  </div>;
  const closeButton = (close: () => void) => <button className={`${styles.iconButton} ${styles.closeButton}`} onClick={close} aria-label={tr("Đóng", "Schließen")}><X /></button>;
  const locked = ["ordering_locked", "payment_pending", "paying", "cleaning", "paid"].includes(guestState);
  const paymentWaiting = ["payment_pending", "paying"].includes(guestState);

  if ((!guestStateReady && !demo) || guestState === "invalid") {
    return <main className={styles.statePage}><section><Utensils size={45} />
      <h1>{unauthorized ? tr("Tablet chưa được cấp quyền", "Tablet nicht autorisiert") : guestState === "invalid" ? tr("Chưa kết nối được với bàn", "Tischverbindung nicht verfügbar") : tr("Đang kiểm tra bàn", "Tisch wird geprüft")}</h1>
      <p>{guestState === "invalid" ? tr("Vui lòng liên hệ nhân viên để được hỗ trợ.", "Bitte wenden Sie sich an das Personal.") : tr("Vui lòng chờ trong giây lát…", "Bitte einen Moment warten…")}</p>
      {guestState === "invalid" && <button className={styles.primary} onClick={() => setHistoryRefreshKey(value => value + 1)}>{tr("Thử lại", "Erneut versuchen")}</button>}
    </section></main>;
  }

  return (
    <main className={styles.shell}>
      <div className={styles.sticky}>
        <header className={styles.header}>
          <button className={styles.iconButton} onClick={() => setScreen("categories")} aria-label={tr("Danh mục và ngôn ngữ", "Kategorien und Sprache")}><Menu size={21} /></button>
          <div className={styles.tableTitle}><b>{tr("Bàn", "Tisch")} {tableNumber}</b><small>HUMAMI</small></div>
          <button className={styles.iconButton} onClick={() => { setSearch(""); setScreen("search"); }} aria-label={tr("Tìm kiếm", "Suchen")}><Search size={21} /></button>
          <button className={styles.iconButton} onClick={() => setScreen("history")} aria-label={tr("Đơn hàng", "Bestellungen")}><ClipboardList size={21} />{orderedQuantity > 0 && <span className={styles.badge}>{orderedQuantity}</span>}</button>
          <button className={styles.iconButton} onClick={openCart} aria-label={tr("Mở giỏ hàng", "Warenkorb öffnen")}><ShoppingBag size={21} />{quantity > 0 && <span className={styles.badge}>{quantity}</span>}</button>
        </header>
        <div className={styles.actions}>
          <button disabled={!canRequestService} onClick={() => { setStaffError(""); setStaffDialog(true); }}><BellRing size={17} />{tr("Gọi nhân viên", "Personal rufen")}</button>
          <button disabled={!canRequestService || paymentWaiting} onClick={() => setPaymentDialog(true)}><HandCoins size={17} />{tr("Gọi thanh toán", "Bezahlen")}</button>
        </div>
        <nav className={styles.filters} aria-label={tr("Loại món", "Speisenart")}>
          {(["all", "food", "drink"] as const).map(type => <button key={type} className={foodFilter === type ? styles.selected : ""} aria-pressed={foodFilter === type}
            onClick={() => { setFoodFilter(type); setActive("all"); }}>
            {type === "all" ? tr("Tất cả", "Alle") : type === "food" ? tr("Món ăn", "Speisen") : tr("Đồ uống", "Getränke")}
          </button>)}
        </nav>
      </div>
      {locked ? <div className={styles.empty}>
        <div className={styles.emptyArtwork}>{paymentWaiting ? <BellRing /> : <CircleCheckBig />}</div>
        <h2>{paymentWaiting ? tr("Đã gửi yêu cầu thanh toán", "Zahlungswunsch gesendet") : guestState === "ordering_locked" ? tr("Đã hết thời gian gọi món", "Bestellzeit beendet") : tr("Đã thanh toán", "Bezahlt")}</h2>
        <p>{paymentWaiting ? tr("Vui lòng chờ tại bàn, nhân viên sẽ đến hỗ trợ.", "Bitte warten Sie am Tisch auf das Personal.") : tr("Cảm ơn quý khách. Bạn có thể xem lại đơn hàng ở phía trên.", "Vielen Dank. Ihre Bestellungen finden Sie oben.")}</p>
        {guestState === "ordering_locked" && <button className={styles.primary} onClick={() => setPaymentDialog(true)}>{tr("Gọi thanh toán", "Bezahlen")}</button>}

      </div> : <>
        {guestCount > 0 && <div className={styles.session}>
          <div className={styles.sessionTop}><span>{guestCount} {tr("khách", "Gäste")}{roundLimit > 0 && <> · {countedQuantity}/{roundLimit} {tr("món/vòng", "Speisen/Runde")}</>}</span><span><Clock3 size={11} style={{ display: "inline" }} /> {cooldownSeconds > 0 ? tr("Vòng mới", "Nächste Runde") : tr("Còn", "Noch")} <GuestCountdown deadline={cooldownSeconds > 0 ? nextRoundAt : expiresAt} serverOffsetMs={serverOffsetMs} hours={cooldownSeconds === 0} /></span></div>
          {isBuffet && <details><summary>{locale === "de" ? buffetTimeSlotNameDe || buffetTimeSlotName : buffetTimeSlotName} · {money(buffetCoverTotal)}</summary>
            <p>{buffetGuests.map(guest => `${guest.quantity} ${locale === "de" ? guest.name_de || guest.name_vi : guest.name_vi} × ${money(guest.unit_price)}`).join(" · ")}<br />{tr("Đồ uống không tính vào giới hạn vòng.", "Getränke zählen nicht zum Rundenlimit.")}</p>
          </details>}
        </div>}
        {isBuffet && buffetGuestTypes.length > 0 && <nav className={styles.guestTypes} aria-label={tr("Thực đơn buffet", "Buffetmenü")}>{buffetGuestTypes.map(guest => <button key={guest.id} className={selectedBuffetGuestTypeId === guest.id ? styles.selected : ""} aria-pressed={selectedBuffetGuestTypeId === guest.id} onClick={() => { setActiveBuffetGuestTypeId(guest.id); setActive("all"); }}>{locale === "de" ? guest.name_de || guest.name_vi : guest.name_vi}</button>)}</nav>}
        <section className={styles.catalog} aria-label={tr("Thực đơn", "Speisekarte")}>
          {menuCategories.map(category => {
            const items = visible.filter(item => item.category_id === category.id);
            return items.length > 0 && <section className={styles.group} key={category.id}><h2>{nameOfCategory(category)}</h2>{renderItems(items)}</section>;
          })}
          {catalogError ? <div className={styles.empty} role="alert"><p>{tr("Chưa tải được thực đơn. Vui lòng thử lại.", "Speisekarte konnte nicht geladen werden. Bitte erneut versuchen.")}</p><button className={styles.primary} onClick={() => setCatalogRefreshKey(value => value + 1)}>{tr("Tải lại thực đơn", "Speisekarte neu laden")}</button></div>
            : !catalogReady ? empty("search", tr("Đang tải thực đơn…", "Speisekarte wird geladen…"))
            : !visible.length && empty("search", tr("Không có món trong danh mục này.", "In dieser Kategorie gibt es keine Gerichte."))}
        </section>
      </>}
      {quantity > 0 && !drawer && screen !== "search" && <div className={styles.cartBar}><button onClick={openCart}><ShoppingBag size={21} /><span>{tr(`Xem giỏ · ${quantity} món`, `Warenkorb · ${quantity} Artikel`)}</span><b>{money(total)}</b><ArrowRight size={18} /></button></div>}

      {screen === "categories" && <GuestDialog titleId="category-title" onClose={closePanel}>
        <header className={styles.panelHead}><span /><h2 id="category-title">{tr("Danh mục", "Kategorien")}</h2>{closeButton(closePanel)}</header>
        <div className={styles.panelBody}>
          <button className={styles.categoryChoice} aria-pressed={active === "all"} onClick={() => { setActive("all"); setFoodFilter("all"); closePanel(); }}>{tr("Tất cả", "Alle")}<small>{guestTypeMenu.length}</small></button>
          {menuCategories.map(category => <button key={category.id} className={styles.categoryChoice} aria-pressed={active === category.id} onClick={() => { setActive(category.id); setFoodFilter("all"); closePanel(); }}>{nameOfCategory(category)}<small>{guestTypeMenu.filter(item => item.category_id === category.id).length}</small></button>)}
          <div className={styles.settings}><span>{tr("Ngôn ngữ", "Sprache")}</span><LanguagePlugin /></div>
        </div>
      </GuestDialog>}

      {screen === "search" && <GuestDialog titleId="search-title" onClose={closePanel}>
        <header className={styles.panelHead}><span /><h2 id="search-title">{tr("Tìm kiếm", "Suchen")}</h2>{closeButton(closePanel)}</header>
        <label className={styles.searchField}><Search size={19} /><input autoFocus value={search} onChange={event => setSearch(event.target.value)} aria-label={tr("Tìm kiếm sản phẩm", "Gerichte suchen")} placeholder={tr("Tìm kiếm sản phẩm", "Gerichte suchen")} />{search && <button className={styles.iconButton} onClick={() => setSearch("")} aria-label={tr("Xóa tìm kiếm", "Suche löschen")}><X size={17} /></button>}</label>
        <div className={styles.panelBody}>{!search.trim() ? empty("search", tr("Vui lòng nhập từ khóa để tìm kiếm", "Bitte geben Sie einen Suchbegriff ein")) : visible.length ? renderItems(visible) : empty("search", tr("Không tìm thấy món phù hợp.", "Keine passenden Gerichte gefunden."))}</div>
        {quantity > 0 && <footer className={styles.cartFooter}><button className={styles.primary} onClick={openCart}>{tr(`Xem giỏ · ${quantity} món`, `Warenkorb · ${quantity} Artikel`)} · {money(total)}</button></footer>}
        {toast && <div className={styles.toast} role="status">{toast}</div>}
      </GuestDialog>}

      {screen === "history" && <GuestDialog titleId="history-title" onClose={closePanel}>
        <header className={styles.panelHead}><button className={styles.iconButton} onClick={() => setHistoryRefreshKey(value => value + 1)} aria-label={tr("Làm mới đơn hàng", "Bestellungen aktualisieren")}><RefreshCw size={19} /></button><h2 id="history-title">{tr("Đơn hàng", "Bestellungen")}</h2>{closeButton(closePanel)}</header>
        <div className={styles.panelBody}>
          {historyError && <p className={styles.error} role="alert">{tr("Chưa cập nhật được đơn hàng. Vui lòng nhấn làm mới.", "Bestellungen konnten nicht aktualisiert werden. Bitte erneut laden.")}</p>}
          {!orderHistoryReady ? empty("history", tr("Đang tải đơn hàng…", "Bestellungen werden geladen…")) : !guestOrderItems.length ? empty("history", tr("Bạn chưa gọi món nào!", "Sie haben noch nichts bestellt!"), true) : <>
            <p className={styles.historySummary}>{orderedQuantity} {tr("món · tự động cập nhật", "Artikel · automatisch aktualisiert")}</p>
            {guestOrderItems.map(item => {
              const meta = orderStatusMeta(item.status);
              return <article key={item.id} className={styles.historyItem}>
                <div className={styles.historyName}><span>{item.quantity}×</span><b>{locale === "de" ? item.name_de || item.name_vi : item.name_vi}</b><span>{money(item.unit_price * item.quantity)}</span></div>
                {item.note && <p>{item.note}</p>}
                <div className={styles.historyStatus}><span className={styles[meta.className]}>{meta.icon}{meta.label}</span><time dateTime={item.submitted_at ?? undefined}>{submittedTime(item.submitted_at)}</time></div>
              </article>;
            })}
          </>}
        </div>
        {toast && <div className={styles.toast} role="status">{toast}</div>}
      </GuestDialog>}

      {drawer && <GuestDialog titleId="cart-title" onClose={closeCart}>
        <header className={styles.panelHead}><button className={styles.iconButton} disabled={submitting || !cart.length} onClick={() => setCart([])} aria-label={tr("Xóa giỏ hàng", "Warenkorb leeren")}><Trash2 size={20} /></button><h2 id="cart-title">{tr("Giỏ hàng", "Warenkorb")}</h2>{closeButton(closeCart)}</header>
        <div className={styles.panelBody}>{!cart.length ? empty("cart", tr("Giỏ hàng đang trống.", "Ihr Warenkorb ist leer."), true) : cart.map(line => <article className={styles.cartLine} key={line.item.id}>
          {thumbnail(line.item)}
          <div><h3>{itemName(line.item)}</h3><span className={styles.price}>{money(itemPrice(line.item) * line.quantity)}</span>
            <input className={styles.note} maxLength={300} disabled={submitting} value={line.note} aria-label={tr(`Ghi chú ${itemName(line.item)}`, `Hinweis für ${itemName(line.item)}`)} placeholder={tr("Ghi chú món…", "Hinweis zum Gericht…")} onChange={event => setCart(current => current.map(entry => entry.item.id === line.item.id ? { ...entry, note: event.target.value } : entry))} />
          </div>
          {quantityControl(line.item, line.quantity)}
        </article>)}</div>
        {cart.length > 0 && <footer className={styles.cartFooter}>
          {roundLimit > 0 && <small>{cartQuantityLabel} · {countedQuantity}/{roundLimit} {tr("món ăn/vòng. Đồ uống không tính giới hạn.", "Speisen/Runde. Getränke ohne Rundenlimit.")}</small>}
          <div className={styles.totals}><b>{tr(`Tổng: ${quantity} món`, `Gesamt: ${quantity} Artikel`)}</b><b>{money(total)}</b></div>
          {isBuffet && <small>{tr("Số tiền trên là phụ thu món; tiền suất buffet tính riêng.", "Dieser Betrag enthält Artikelzuschläge; Buffetpreise werden separat berechnet.")}</small>}
          <button className={styles.primary} disabled={!canOrder || (roundLimit > 0 && countedQuantity > roundLimit)} onClick={submitOrder}>{submitting ? tr("Đang gửi…", "Wird gesendet…") : cooldownSeconds > 0 ? <>{tr("Chờ vòng mới", "Nächste Runde")} <GuestCountdown deadline={nextRoundAt} serverOffsetMs={serverOffsetMs} /></> : tr("Gọi món", "Bestellung senden")}</button>
        </footer>}
        {toast && <div className={styles.toast} role="status">{toast}</div>}
      </GuestDialog>}

      {staffDialog && <GuestDialog titleId="staff-title" compact onClose={() => { if (!requestingStaff) setStaffDialog(false); }}>
        <form className={styles.compactContent} onSubmit={event => { event.preventDefault(); void requestStaff(); }}>
          <h2 id="staff-title">{tr("Gọi nhân viên", "Personal rufen")}</h2>
          <textarea autoFocus maxLength={300} disabled={requestingStaff} value={staffMessage} onChange={event => setStaffMessage(event.target.value)} aria-label={tr("Nội dung yêu cầu", "Ihre Anfrage")} placeholder={tr("Nhập nội dung gửi nhân viên nhà hàng", "Was können wir für Sie tun?")} />
          {staffError && <p className={styles.error} role="alert">{staffError}</p>}
          <button type="submit" className={`${styles.primary} ${styles.send}`} disabled={requestingStaff || !canRequestService}>{requestingStaff ? tr("Đang gửi…", "Wird gesendet…") : tr("Gửi yêu cầu", "Anfrage senden")}</button>
          <button type="button" className={styles.primary} disabled={requestingStaff} onClick={() => setStaffDialog(false)}>{tr("Đóng", "Schließen")}</button>
        </form>
      </GuestDialog>}
      {paymentDialog && <GuestDialog titleId="payment-title" compact onClose={() => { if (!requestingPayment) setPaymentDialog(false); }}>
        <div className={styles.compactContent}><h2 id="payment-title">{tr("Gọi nhân viên thanh toán?", "Personal zum Bezahlen rufen?")}</h2>
          <p>{tr("Sau khi xác nhận, bàn sẽ chuyển sang chờ thanh toán và bạn không thể gọi thêm món.", "Nach der Bestätigung wartet der Tisch auf Zahlung. Weitere Bestellungen sind dann nicht möglich.")}</p>
          <button className={`${styles.primary} ${styles.send}`} disabled={requestingPayment} onClick={requestPayment}>{requestingPayment ? tr("Đang gửi…", "Wird gesendet…") : tr("Xác nhận thanh toán", "Zahlung anfordern")}</button>
          <button className={styles.primary} disabled={requestingPayment} onClick={() => setPaymentDialog(false)}>{tr("Đóng", "Schließen")}</button>
          {toast && <p className={styles.error} role="alert">{toast}</p>}
        </div>
      </GuestDialog>}
      {toast && !drawer && !screen && !staffDialog && !paymentDialog && <div className={styles.toast} role="status">{toast}</div>}
    </main>
  );
}
