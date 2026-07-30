"use client";

import Link from "next/link";
import { use, useEffect, useMemo, useState } from "react";
import { Check, Minus, Plus, ShoppingBag, X } from "lucide-react";
import { demoCategories, demoMenu } from "@/lib/demo-data";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Category, MenuItem } from "@/lib/types";

type CartLine = { item: MenuItem; quantity: number; note: string };
const money = (value: number) => new Intl.NumberFormat("vi-VN").format(value) + "đ";

export default function OrderPage({ params }: { params: Promise<{ tableToken: string }> }) {
  const { tableToken } = use(params);
  const [categories, setCategories] = useState<Category[]>(demoCategories);
  const [menu, setMenu] = useState<MenuItem[]>(demoMenu);
  const [active, setActive] = useState("all");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [drawer, setDrawer] = useState(false);
  const [toast, setToast] = useState("");
  const [submitting, setSubmitting] = useState(false);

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

  const visible = active === "all" ? menu : menu.filter((item) => item.category_id === active);
  const quantity = cart.reduce((sum, line) => sum + line.quantity, 0);
  const total = cart.reduce((sum, line) => sum + line.item.price * line.quantity, 0);

  function add(item: MenuItem) {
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

  async function submitOrder() {
    setSubmitting(true);
    try {
      if (isSupabaseConfigured && !tableToken.startsWith("demo")) {
        const { data: table, error: tableError } = await supabase.from("restaurant_tables").select("id").eq("qr_token", tableToken).single();
        if (tableError || !table) throw new Error("Không tìm thấy bàn");
        const current = await supabase.auth.getUser();
        let customerToken = current.data.user?.id;
        if (!customerToken) {
          const anonymous = await supabase.auth.signInAnonymously();
          customerToken = anonymous.data.user?.id;
        }
        if (!customerToken) throw new Error("Không thể khởi tạo phiên khách");
        let { data: session } = await supabase.from("dining_sessions").select("id").eq("table_id", table.id).is("closed_at", null).maybeSingle();
        if (!session) {
          const created = await supabase.from("dining_sessions").insert({ table_id: table.id, customer_token: customerToken }).select("id").single();
          if (created.error) throw created.error;
          session = created.data;
        }
        const createdOrder = await supabase.from("orders").insert({ session_id: session.id, table_id: table.id, status: "pending", customer_token: customerToken }).select("id").single();
        if (createdOrder.error) throw createdOrder.error;
        const lines = cart.map((line) => ({ order_id: createdOrder.data.id, menu_item_id: line.item.id, quantity: line.quantity, note: line.note || null, unit_price: line.item.price, status: "pending" }));
        const inserted = await supabase.from("order_items").insert(lines);
        if (inserted.error) throw inserted.error;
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
        <Link className="brand" href="/">MỘC<span>●</span></Link>
        <div className="nav-actions">
          <span className="status-pill">Bàn {tableNumber}</span>
          <button className="icon-btn" onClick={() => setDrawer(true)} aria-label="Mở giỏ hàng">
            <ShoppingBag size={18} /><span className="badge">{quantity}</span>
          </button>
        </div>
      </nav>
      <section className="page-wrap">
        <p className="section-kicker">Xin chào, bàn {tableNumber}</p>
        <h1 className="page-title">Hôm nay bạn<br />muốn dùng gì?</h1>
        <div className="tabs">
          <button className={`tab ${active === "all" ? "active" : ""}`} onClick={() => setActive("all")}>Tất cả</button>
          {categories.map((category) => <button key={category.id} className={`tab ${active === category.id ? "active" : ""}`} onClick={() => setActive(category.id)}>{category.name}</button>)}
        </div>
        <div className="food-grid">
          {visible.map((item) => (
            <article className="food-card" key={item.id}>
              <div className="food-image" style={{ backgroundImage: `url("${item.image_url}")` }} />
              <div className="food-body">
                <div><h3>{item.name}</h3><p>{item.description}</p><span className="price">{money(item.price)}</span></div>
                <button className="round-btn" onClick={() => add(item)} aria-label={`Thêm ${item.name}`}><Plus size={18} /></button>
              </div>
            </article>
          ))}
        </div>
      </section>
      {quantity > 0 && <button className="cart-bar" onClick={() => setDrawer(true)}><span>{quantity} món</span><strong>{money(total)}</strong><span>Xem giỏ →</span></button>}
      {drawer && (
        <div className="cart-panel" onClick={() => setDrawer(false)}>
          <aside className="cart-drawer" onClick={(event) => event.stopPropagation()}>
            <div className="drawer-head"><h2>Giỏ món</h2><button className="icon-btn" onClick={() => setDrawer(false)}><X size={18} /></button></div>
            {cart.length === 0 ? <div className="empty-state">Giỏ hàng đang trống.</div> : cart.map((line) => (
              <div className="cart-row" key={line.item.id}>
                <div>
                  <h3>{line.item.name}</h3><span className="price">{money(line.item.price * line.quantity)}</span>
                  <input className="note-input" placeholder="Ghi chú cho bếp…" value={line.note} onChange={(e) => setCart((current) => current.map((x) => x.item.id === line.item.id ? { ...x, note: e.target.value } : x))} />
                </div>
                <div className="qty-control"><button onClick={() => update(line.item.id, -1)}><Minus size={13} /></button><strong>{line.quantity}</strong><button onClick={() => update(line.item.id, 1)}><Plus size={13} /></button></div>
              </div>
            ))}
            {cart.length > 0 && <><div className="checkout-summary"><span>Tạm tính</span><strong>{money(total)}</strong></div><button className="primary-btn full" disabled={submitting} onClick={submitOrder}><Check size={17} />{submitting ? "Đang gửi…" : "Gửi đơn đến bếp"}</button></>}
          </aside>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}
