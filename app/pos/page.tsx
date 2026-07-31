"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRightLeft, Banknote, Check, CircleDollarSign, CreditCard, Grid2X2, LogOut,
  Minus, Plus, Printer, RotateCcw, Search, ShoppingCart, Sparkles, Split, UsersRound, Utensils, X,
} from "lucide-react";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useWorkspaceSession } from "@/components/workspace-frame";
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
  const { staff, signOut, cache } = useWorkspaceSession();
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const cachedOperations = cache.get("pos:operations") as { tables: TableRow[]; orders: PosOrder[] } | undefined;
  const cachedCatalog = cache.get("pos:catalog") as { categories: Category[]; menu: MenuItem[] } | undefined;
  const [tables, setTables] = useState<TableRow[]>(cachedOperations?.tables ?? []);
  const [orders, setOrders] = useState<PosOrder[]>(cachedOperations?.orders ?? []);
  const [categories, setCategories] = useState<Category[]>(cachedCatalog?.categories ?? []);
  const [menu, setMenu] = useState<MenuItem[]>(cachedCatalog?.menu ?? []);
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
  const [splitItemIds, setSplitItemIds] = useState<string[]>([]);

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
    cache.set("pos:operations", { tables: tableRows, orders: orderRows });
    if (!initialTableResolved.current && tableRows.length) {
      initialTableResolved.current = true;
      const storedTableId = window.localStorage.getItem("humami-pos-table");
      const storedTable = tableRows.find(table => table.id === storedTableId);
      const occupiedTable = tableRows.find(table => orderRows.some(order => order.table_id === table.id));
      selectTable((storedTable ?? occupiedTable ?? tableRows[0]).id);
    }
  }, [cache, selectTable]);

  const loadCatalog = useCallback(async () => {
    const [categoryResult, menuResult] = await Promise.all([
      supabase.from("categories").select("*").order("sort_order"),
      supabase.from("menu_items")
        .select("id,source_item_id,category_id,name,name_de,price,description,description_de,image_url,is_available,item_type")
        .eq("is_available", true)
        .order("name"),
    ]);
    const categoryRows = (categoryResult.data ?? []) as Category[];
    const menuRows = (menuResult.data ?? []) as MenuItem[];
    setCategories(categoryRows);
    setMenu(menuRows);
    cache.set("pos:catalog", { categories: categoryRows, menu: menuRows });
  }, [cache]);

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
  const draftQty = (selectedOrder?.order_items ?? [])
    .filter(item => item.status === "confirmed")
    .reduce((sum, item) => sum + item.quantity, 0);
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
    const previousOrders = orders;
    const currentOrder = selectedOrder;
    const optimisticOrderId = currentOrder?.id ?? `optimistic-${selectedTableId}`;
    const optimisticItem: PosItem = {
      id: `optimistic-${menuItem.id}`,
      menu_item_id: menuItem.id,
      quantity: Math.max(0, quantity),
      note: note ?? null,
      unit_price: menuItem.price,
      status: "confirmed",
      menu_item: menuItem,
    };

    setOrders(current => {
      const order = current.find(entry => entry.table_id === selectedTableId);
      if (!order) {
        if (quantity <= 0 || !selectedTableId) return current;
        return [{
          id: optimisticOrderId,
          table_id: selectedTableId,
          order_number: 0,
          status: "pending",
          created_at: new Date().toISOString(),
          order_items: [optimisticItem],
        }, ...current];
      }
      return current.map(entry => {
        if (entry.table_id !== selectedTableId) return entry;
        const existing = entry.order_items.find(item => item.menu_item_id === menuItem.id);
        const orderItems = quantity <= 0
          ? entry.order_items.filter(item => item.menu_item_id !== menuItem.id)
          : existing
            ? entry.order_items.map(item => item.menu_item_id === menuItem.id
              ? { ...item, quantity, note: note ?? null }
              : item)
            : [...entry.order_items, optimisticItem];
        return { ...entry, order_items: orderItems };
      });
    });

    setSavingId(menuItem.id);
    setMessage("");
    const orderId = await ensureOrder();
    if (!orderId) {
      setOrders(previousOrders);
      setSavingId(null);
      return;
    }
    if (!currentOrder) {
      setOrders(current => current.map(order =>
        order.id === optimisticOrderId ? { ...order, id: orderId } : order
      ));
    }
    const { error } = await supabase.rpc("set_pos_order_item_quantity", {
      p_order_id: orderId,
      p_menu_item_id: menuItem.id,
      p_quantity: Math.max(0, quantity),
      p_note: note ?? null,
    });
    if (error) {
      setOrders(previousOrders);
      setMessage(error.message);
    } else {
      scheduleOperationsRefresh();
    }
    setSavingId(null);
  }

  async function submitKitchen() {
    if (!selectedOrder || !draftQty) return;
    setSavingId("submit");
    setMessage("");
    const { error } = await supabase.rpc("submit_pos_order", { p_order_id: selectedOrder.id });
    if (error) {
      setMessage(error.message);
    } else {
      setOrders(current => current.map(order => order.id === selectedOrder.id
        ? {
          ...order,
          status: "pending",
          order_items: order.order_items.map(item =>
            item.status === "confirmed" ? { ...item, status: "pending" } : item
          ),
        }
        : order));
      setMessage(tr(
        `Đã gửi ${draftQty} món tới bếp / bar.`,
        `${draftQty} Gerichte wurden an Küche / Bar gesendet.`,
      ));
      scheduleOperationsRefresh();
    }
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
    setOrders(current => current.filter(order => order.id !== selectedOrder.id));
    setTables(current => current.map(table =>
      table.id === selectedOrder.table_id ? { ...table, status: "cleaning" } : table
    ));
    window.localStorage.removeItem("humami-pos-table");
    setSelectedTableId(null);
    scheduleOperationsRefresh();
    window.alert(tr(`Thanh toán thành công · Hóa đơn #${data.invoice_number}`, `Zahlung erfolgreich · Rechnung #${data.invoice_number}`));
    setSavingId(null);
  }

  function openTableAction(action: "transfer" | "split") {
    setMessage("");
    setTargetTableId("");
    setSplitItemIds([]);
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

  async function splitItemsToTable() {
    if (!selectedOrder || !splitItemIds.length || !targetTableId) return;
    setSavingId("table-action");
    let error: { message: string } | null = null;
    const selectedItems = selectedOrder.order_items.filter(item => splitItemIds.includes(item.id));
    for (const item of selectedItems) {
      const result = await supabase.rpc("split_order_item_to_table", {
        p_order_item_id: item.id,
        p_quantity: item.quantity,
        p_target_table_id: targetTableId,
      });
      if (result.error) {
        error = result.error;
        break;
      }
    }
    if (error) {
      setMessage(error.message);
    } else {
      setTableAction(null);
      setSplitItemIds([]);
      await refreshOperationsNow();
    }
    setSavingId(null);
  }

  async function printProvisional() {
    if (!selectedOrder?.order_items.length) return;
    setSavingId("provisional");
    setMessage("");
    const { data, error } = await supabase.from("print_jobs").insert({
      job_type: "provisional",
      station: "CASHIER",
      order_id: selectedOrder.id,
      payload: {
        order_number: selectedOrder.order_number,
        created_at: selectedOrder.created_at,
        table: selectedTable?.number,
        subtotal: total,
        items: selectedOrder.order_items.map(item => ({
          name: item.menu_item?.name,
          name_de: item.menu_item?.name_de,
          quantity: item.quantity,
          unit_price: item.unit_price,
          line_total: item.quantity * item.unit_price,
          note: item.note,
        })),
      },
    }).select("id").single();
    if (error) setMessage(error.message);
    else setMessage(tr(`Đã xếp hàng in tạm tính · Job ${data.id}`, `Proforma-Druck eingereiht · Job ${data.id}`));
    setSavingId(null);
  }

  async function resetTable() {
    if (!selectedOrder || staff?.role !== "admin") return;
    const accepted = window.confirm(tr(
      `Hủy toàn bộ order #${selectedOrder.order_number} và giải phóng bàn này?`,
      `Bestellung #${selectedOrder.order_number} vollständig stornieren und Tisch freigeben?`,
    ));
    if (!accepted) return;
    await updateOrderStatus("cancelled");
  }

  async function updateOrderStatus(status: OrderStatus) {
    if (!selectedOrder || selectedOrder.status === status) return;
    setSavingId("order-status");
    setMessage("");
    const itemResult = await supabase
      .from("order_items")
      .update({ status })
      .eq("order_id", selectedOrder.id);
    const orderResult = itemResult.error
      ? { error: itemResult.error }
      : await supabase.from("orders").update({ status }).eq("id", selectedOrder.id);
    const tableResult = status === "cancelled" && !orderResult.error
      ? await supabase
        .from("restaurant_tables")
        .update({ status: "available" })
        .eq("id", selectedOrder.table_id)
      : { error: null };
    const error = itemResult.error ?? orderResult.error ?? tableResult.error;
    if (error) setMessage(error.message);
    else {
      if (status === "cancelled") {
        window.localStorage.removeItem("humami-pos-table");
        setSelectedTableId(null);
      }
      await refreshOperationsNow();
    }
    setSavingId(null);
  }

  function tableSummary(table: TableRow) {
    const order = orders.find(entry => entry.table_id === table.id);
    const quantity = (order?.order_items ?? []).reduce((sum, item) => sum + item.quantity, 0);
    const amount = (order?.order_items ?? []).reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
    return { order, quantity, amount };
  }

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
          <div className="pos-cart-head">
            <div><small>ORDER #{selectedOrder?.order_number ?? "—"}</small><h2>{tr("Bàn", "Tisch")} {selectedTable.label || selectedTable.number}</h2></div>
            {!!selectedOrder?.order_items.length && <div className="pos-cart-head-actions">
              <button title={tr("Chuyển bàn", "Tisch wechseln")} onClick={() => openTableAction("transfer")}><ArrowRightLeft size={19} /></button>
              <button title={tr("Tách bàn", "Tisch aufteilen")} onClick={() => openTableAction("split")}><Split size={19} /></button>
              {staff?.role === "admin" && <button className="danger" title={tr("Hủy order và giải phóng bàn", "Bestellung stornieren")} disabled={savingId === "reset"} onClick={resetTable}><RotateCcw size={18} /></button>}
            </div>}
            <button className="pos-cart-mobile-close" onClick={() => setMobileCart(false)}>×</button>
          </div>
          {!!selectedOrder?.order_items.length && <div className="pos-table-actions">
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
          {!!totalQty && <div className="pos-cart-secondary-actions">
            <button disabled={savingId === "provisional"} onClick={printProvisional}><Printer size={17} />{savingId === "provisional" ? "…" : tr("Tạm tính", "Proforma")}</button>
          </div>}
          {draftQty > 0
            ? <button className="pos-pay-button" disabled={savingId === "submit"} onClick={submitKitchen}><Utensils size={18} />{tr(`Gửi ${draftQty} món tới Bếp / Bar`, `${draftQty} Gerichte senden`)}<span>{money(total)}</span></button>
            : <button className="pos-pay-button checkout" disabled={!totalQty} onClick={() => setCheckoutOpen(true)}><CircleDollarSign size={18} />{tr("Thanh toán", "Bezahlen")}<span>{money(total)}</span></button>}
        </aside>
      </div>
      {!!totalQty && <button className="pos-mobile-cart" onClick={() => setMobileCart(true)}><ShoppingCart size={19} /><span>{totalQty}</span><b>{money(total)}</b></button>}
      {tableAction && <div className="pos-checkout-backdrop" onClick={() => setTableAction(null)}>
        <section className="pos-checkout-modal pos-table-action-modal" onClick={event => event.stopPropagation()}>
          <header><div><p>TABLE ACTION · #{selectedOrder?.order_number}</p><h2>{tableAction === "transfer" ? tr("Chuyển bàn", "Tisch wechseln") : tr("Tách món", "Artikel teilen")}</h2></div><button onClick={() => setTableAction(null)}><X size={18} /></button></header>
          {tableAction === "split" && <div className="pos-split-items">
            <span>{tr("Chọn các món chuyển sang bàn khác", "Gerichte zum Verschieben auswählen")}</span>
            <div>{selectedOrder?.order_items.map(line => {
              const selected = splitItemIds.includes(line.id);
              const name = locale === "de" && line.menu_item?.name_de ? line.menu_item.name_de : line.menu_item?.name;
              return <button className={selected ? "selected" : ""} key={line.id} onClick={() => setSplitItemIds(current => selected ? current.filter(id => id !== line.id) : [...current, line.id])}>
                <i>{selected && <Check size={14} />}</i><b>{name}</b><small>{line.quantity} × {money(line.unit_price)}</small>
              </button>;
            })}</div>
          </div>}
          <label className="pos-checkout-field"><span>{tr("Bàn đích", "Zieltisch")}</span><select value={targetTableId} onChange={event => setTargetTableId(event.target.value)}><option value="">{tr("Chọn bàn…", "Tisch wählen…")}</option>{tables.filter(table => table.id !== selectedTableId && table.status === "available").map(table => <option value={table.id} key={table.id}>{tr("Bàn", "Tisch")} {table.label || table.number} · {table.capacity}</option>)}</select></label>
          {message && <p className="pos-error">{message}</p>}
          <button className="pos-confirm-payment" disabled={!targetTableId || (tableAction === "split" && !splitItemIds.length) || savingId === "table-action"} onClick={tableAction === "transfer" ? transferTable : splitItemsToTable}>{savingId === "table-action" ? "…" : tableAction === "transfer" ? tr("Xác nhận chuyển bàn", "Tischwechsel bestätigen") : tr(`Tách ${splitItemIds.length} món`, `${splitItemIds.length} Artikel verschieben`)}<ArrowRightLeft size={18} /></button>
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
