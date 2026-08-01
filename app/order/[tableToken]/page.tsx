"use client";

import Link from "next/link";
import { use, useEffect, useMemo, useState } from "react";
import { Check, Minus, Plus, Search, ShoppingBag, Utensils, X } from "lucide-react";
import { demoCategories, demoMenu } from "@/lib/demo-data";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Category, MenuItem } from "@/lib/types";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";

type CartLine = { item: MenuItem; quantity: number; note: string };
type GuestOrderState = "available" | "open" | "payment_pending" | "paying" | "cleaning" | "paid" | "invalid";
const money = (value: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value / 100);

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
  const [guestTableStatus, setGuestTableStatus] = useState("available");

  useEffect(() => {
    if (!isSupabaseConfigured || tableToken.startsWith("demo")) return;
    let active = true;
    const refreshState = async () => {
      const guestToken = window.localStorage.getItem("humami-guest-token");
      const { data } = await supabase.rpc("get_guest_qr_state", {
        p_table_token: tableToken,
        p_guest_token: guestToken,
      });
      if (!active || !data) return;
      const nextState = (data as { state?: GuestOrderState }).state ?? "available";
      setGuestTableStatus((data as { table_status?: string }).table_status ?? "available");
      setGuestState(nextState);
      if (["payment_pending", "paying", "cleaning", "paid"].includes(nextState)) {
        setCart([]);
        setDrawer(false);
      }
    };
    void refreshState();
    const timer = window.setInterval(refreshState, 3000);
    const onFocus = () => void refreshState();
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [tableToken]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    Promise.all([
      supabase.from("categories").select("*").order("sort_order"),
      supabase.from("menu_items").select("*").eq("is_available", true).order("name"),
    ]).then(([cat, items]) => {
      if (cat.data?.length) setCategories(cat.data);
      if (items.data?.length) setMenu(items.data);
    });
  }, []);

  const visible = menu.filter((item) => {
    const inCategory = active === "all" || item.category_id === active;
    const query = search.trim().toLocaleLowerCase(locale);
    return inCategory && (!query || item.name.toLocaleLowerCase(locale).includes(query) || item.name_de?.toLocaleLowerCase(locale).includes(query));
  });
  const quantity = cart.reduce((sum, line) => sum + line.quantity, 0);
  const total = cart.reduce((sum, line) => sum + line.item.price * line.quantity, 0);

  function add(item: MenuItem) {
    if (["payment_pending", "paying", "cleaning", "paid"].includes(guestState)) return;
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
    setCart((current) => current
      .map((line) => line.item.id === id ? { ...line, quantity: line.quantity + delta } : line)
      .filter((line) => line.quantity > 0));
  }

  function startNewVisit() {
    window.localStorage.setItem("humami-guest-token", crypto.randomUUID());
    window.localStorage.removeItem(`humami-pending-order:${tableToken}`);
    setCart([]);
    setDrawer(false);
    setToast("");
    setGuestState("available");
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
        const { error } = await supabase.rpc("place_guest_qr_order", {
          p_table_token: tableToken,
          p_guest_token: guestToken,
          p_idempotency_key: requestId,
          p_items: cart.map((line) => ({
            menu_item_id: line.item.id,
            quantity: line.quantity,
            note: line.note.trim() || null,
          })),
        });
        if (error) throw error;
        window.localStorage.removeItem(requestStorageKey);
        setGuestState("open");
      }
      setCart([]);
      setDrawer(false);
      setToast("Bếp đã nhận đơn của bạn");
      setTimeout(() => setToast(""), 3000);
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Chưa thể gửi đơn");
    } finally {
      setSubmitting(false);
    }
  }

  const tableNumber = useMemo(() => tableToken.match(/\d+/)?.[0] ?? "01", [tableToken]);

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
      <section className="page-wrap">
        <p className="section-kicker">{locale === "vi" ? `Xin chào, bàn ${tableNumber}` : `Willkommen, Tisch ${tableNumber}`}</p>
        <h1 className="page-title">{locale === "vi" ? <>Hôm nay bạn<br />muốn dùng gì?</> : <>Was möchten Sie<br />heute genießen?</>}</h1>
        <label className="menu-search"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={locale === "vi" ? "Tìm món, số món…" : "Gericht oder Nummer suchen…"} /></label>
        <div className="tabs">
          <button className={`tab ${active === "all" ? "active" : ""}`} onClick={() => setActive("all")}>{locale === "vi" ? "Tất cả" : "Alle"}</button>
          {categories.map((category) => <button key={category.id} className={`tab ${active === category.id ? "active" : ""}`} onClick={() => setActive(category.id)}>{locale === "de" ? category.name_de ?? category.name : category.name}</button>)}
        </div>
        <div className="food-grid">
          {visible.map((item) => (
            <article className="food-card" key={item.id}>
              <div className={`food-image ${item.image_url ? "" : "food-image-empty"}`} style={item.image_url ? { backgroundImage: `url("${item.image_url}")` } : undefined}>{!item.image_url && <Utensils size={28} />}</div>
              <div className="food-body">
                <div><h3>{locale === "de" ? item.name_de ?? item.name : item.name}</h3><p>{locale === "de" ? item.description_de ?? item.description : item.description}</p><span className="price">{money(item.price)}</span></div>
                <button className="round-btn" onClick={() => add(item)} aria-label={`Thêm ${item.name}`}><Plus size={18} /></button>
              </div>
            </article>
          ))}
        </div>
      </section>
      {quantity > 0 && <button className="cart-bar" onClick={() => setDrawer(true)}><span>{quantity} {locale === "vi" ? "món" : "Artikel"}</span><strong>{money(total)}</strong><span>{locale === "vi" ? "Xem giỏ" : "Warenkorb"} →</span></button>}
      {drawer && (
        <div className="cart-panel" onClick={() => setDrawer(false)}>
          <aside className="cart-drawer" onClick={(event) => event.stopPropagation()}>
            <div className="drawer-head"><h2>{locale === "vi" ? "Giỏ món" : "Warenkorb"}</h2><button className="icon-btn" onClick={() => setDrawer(false)}><X size={18} /></button></div>
            {cart.length === 0 ? <div className="empty-state">{locale === "vi" ? "Giỏ hàng đang trống." : "Ihr Warenkorb ist leer."}</div> : cart.map((line) => (
              <div className="cart-row" key={line.item.id}>
                <div>
                  <h3>{line.item.name}</h3><span className="price">{money(line.item.price * line.quantity)}</span>
                  <input className="note-input" placeholder={locale === "vi" ? "Ghi chú món…" : "Hinweis zum Gericht…"} value={line.note} onChange={(e) => setCart((current) => current.map((x) => x.item.id === line.item.id ? { ...x, note: e.target.value } : x))} />
                </div>
                <div className="qty-control"><button onClick={() => update(line.item.id, -1)}><Minus size={13} /></button><strong>{line.quantity}</strong><button onClick={() => update(line.item.id, 1)}><Plus size={13} /></button></div>
              </div>
            ))}
            {cart.length > 0 && <><div className="checkout-summary"><span>{locale === "vi" ? "Tạm tính" : "Zwischensumme"}</span><strong>{money(total)}</strong></div><button className="primary-btn full" disabled={submitting} onClick={submitOrder}><Check size={17} />{submitting ? (locale === "vi" ? "Đang gửi…" : "Wird gesendet…") : (locale === "vi" ? "Gửi đơn" : "Bestellung senden")}</button></>}
          </aside>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
      {["payment_pending", "paying"].includes(guestState) && <div className="guest-session-closed"><div><Check size={34} /><h2>{locale === "vi" ? "Đang thanh toán" : "Zahlung läuft"}</h2><p>{locale === "vi" ? "Bàn đang được thanh toán. Bạn không thể gọi thêm món." : "Der Tisch wird gerade bezahlt. Weitere Bestellungen sind gesperrt."}</p></div></div>}
      {["cleaning", "paid"].includes(guestState) && <div className="guest-session-closed"><div><Check size={34} /><h2>{locale === "vi" ? "Đã thanh toán" : "Bezahlt"}</h2><p>{guestTableStatus === "available" ? (locale === "vi" ? "Bàn đã sẵn sàng. Bạn có thể bắt đầu một lượt gọi món hoàn toàn mới." : "Der Tisch ist bereit. Sie können eine neue Bestellung beginnen.") : (locale === "vi" ? "Cảm ơn quý khách. Vui lòng chờ nhân viên chuẩn bị lại bàn nếu muốn gọi lượt mới." : "Vielen Dank. Bitte warten Sie, bis der Tisch wieder freigegeben wurde.")}</p>{guestTableStatus === "available" && <button className="guest-new-visit" onClick={startNewVisit}>{locale === "vi" ? "Bắt đầu lượt gọi món mới" : "Neue Bestellung beginnen"}</button>}</div></div>}
    </main>
  );
}
