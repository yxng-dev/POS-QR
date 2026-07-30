"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRightLeft, Banknote, CircleDollarSign, CreditCard, Grid2X2, LogOut, Menu,
  Minus, Plus, Printer, ReceiptText, Search, Settings, ShoppingCart, Sparkles,
  Split, TrendingUp, UserRound, UsersRound, Utensils, X,
} from "lucide-react";
import Link from "next/link";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useStaffAuth } from "@/lib/use-staff-auth";
import type { Category, MenuItem, OrderStatus } from "@/lib/types";

type TableStatus = "available" | "occupied" | "paying" | "cleaning";
type TableRow = {
  id: string;
  number: string;
  label: string | null;
  capacity: number;
  status: TableStatus;
  sort_order: number;
};
type PosItem = {
  id: string;
  menu_item_id: string;
  quantity: number;
  note: string | null;
  unit_price: number;
  status: OrderStatus;
  menu_item: MenuItem | null;
};
type PosOrder = {
  id: string;
  table_id: string;
  order_number: number;
  status: OrderStatus;
  created_at: string;
  order_items: PosItem[];
};

const money = (value: number) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value / 100);

export default function PosPage() {
  const { locale } = useI18n();
  const { staff, loading: authLoading, signOut } = useStaffAuth(["admin", "kitchen", "waiter", "cashier"]);
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const [tables, setTables] = useState<TableRow[]>([]);
  const [orders, setOrders] = useState<PosOrder[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState("all");
  const [query, setQuery] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [mobileCart, setMobileCart] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "card">("cash");
  const [discount, setDiscount] = useState(0);
  const [cashGiven, setCashGiven] = useState("");
  const [tableAction, setTableAction] = useState<"transfer" | "split" | null>(null);
  const [targetTableId, setTargetTableId] = useState("");
  const [splitItemId, setSplitItemId] = useState("");
  const [splitQuantity, setSplitQuantity] = useState(1);

  const operationRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const catalogRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialTableResolved = useRef(false);

  const selectTable = useCallback((tableId: string) => {
    setSelectedTableId(tableId);
    window.localStorage.setItem("humami-pos-table", tableId);
  }, []);

  const loadOperations = useCallback(async () => {
    const [tableResult, orderResult] = await Promise.all([
      supabase.from("restaurant_tables").select("id,number,label,capacity,status,sort_order").order("sort_order").order("number"),
      supabase.from("orders")
        .select("id,table_id,order_number,status,created_at,order_items(id,menu_item_id,quantity,note,unit_price,status,menu_item:menu_items(id,category_id,name,name_de,price,description,description_de,image_url,is_available,item_type))")
        .not("status", "in", "(paid,cancelled)")
        .order("created_at", { ascending: false }),
    ]);
    const tableRows = (tableResult.data ?? []) as TableRow[];
    const orderRows = (orderResult.data ?? []) as unknown as PosOrder[];
    setTables(tableRows);
    setOrders(orderRows);
    if (!initialTableResolved.current && tableRows.length) {
      initialTableResolved.current = true;
      const storedTableId = window.localStorage.getItem("humami-pos-table");
      const storedTable = tableRows.find(table => table.id === storedTableId);
      const occupiedTable = tableRows.find(table => orderRows.some(order => order.table_id === table.id));
      selectTable((storedTable ?? occupiedTable ?? tableRows[0]).id);
    }
  }, [selectTable]);

  const loadCatalog = useCallback(async () => {
    const [categoryResult, menuResult] = await Promise.all([
      supabase.from("categories").select("*").order("sort_order"),
      supabase.from("menu_items")
        .select("id,source_item_id,category_id,name,name_de,price,description,description_de,image_url,is_available,item_type")
        .eq("is_available", true)
        .order("name"),
    ]);
    setCategories((categoryResult.data ?? []) as Category[]);
    setMenu((menuResult.data ?? []) as MenuItem[]);
  }, []);

  const scheduleOperationsRefresh = useCallback(() => {
    if (operationRefreshTimer.current) clearTimeout(operationRefreshTimer.current);
    operationRefreshTimer.current = setTimeout(loadOperations, 120);
  }, [loadOperations]);

  const scheduleCatalogRefresh = useCallback(() => {
    if (catalogRefreshTimer.current) clearTimeout(catalogRefreshTimer.current);
    catalogRefreshTimer.current = setTimeout(loadCatalog, 180);
  }, [loadCatalog]);

  const refreshOperationsNow = useCallback(async () => {
    if (operationRefreshTimer.current) {
      clearTimeout(operationRefreshTimer.current);
      operationRefreshTimer.current = null;
    }
    await loadOperations();
  }, [loadOperations]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadOperations();
      void loadCatalog();
    });
  }, [loadCatalog, loadOperations]);
  useEffect(() => {
    const channel = supabase.channel("pos-core")
      .on("postgres_changes", { event: "*", schema: "public", table: "restaurant_tables" }, scheduleOperationsRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, scheduleOperationsRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "order_items" }, scheduleOperationsRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "categories" }, scheduleCatalogRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "menu_items" }, scheduleCatalogRefresh)
      .subscribe();
    return () => {
      if (operationRefreshTimer.current) clearTimeout(operationRefreshTimer.current);
      if (catalogRefreshTimer.current) clearTimeout(catalogRefreshTimer.current);
      supabase.removeChannel(channel);
    };
  }, [scheduleCatalogRefresh, scheduleOperationsRefresh]);

  const selectedTable = tables.find(table => table.id === selectedTableId) ?? null;
  const selectedOrder = orders.find(order => order.table_id === selectedTableId) ?? null;
  const itemsByMenuId = useMemo(
    () => new Map((selectedOrder?.order_items ?? []).map(item => [item.menu_item_id, item])),
    [selectedOrder],
  );
  const filteredMenu = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase(locale);
    return menu.filter(item => {
      const inCategory = categoryId === "all" || item.category_id === categoryId;
      const name = locale === "de" && item.name_de ? item.name_de : item.name;
      return inCategory && (!normalized || name.toLocaleLowerCase(locale).includes(normalized));
    });
  }, [categoryId, locale, menu, query]);
  const total = (selectedOrder?.order_items ?? []).reduce((sum, item) => sum + item.unit_price * item.quantity, 0);
  const totalQty = (selectedOrder?.order_items ?? []).reduce((sum, item) => sum + item.quantity, 0);
  const payableTotal = Math.max(0, total - Math.round(total * discount / 100));
  const cashGivenCents = Math.max(0, Math.round(Number(cashGiven || 0) * 100));

  async function ensureOrder() {
    if (!selectedTableId) return null;
    if (selectedOrder) return selectedOrder.id;
    const { data, error } = await supabase.rpc("open_staff_table_order", { p_table_id: selectedTableId, p_guest_count: 1 });
    if (error) {
      setMessage(error.message);
      return null;
    }
    return data.id as string;
  }

  async function setQuantity(menuItem: MenuItem, quantity: number, note?: string | null) {
    setSavingId(menuItem.id);
    setMessage("");
    const orderId = await ensureOrder();
    if (!orderId) {
      setSavingId(null);
      return;
    }
    const { error } = await supabase.rpc("set_pos_order_item_quantity", {
      p_order_id: orderId,
      p_menu_item_id: menuItem.id,
      p_quantity: Math.max(0, quantity),
      p_note: note ?? null,
    });
    if (error) setMessage(error.message);
    await refreshOperationsNow();
    setSavingId(null);
  }

  async function checkout() {
    if (!selectedOrder) return;
    setSavingId("checkout");
    setMessage("");
    const { data, error } = await supabase.rpc("checkout_order", {
      p_order_id: selectedOrder.id,
      p_payment_method: paymentMethod,
      p_discount_percent: discount,
      p_cash_given: paymentMethod === "cash" ? cashGivenCents : 0,
    });
    if (error) {
      setMessage(error.message);
      setSavingId(null);
      return;
    }
    setCheckoutOpen(false);
    setMobileCart(false);
    await refreshOperationsNow();
    window.alert(tr(`Thanh toán thành công · Hóa đơn #${data.invoice_number}`, `Zahlung erfolgreich · Rechnung #${data.invoice_number}`));
    setSavingId(null);
  }

  function openTableAction(action: "transfer" | "split") {
    setMessage("");
    setTargetTableId("");
    setSplitItemId(selectedOrder?.order_items[0]?.id ?? "");
    setSplitQuantity(1);
    setTableAction(action);
  }

  async function transferTable() {
    if (!selectedOrder || !targetTableId) return;
    setSavingId("table-action");
    const { error } = await supabase.rpc("transfer_order_to_table", {
      p_order_id: selectedOrder.id,
      p_target_table_id: targetTableId,
    });
    if (error) {
      setMessage(error.message);
    } else {
      setTableAction(null);
      selectTable(targetTableId);
      await refreshOperationsNow();
    }
    setSavingId(null);
  }

  async function splitItemToTable() {
    if (!splitItemId || !targetTableId) return;
    setSavingId("table-action");
    const { error } = await supabase.rpc("split_order_item_to_table", {
      p_order_item_id: splitItemId,
      p_quantity: splitQuantity,
      p_target_table_id: targetTableId,
    });
    if (error) {
      setMessage(error.message);
    } else {
      setTableAction(null);
      await refreshOperationsNow();
    }
    setSavingId(null);
  }

  async function updateOrderStatus(status: OrderStatus) {
    if (!selectedOrder || selectedOrder.status === status) return;
    setSavingId("order-status");
    setMessage("");
    const [orderResult, itemResult] = await Promise.all([
      supabase.from("orders").update({ status }).eq("id", selectedOrder.id),
      supabase.from("order_items").update({ status }).eq("order_id", selectedOrder.id),
    ]);
    const error = orderResult.error ?? itemResult.error;
    if (error) setMessage(error.message);
    else await refreshOperationsNow();
    setSavingId(null);
  }

  function tableSummary(table: TableRow) {
    const order = orders.find(entry => entry.table_id === table.id);
    const quantity = (order?.order_items ?? []).reduce((sum, item) => sum + item.quantity, 0);
    const amount = (order?.order_items ?? []).reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
    return { order, quantity, amount };
  }

  if (authLoading) return <main className="auth-loading"><span className="brand">HUMAMI<span>●</span></span><p>Đang xác thực · Authentifizierung…</p></main>;

  if (!selectedTable) {
    const available = tables.filter(table => table.status === "available").length;
    const occupied = tables.filter(table => table.status === "occupied").length;
    const paying = tables.filter(table => table.status === "paying" || table.status === "cleaning").length;
    return (
      <main className="pos-shell">
        <header className="pos-topbar">
          <div><span className="pos-brand">HUMAMI</span><span className="pos-mode">POINT OF SALE</span></div>
          <div className="pos-user"><LanguageSwitcher /><span>{staff?.name} · {staff?.role}</span><button onClick={signOut}><LogOut size={16} /></button></div>
        </header>
        <section className="pos-table-page">
          <div className="pos-page-head">
            <div><p className="section-kicker">Floor map</p><h1>{tr("Quản lý bàn", "Tischverwaltung")}</h1></div>
            <div className="pos-table-stats"><span><b>{tables.length}</b>{tr("Tổng", "Gesamt")}</span><span><b>{available}</b>{tr("Trống", "Frei")}</span><span><b>{occupied}</b>{tr("Phục vụ", "Bedienung")}</span><span><b>{paying}</b>{tr("Chờ dọn", "Reinigung")}</span></div>
          </div>
          <div className="pos-table-grid">
            {tables.map(table => {
              const summary = tableSummary(table);
              const status = summary.order ? "occupied" : table.status;
              return (
                <button className={`pos-table-tile ${status}`} key={table.id} onClick={() => selectTable(table.id)}>
                  <div className="pos-table-tile-head"><strong>{table.label || table.number}</strong><span>{status === "available" ? tr("TRỐNG", "FREI") : status === "occupied" ? tr("PHỤC VỤ", "BEDIENUNG") : tr("CHỜ DỌN", "REINIGUNG")}</span></div>
                  {status === "available"
                    ? <div className="pos-empty-table"><UsersRound size={19} /><small>{table.capacity} {tr("khách", "Gäste")}</small><i><Plus size={20} /></i></div>
                    : <div className="pos-busy-table"><small><Utensils size={14} /> {summary.quantity} {tr("món", "Gerichte")}</small><b>{money(summary.amount)}</b></div>}
                </button>
              );
            })}
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="pos-shell pos-order-shell">
      <header className="pos-topbar">
        <div className="pos-order-title"><button onClick={() => setSelectedTableId(null)}><ArrowLeft size={18} /></button><span><small>{tr("Đang phục vụ", "In Bedienung")}</small><b>{tr("Bàn", "Tisch")} {selectedTable.label || selectedTable.number}</b></span></div>
        <div className="pos-user"><LanguageSwitcher /><span>{staff?.name}</span><button onClick={signOut}><LogOut size={16} /></button></div>
      </header>
      <div className="pos-workspace">
        <nav className="pos-legacy-rail" aria-label="POS navigation">
          <button className="pos-rail-menu" onClick={() => setSelectedTableId(null)} title="Menu"><Menu size={23} /></button>
          <div className="pos-rail-main">
            <button onClick={() => setSelectedTableId(null)} title="Sơ đồ bàn"><Grid2X2 size={22} /></button>
            <button className="active" title="Gọi món"><Utensils size={23} /></button>
            <Link href="/admin/history" title="Lịch sử hóa đơn"><ReceiptText size={21} /></Link>
            <Link href="/admin/stats" title="Doanh thu"><TrendingUp size={22} /></Link>
            <Link href="/admin/staff" title="Nhân viên"><UserRound size={22} /></Link>
            <Link href="/admin/settings" title="Cấu hình"><Settings size={22} /></Link>
            <Link href="/admin/settings" className="printer-online" title="Máy in"><Printer size={20} /><i /></Link>
          </div>
          <div className="pos-rail-foot">
            <LanguageSwitcher />
            <button onClick={signOut} title="Đăng xuất"><LogOut size={21} /></button>
          </div>
        </nav>
        <section className="pos-menu-panel">
          <div className="pos-menu-tools">
            <div className="pos-search"><Search size={17} /><input placeholder={tr("Tìm món…", "Gericht suchen…")} value={query} onChange={event => setQuery(event.target.value)} /></div>
            <button className="pos-floor-button" onClick={() => setSelectedTableId(null)}><Grid2X2 size={17} />{tr("Sơ đồ bàn", "Tischplan")}</button>
          </div>
          <div className="pos-category-tabs">
            <button className={categoryId === "all" ? "active" : ""} onClick={() => setCategoryId("all")}>{tr("Tất cả", "Alle")}</button>
            {categories.map(category => <button className={categoryId === category.id ? "active" : ""} key={category.id} onClick={() => setCategoryId(category.id)}>{locale === "de" && category.name_de ? category.name_de : category.name}</button>)}
          </div>
          <div className="pos-food-grid">
            {filteredMenu.map(menuItem => {
              const line = itemsByMenuId.get(menuItem.id);
              const name = locale === "de" && menuItem.name_de ? menuItem.name_de : menuItem.name;
              return (
                <article className="pos-food-card" key={menuItem.id}>
                  <button className="pos-food-photo" style={menuItem.image_url ? { backgroundImage: `url("${menuItem.image_url}")` } : undefined} onClick={() => setQuantity(menuItem, (line?.quantity ?? 0) + 1)}>
                    {!menuItem.image_url && <Sparkles size={26} />}
                    {!!line?.quantity && <span>{line.quantity}</span>}
                  </button>
                  <div><h3>{name}</h3><footer><strong>{money(menuItem.price)}</strong>{line
                    ? <div className="pos-qty"><button disabled={savingId === menuItem.id} onClick={() => setQuantity(menuItem, line.quantity - 1, line.note)}><Minus size={15} /></button><b>{line.quantity}</b><button disabled={savingId === menuItem.id} onClick={() => setQuantity(menuItem, line.quantity + 1, line.note)}><Plus size={15} /></button></div>
                    : <button className="pos-add" disabled={savingId === menuItem.id} onClick={() => setQuantity(menuItem, 1)}><Plus size={17} /></button>}</footer></div>
                </article>
              );
            })}
          </div>
        </section>
        <aside className={`pos-cart ${mobileCart ? "open" : ""}`}>
          <div className="pos-cart-head"><div><small>ORDER #{selectedOrder?.order_number ?? "—"}</small><h2>{tr("Bàn", "Tisch")} {selectedTable.label || selectedTable.number}</h2></div><button onClick={() => setMobileCart(false)}>×</button></div>
          {!!selectedOrder?.order_items.length && <div className="pos-table-actions">
            <button onClick={() => openTableAction("split")}><Split size={14} />{tr("Tách món", "Artikel teilen")}</button>
            <button onClick={() => openTableAction("transfer")}><ArrowRightLeft size={14} />{tr("Chuyển bàn", "Tisch wechseln")}</button>
            <label><span>{tr("Trạng thái đơn", "Bestellstatus")}</span><select aria-label={tr("Trạng thái đơn", "Bestellstatus")} value={selectedOrder.status} disabled={savingId === "order-status"} onChange={event => updateOrderStatus(event.target.value as OrderStatus)}><option value="pending">pending</option><option value="confirmed">confirmed</option><option value="cooking">cooking</option><option value="ready">ready</option><option value="served">served</option><option value="cancelled">cancelled</option></select></label>
          </div>}
          <div className="pos-cart-lines">
            {!selectedOrder?.order_items.length && <div className="pos-cart-empty"><ShoppingCart size={28} /><p>{tr("Chưa có món nào", "Noch keine Gerichte")}</p></div>}
            {selectedOrder?.order_items.map(line => {
              const name = locale === "de" && line.menu_item?.name_de ? line.menu_item.name_de : line.menu_item?.name;
              return <div className="pos-cart-line" key={line.id}><div><b>{name}</b><small>{money(line.unit_price)} · {line.status}</small></div><input className="pos-line-note" aria-label={tr(`Ghi chú cho ${name}`, `Notiz für ${name}`)} placeholder={tr("Ghi chú món…", "Notiz zum Gericht…")} defaultValue={line.note ?? ""} onBlur={event => line.menu_item && event.target.value !== (line.note ?? "") && setQuantity(line.menu_item, line.quantity, event.target.value.trim() || null)} /><div className="pos-cart-line-bottom"><div className="pos-qty"><button onClick={() => line.menu_item && setQuantity(line.menu_item, line.quantity - 1, line.note)}><Minus size={14} /></button><b>{line.quantity}</b><button onClick={() => line.menu_item && setQuantity(line.menu_item, line.quantity + 1, line.note)}><Plus size={14} /></button></div><strong>{money(line.quantity * line.unit_price)}</strong></div></div>;
            })}
          </div>
          {message && <p className="pos-error">{message}</p>}
          <div className="pos-cart-summary"><span>{tr("Tổng cộng", "Gesamt")}<small>{totalQty} {tr("món", "Gerichte")}</small></span><strong>{money(total)}</strong></div>
          <button className="pos-pay-button checkout" disabled={!totalQty} onClick={() => setCheckoutOpen(true)}><CircleDollarSign size={18} />{tr("Thanh toán", "Bezahlen")}<span>{money(total)}</span></button>
        </aside>
      </div>
      {!!totalQty && <button className="pos-mobile-cart" onClick={() => setMobileCart(true)}><ShoppingCart size={19} /><span>{totalQty}</span><b>{money(total)}</b></button>}
      {tableAction && <div className="pos-checkout-backdrop" onClick={() => setTableAction(null)}>
        <section className="pos-checkout-modal pos-table-action-modal" onClick={event => event.stopPropagation()}>
          <header><div><p>TABLE ACTION · #{selectedOrder?.order_number}</p><h2>{tableAction === "transfer" ? tr("Chuyển bàn", "Tisch wechseln") : tr("Tách món", "Artikel teilen")}</h2></div><button onClick={() => setTableAction(null)}><X size={18} /></button></header>
          {tableAction === "split" && <><label className="pos-checkout-field"><span>{tr("Món cần tách", "Artikel")}</span><select value={splitItemId} onChange={event => { setSplitItemId(event.target.value); setSplitQuantity(1); }}>{selectedOrder?.order_items.map(line => <option value={line.id} key={line.id}>{line.quantity} × {locale === "de" && line.menu_item?.name_de ? line.menu_item.name_de : line.menu_item?.name}</option>)}</select></label><label className="pos-checkout-field"><span>{tr("Số lượng chuyển", "Menge")}</span><div><input type="number" min="1" max={selectedOrder?.order_items.find(line => line.id === splitItemId)?.quantity ?? 1} value={splitQuantity} onChange={event => setSplitQuantity(Math.max(1, Math.min(Number(event.target.value) || 1, selectedOrder?.order_items.find(line => line.id === splitItemId)?.quantity ?? 1)))} /><b>×</b></div></label></>}
          <label className="pos-checkout-field"><span>{tr("Bàn đích", "Zieltisch")}</span><select value={targetTableId} onChange={event => setTargetTableId(event.target.value)}><option value="">{tr("Chọn bàn…", "Tisch wählen…")}</option>{tables.filter(table => table.id !== selectedTableId && table.status === "available").map(table => <option value={table.id} key={table.id}>{tr("Bàn", "Tisch")} {table.label || table.number} · {table.capacity}</option>)}</select></label>
          {message && <p className="pos-error">{message}</p>}
          <button className="pos-confirm-payment" disabled={!targetTableId || savingId === "table-action"} onClick={tableAction === "transfer" ? transferTable : splitItemToTable}>{savingId === "table-action" ? "…" : tableAction === "transfer" ? tr("Xác nhận chuyển bàn", "Tischwechsel bestätigen") : tr("Xác nhận tách món", "Teilung bestätigen")}<ArrowRightLeft size={18} /></button>
        </section>
      </div>}
      {checkoutOpen && <div className="pos-checkout-backdrop" onClick={() => setCheckoutOpen(false)}>
        <section className="pos-checkout-modal" onClick={event => event.stopPropagation()}>
          <header><div><p>CHECKOUT · #{selectedOrder?.order_number}</p><h2>{tr("Thanh toán", "Bezahlen")}</h2></div><button onClick={() => setCheckoutOpen(false)}><X size={18} /></button></header>
          <div className="pos-payment-methods">
            <button className={paymentMethod === "cash" ? "active" : ""} onClick={() => setPaymentMethod("cash")}><Banknote size={21} /><span>{tr("Tiền mặt", "Bar")}</span></button>
            <button className={paymentMethod === "card" ? "active" : ""} onClick={() => setPaymentMethod("card")}><CreditCard size={21} /><span>{tr("Thẻ", "Karte")}</span></button>
          </div>
          <label className="pos-checkout-field"><span>{tr("Giảm giá hóa đơn", "Rechnungsrabatt")}</span><div><input type="number" min="0" max="100" value={discount} onChange={event => setDiscount(Math.min(100, Math.max(0, Number(event.target.value))))} /><b>%</b></div></label>
          {paymentMethod === "cash" && <label className="pos-checkout-field"><span>{tr("Tiền khách đưa", "Gegebener Betrag")}</span><div><input type="number" min="0" step="0.01" placeholder={(payableTotal / 100).toFixed(2)} value={cashGiven} onChange={event => setCashGiven(event.target.value)} /><b>EUR</b></div></label>}
          <div className="pos-checkout-totals">
            <span>{tr("Tạm tính", "Zwischensumme")}<b>{money(total)}</b></span>
            <span>{tr("Giảm giá", "Rabatt")}<b>− {money(total - payableTotal)}</b></span>
            <strong>{tr("Tổng phải trả", "Zu zahlen")}<b>{money(payableTotal)}</b></strong>
            {paymentMethod === "cash" && cashGivenCents >= payableTotal && <span>{tr("Tiền thừa", "Rückgeld")}<b>{money(cashGivenCents - payableTotal)}</b></span>}
          </div>
          {message && <p className="pos-error">{message}</p>}
          <button className="pos-confirm-payment" disabled={savingId === "checkout" || (paymentMethod === "cash" && cashGivenCents < payableTotal)} onClick={checkout}>{savingId === "checkout" ? "…" : tr("Xác nhận thanh toán", "Zahlung bestätigen")}<strong>{money(payableTotal)}</strong></button>
        </section>
      </div>}
    </main>
  );
}
