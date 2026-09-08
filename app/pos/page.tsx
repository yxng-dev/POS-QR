"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, ArrowRightLeft, Banknote, Check, CircleDollarSign, ClipboardPlus, CreditCard, Grid2X2, LogOut,
  Minus, Plus, Printer, Search, ShoppingCart, Sparkles, Split, Trash2, Utensils, X,
} from "lucide-react";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useWorkspaceSession } from "@/components/workspace-frame";
import { activeOrderItems, draftMenuItems, initialPosTable } from "@/lib/pos-domain";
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
  menu_item_id: string | null;
  quantity: number;
  note: string | null;
  unit_price: number;
  status: OrderStatus;
  menu_item: MenuItem | null;
  custom_name: string | null;
  custom_name_de: string | null;
  custom_item_type: string | null;
  custom_kitchen_category: string | null;
};
type PosOrder = {
  id: string;
  table_id: string;
  order_number: number;
  status: OrderStatus;
  created_at: string;
  order_items: PosItem[];
  session_id: string | null;
  session: { id: string; guest_access_code: string; guest_count: number; expires_at: string | null; last_round_submitted_at: string | null; round_cooldown_minutes: number; is_buffet: boolean; buffet_time_slot_name: string | null; buffet_time_slot_name_de: string | null } | null;
};
type KitchenCategory = { id: string; label_vi: string; label_de: string; printer_dest?: string; sort_order?: number };
type BuffetGuestType = { id: string; name_vi: string; name_de: string | null; sort_order: number; is_active: boolean };
type BuffetTimeSlot = { id: string; name_vi: string; name_de: string | null; start_time: string; end_time: string; sort_order: number; is_active: boolean };
type CurrentBuffetTimeSlot = BuffetTimeSlot & { restaurant_timezone: string; restaurant_time: string };
type BuffetPriceRow = { guest_type_id: string; time_slot_id: string; price: number };

const money = (value: number) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(value / 100);
const buffetPriceKey = (guestTypeId: string, timeSlotId: string) => `${guestTypeId}:${timeSlotId}`;

export function PosWorkspace({ floorOnly = false }: { floorOnly?: boolean }) {
  const router = useRouter();
  const { locale } = useI18n();
  const { staff, signOut, cache } = useWorkspaceSession();
  const tr = useCallback((vi: string, de: string) => locale === "de" ? de : vi, [locale]);
  const cachedOperations = cache.get("pos:operations") as { tables: TableRow[]; orders: PosOrder[] } | undefined;
  const cachedCatalog = cache.get("pos:catalog") as { categories: Category[]; menu: MenuItem[]; buffetGuestTypes?: BuffetGuestType[]; buffetTimeSlots?: BuffetTimeSlot[]; buffetPrices?: BuffetPriceRow[]; automaticTimeSlot?: CurrentBuffetTimeSlot | null } | undefined;
  const [tables, setTables] = useState<TableRow[]>(cachedOperations?.tables ?? []);
  const [orders, setOrders] = useState<PosOrder[]>(() => (cachedOperations?.orders ?? []).map(order => ({ ...order, order_items: activeOrderItems(order.order_items) })));
  const [operationsReady, setOperationsReady] = useState(false);
  const [operationsError, setOperationsError] = useState<"tables" | "orders" | null>(null);
  const [categories, setCategories] = useState<Category[]>(cachedCatalog?.categories ?? []);
  const [menu, setMenu] = useState<MenuItem[]>(cachedCatalog?.menu ?? []);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [openingTable, setOpeningTable] = useState<TableRow | null>(null);
  const [openingGuestCounts, setOpeningGuestCounts] = useState<Record<string, number>>({});
  const [openingTimeSlotId, setOpeningTimeSlotId] = useState("");
  const [openingBusy, setOpeningBusy] = useState(false);
  const [categoryId, setCategoryId] = useState("all");
  const [query, setQuery] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [mobileCart, setMobileCart] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "card">("cash");
  const [paymentMode, setPaymentMode] = useState<"full" | "split">("full");
  const [discountMode, setDiscountMode] = useState<"percent" | "amount">("percent");
  const [discount, setDiscount] = useState(0);
  const [discountAmount, setDiscountAmount] = useState("");
  const [itemDiscounts, setItemDiscounts] = useState<Record<string, number>>({});
  const [splitQuantities, setSplitQuantities] = useState<Record<string, number>>({});
  const [cashGiven, setCashGiven] = useState("");
  const [tableAction, setTableAction] = useState<"transfer" | "split" | null>(null);
  const [targetTableId, setTargetTableId] = useState("");
  const [tableSplitQuantities, setTableSplitQuantities] = useState<Record<string, number>>({});
  const [customLineOpen, setCustomLineOpen] = useState(false);
  const [customLine, setCustomLine] = useState({
    name: "", price: "", quantity: 1, itemType: "FOOD", kitchenCategory: "KITCHEN", note: "",
  });
  const [kitchenCategories, setKitchenCategories] = useState<KitchenCategory[]>([
    { id: "KITCHEN", label_vi: "Bếp nóng", label_de: "Küche" },
    { id: "BAR", label_vi: "Sushi · Bar", label_de: "Sushi · Bar" },
  ]);
  const [buffetGuestTypes, setBuffetGuestTypes] = useState<BuffetGuestType[]>(cachedCatalog?.buffetGuestTypes ?? []);
  const [buffetTimeSlots, setBuffetTimeSlots] = useState<BuffetTimeSlot[]>(cachedCatalog?.buffetTimeSlots ?? []);
  const [buffetPrices, setBuffetPrices] = useState<BuffetPriceRow[]>(cachedCatalog?.buffetPrices ?? []);
  const [automaticTimeSlot, setAutomaticTimeSlot] = useState<CurrentBuffetTimeSlot | null>(cachedCatalog?.automaticTimeSlot ?? null);

  const operationRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const catalogRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialTableResolved = useRef(false);
  const draftWriteInFlight = useRef(false);

  const selectTable = useCallback((tableId: string) => {
    window.localStorage.setItem("humami-pos-table", tableId);
    if (floorOnly) router.push("/pos");
    else setSelectedTableId(tableId);
  }, [floorOnly, router]);

  const loadOperations = useCallback(async () => {
    const [tableResult, orderResult] = await Promise.all([
      supabase.from("restaurant_tables").select("id,number,label,capacity,status,sort_order").order("sort_order").order("number"),
      supabase.from("orders")
        .select("id,table_id,session_id,order_number,status,created_at,session:dining_sessions(id,guest_access_code,guest_count,expires_at,last_round_submitted_at,round_cooldown_minutes,is_buffet,buffet_time_slot_name,buffet_time_slot_name_de),order_items(id,menu_item_id,quantity,note,unit_price,status,custom_name,custom_name_de,custom_item_type,custom_kitchen_category,menu_item:menu_items(id,category_id,name,name_de,price,description,description_de,image_url,is_available,item_type,included_in_buffet,extra_price))")
        .not("status", "in", "(paid,cancelled)")
        .order("created_at", { ascending: false }),
    ]);
    const tableRows = (tableResult.data ?? []) as TableRow[];
    const orderRows = ((orderResult.data ?? []) as unknown as PosOrder[])
      .map(order => ({ ...order, order_items: activeOrderItems(order.order_items) }));
    // A failed order query must not discard the successfully loaded floor.
    // Keep each last successful result, but only cache a complete snapshot.
    if (!tableResult.error) setTables(tableRows);
    if (!orderResult.error) setOrders(orderRows);
    setOperationsError(tableResult.error ? "tables" : orderResult.error ? "orders" : null);
    if (!tableResult.error && !orderResult.error) {
      cache.set("pos:operations", { tables: tableRows, orders: orderRows });
    }
    if (!initialTableResolved.current && tableRows.length) {
      initialTableResolved.current = true;
      if (floorOnly) {
        setOperationsReady(true);
        return;
      }
      const requestedTableId = new URLSearchParams(window.location.search).get("table");
      const storedTableId = window.localStorage.getItem("humami-pos-table");
      const initialTable = initialPosTable(tableRows, requestedTableId, storedTableId);
      if (initialTable) selectTable(initialTable.id);
    }
    setOperationsReady(true);
  }, [cache, floorOnly, selectTable]);

  const loadCatalog = useCallback(async () => {
    const [categoryResult, menuResult, kitchenResult, guestTypeResult, timeSlotResult, buffetPriceResult, automaticTimeSlotResult] = await Promise.all([
      supabase.from("categories").select("*").order("sort_order"),
      supabase.from("menu_items")
        .select("id,source_item_id,category_id,name,name_de,price,description,description_de,image_url,is_available,item_type,included_in_buffet,extra_price")
        .eq("is_available", true)
        .order("name"),
      supabase.from("app_settings").select("value").eq("key", "kitchen_categories").maybeSingle(),
      supabase.from("buffet_guest_types").select("id,name_vi,name_de,sort_order,is_active").eq("is_active", true).order("sort_order"),
      supabase.from("buffet_time_slots").select("id,name_vi,name_de,start_time,end_time,sort_order,is_active").eq("is_active", true).order("sort_order"),
      supabase.from("buffet_prices").select("guest_type_id,time_slot_id,price"),
      supabase.rpc("get_current_buffet_time_slot").maybeSingle(),
    ]);
    const categoryRows = (categoryResult.data ?? []) as Category[];
    const menuRows = (menuResult.data ?? []) as MenuItem[];
    const guestTypeRows = (guestTypeResult.data ?? []) as BuffetGuestType[];
    const timeSlotRows = (timeSlotResult.data ?? []) as BuffetTimeSlot[];
    const priceRows = (buffetPriceResult.data ?? []) as BuffetPriceRow[];
    const currentAutomaticTimeSlot = automaticTimeSlotResult.data as CurrentBuffetTimeSlot | null;
    setCategories(categoryRows);
    setMenu(menuRows);
    setBuffetGuestTypes(guestTypeRows);
    setBuffetTimeSlots(timeSlotRows);
    setBuffetPrices(priceRows);
    if (!automaticTimeSlotResult.error) setAutomaticTimeSlot(currentAutomaticTimeSlot);
    const configuredKitchen = (kitchenResult.data?.value as { items?: KitchenCategory[] } | null)?.items;
    if (configuredKitchen?.length) {
      setKitchenCategories([...configuredKitchen].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)));
    }
    const previousAutomaticTimeSlot = (cache.get("pos:catalog") as { automaticTimeSlot?: CurrentBuffetTimeSlot | null } | undefined)?.automaticTimeSlot ?? null;
    cache.set("pos:catalog", { categories: categoryRows, menu: menuRows, buffetGuestTypes: guestTypeRows, buffetTimeSlots: timeSlotRows, buffetPrices: priceRows, automaticTimeSlot: automaticTimeSlotResult.error ? previousAutomaticTimeSlot : currentAutomaticTimeSlot });
  }, [cache]);

  const loadAutomaticTimeSlot = useCallback(async () => {
    const { data, error } = await supabase.rpc("get_current_buffet_time_slot").maybeSingle();
    if (!error) setAutomaticTimeSlot(data as CurrentBuffetTimeSlot | null);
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
      .on("postgres_changes", { event: "*", schema: "public", table: "buffet_guest_types" }, scheduleCatalogRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "buffet_time_slots" }, scheduleCatalogRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "buffet_prices" }, scheduleCatalogRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "app_settings", filter: "key=eq.store_profile" }, scheduleCatalogRefresh)
      .subscribe(status => {
        if (status === "SUBSCRIBED") scheduleOperationsRefresh();
      });
    const syncWhenVisible = () => {
      if (document.visibilityState === "visible") scheduleOperationsRefresh();
    };
    const fallbackTimer = window.setInterval(syncWhenVisible, 10000);
    window.addEventListener("focus", syncWhenVisible);
    document.addEventListener("visibilitychange", syncWhenVisible);
    return () => {
      window.clearInterval(fallbackTimer);
      window.removeEventListener("focus", syncWhenVisible);
      document.removeEventListener("visibilitychange", syncWhenVisible);
      if (operationRefreshTimer.current) clearTimeout(operationRefreshTimer.current);
      if (catalogRefreshTimer.current) clearTimeout(catalogRefreshTimer.current);
      supabase.removeChannel(channel);
    };
  }, [scheduleCatalogRefresh, scheduleOperationsRefresh]);
  useEffect(() => {
    const refreshAutomaticTimeSlot = () => {
      if (document.visibilityState === "visible") void loadAutomaticTimeSlot();
    };
    const timer = window.setInterval(refreshAutomaticTimeSlot, 60_000);
    window.addEventListener("focus", refreshAutomaticTimeSlot);
    document.addEventListener("visibilitychange", refreshAutomaticTimeSlot);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshAutomaticTimeSlot);
      document.removeEventListener("visibilitychange", refreshAutomaticTimeSlot);
    };
  }, [loadAutomaticTimeSlot]);

  const selectedTable = tables.find(table => table.id === selectedTableId) ?? null;
  const selectedOrder = orders.find(order => order.table_id === selectedTableId) ?? null;
  const itemsByMenuId = useMemo(
    () => draftMenuItems(selectedOrder?.order_items ?? []),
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
  const isBuffetSession = selectedOrder?.session?.is_buffet === true;
  const buffetPriceMap = useMemo(() => new Map(buffetPrices.map(row => [buffetPriceKey(row.guest_type_id, row.time_slot_id), row.price])), [buffetPrices]);
  const openingGuestTotal = buffetGuestTypes.reduce((sum, guestType) => sum + (openingGuestCounts[guestType.id] ?? 0), 0);
  const openingTimeSlot = buffetTimeSlots.find(slot => slot.id === openingTimeSlotId) ?? automaticTimeSlot;
  const openingBuffetTotal = openingTimeSlot ? buffetGuestTypes.reduce((sum, guestType) =>
    sum + (openingGuestCounts[guestType.id] ?? 0) * (buffetPriceMap.get(buffetPriceKey(guestType.id, openingTimeSlot.id)) ?? 0), 0) : 0;
  const total = (selectedOrder?.order_items ?? []).reduce((sum, item) => sum + item.unit_price * item.quantity, 0);
  const billQuantity = (selectedOrder?.order_items ?? []).reduce((sum, item) => sum + item.quantity, 0);
  const totalQty = (selectedOrder?.order_items ?? []).filter(item => item.custom_item_type !== "BUFFET").reduce((sum, item) => sum + item.quantity, 0);
  const draftQty = (selectedOrder?.order_items ?? [])
    .filter(item => item.status === "confirmed" && item.custom_item_type !== "BUFFET")
    .reduce((sum, item) => sum + item.quantity, 0);
  const checkoutLines = (selectedOrder?.order_items ?? []).map(item => ({
    item,
    quantity: paymentMode === "full" ? item.quantity : Math.min(item.quantity, Math.max(0, splitQuantities[item.id] ?? 0)),
    discountPercent: Math.min(100, Math.max(0, itemDiscounts[item.id] ?? 0)),
  })).filter(line => line.quantity > 0);
  const checkoutSubtotal = checkoutLines.reduce((sum, line) => sum + line.item.unit_price * line.quantity, 0);
  const itemDiscountTotal = checkoutLines.reduce(
    (sum, line) => sum + Math.round(line.item.unit_price * line.quantity * line.discountPercent / 100),
    0,
  );
  const afterItemDiscount = Math.max(0, checkoutSubtotal - itemDiscountTotal);
  const discountAmountCents = Math.max(0, Math.round(Number(discountAmount.replace(",", ".") || 0) * 100));
  const appliedDiscount = discountMode === "percent"
    ? Math.round(afterItemDiscount * discount / 100)
    : Math.min(afterItemDiscount, discountAmountCents);
  const payableTotal = Math.max(0, afterItemDiscount - appliedDiscount);
  const cashGivenCents = Math.max(0, Math.round(Number(cashGiven.replace(",", ".") || 0) * 100));
  const checkoutQuantity = checkoutLines.reduce((sum, line) => sum + line.quantity, 0);
  const closesOrder = !!selectedOrder && checkoutLines.every(line => line.quantity === line.item.quantity)
    && checkoutLines.length === selectedOrder.order_items.length;
  const tenderSuggestions = useMemo(() => {
    if (!payableTotal) return [];
    const euro = payableTotal / 100;
    const values = [
      payableTotal,
      Math.ceil(euro / 5) * 500,
      Math.ceil(euro / 10) * 1000,
      Math.ceil(euro / 20) * 2000,
      Math.ceil(euro / 50) * 5000,
    ];
    return [...new Set(values)].filter(value => value >= payableTotal).slice(0, 4);
  }, [payableTotal]);

  async function ensureOrder() {
    if (!selectedTableId) return null;
    if (selectedOrder) return selectedOrder.id;
    setMessage(tr("Vui lòng mở bàn và chọn số khách buffet trước.", "Bitte zuerst den Tisch mit den Buffetgästen öffnen."));
    return null;
  }

  async function setQuantity(menuItem: MenuItem, quantity: number, note?: string | null, itemId?: string) {
    if (draftWriteInFlight.current || savingId) return;
    draftWriteInFlight.current = true;
    setSavingId(menuItem.id);
    setMessage("");
    try {
      const orderId = await ensureOrder();
      if (!orderId) return;
      const { error } = await supabase.rpc("edit_pos_draft_item", {
        p_order_id: orderId,
        p_order_item_id: itemId ?? itemsByMenuId.get(menuItem.id)?.id ?? null,
        p_menu_item_id: menuItem.id,
        p_quantity: Math.max(0, quantity),
        p_note: note ?? null,
      });
      if (error) setMessage(error.message);
      await refreshOperationsNow();
    } finally {
      draftWriteInFlight.current = false;
      setSavingId(null);
    }
  }

  async function openTableForGuests() {
    if (!openingTable) return;
    const guestCounts = buffetGuestTypes.map(guestType => ({
      guest_type_id: guestType.id,
      quantity: Math.max(0, Math.min(99, openingGuestCounts[guestType.id] ?? 0)),
    })).filter(item => item.quantity > 0);
    if (!guestCounts.length) {
      setMessage(tr("Vui lòng chọn ít nhất một khách.", "Bitte mindestens einen Gast auswählen."));
      return;
    }
    setOpeningBusy(true);
    setMessage("");
    const { error } = await supabase.rpc("open_buffet_table_order", {
      p_table_id: openingTable.id,
      p_guest_counts: guestCounts,
      p_time_slot_id: openingTimeSlotId || null,
    });
    setOpeningBusy(false);
    if (error) { setMessage(error.message); return; }
    const tableId = openingTable.id;
    setOpeningTable(null);
    await refreshOperationsNow();
    selectTable(tableId);
  }

  async function overrideRoundWait() {
    if (!selectedOrder?.session_id) return;
    const reason = window.prompt(tr("Lý do cho phép gọi vòng sớm", "Grund für vorzeitige Runde"));
    if (!reason?.trim()) return;
    const { error } = await supabase.rpc("override_ordering_round", { p_session_id: selectedOrder.session_id, p_reason: reason.trim() });
    setMessage(error ? error.message : tr("Đã mở vòng gọi món mới", "Neue Bestellrunde freigegeben"));
    if (!error) await refreshOperationsNow();
  }

  function handleTableClick(table: TableRow, occupied: boolean) {
    if (occupied || table.status !== "available") { selectTable(table.id); return; }
    void loadAutomaticTimeSlot();
    setOpeningGuestCounts(Object.fromEntries(buffetGuestTypes.map((guestType, index) => [guestType.id, index === 0 ? 1 : 0])));
    setOpeningTimeSlotId("");
    setMessage("");
    setOpeningTable(table);
  }

  async function submitKitchen(showConfirmation = true) {
    if (draftWriteInFlight.current) return false;
    if (!selectedOrder?.order_items.length) return false;
    const kitchenItems = selectedOrder.order_items.filter(item => item.custom_item_type !== "BUFFET");
    if (!kitchenItems.length) {
      if (showConfirmation) setMessage(tr("Chưa có món cần gửi bếp / bar.", "Noch keine Artikel für Küche / Bar."));
      return true;
    }
    setSavingId("submit");
    setMessage("");
    if (!draftQty) {
      const jobs = kitchenItems.map(item => {
        const station = item.custom_kitchen_category ?? ((item.custom_item_type ?? item.menu_item?.item_type) === "DRINK" ? "BAR" : "KITCHEN");
        return {
          job_type: "kitchen" as const,
          station,
          order_id: selectedOrder.id,
          idempotency_key: `kitchen-reprint:${item.id}:${crypto.randomUUID()}`,
          payload: {
            order_number: selectedOrder.order_number,
            table: selectedTable?.number,
            submitted_at: new Date().toISOString(),
            item_name: item.custom_name ?? item.menu_item?.name,
            item_name_de: item.custom_name_de ?? item.menu_item?.name_de ?? item.custom_name ?? item.menu_item?.name,
            quantity: item.quantity,
            note: item.note,
            station,
            is_reprint: true,
          },
        };
      });
      const { error } = await supabase.from("print_jobs").insert(jobs);
      setMessage(error ? error.message : tr(`Đã in lại ${jobs.length} món tới bếp / bar.`, `${jobs.length} Artikel erneut an Küche / Bar gedruckt.`));
      setSavingId(null);
      return !error;
    }
    const { error } = await supabase.rpc("submit_pos_order_safe", {
      p_order_id: selectedOrder.id,
      p_idempotency_key: crypto.randomUUID(),
    });
    if (error) {
      setMessage(error.message);
      setSavingId(null);
      return false;
    } else {
      setOrders(current => current.map(order => order.id === selectedOrder.id
        ? {
          ...order,
          status: "pending",
          order_items: order.order_items.map(item =>
            item.status === "confirmed" && item.custom_item_type !== "BUFFET" ? { ...item, status: "pending" } : item
          ),
        }
        : order));
      if (showConfirmation) setMessage(tr(
          `Đã gửi ${draftQty} món tới bếp / bar.`,
          `${draftQty} Gerichte wurden an Küche / Bar gesendet.`,
        ));
      scheduleOperationsRefresh();
    }
    setSavingId(null);
    return true;
  }

  async function addCustomLine() {
    const name = customLine.name.trim();
    const normalizedPrice = customLine.price.trim().replace(",", ".");
    const priceCents = Math.round(Number(normalizedPrice) * 100);
    if (!name) {
      setMessage(tr("Vui lòng nhập tên món.", "Bitte Artikelnamen eingeben."));
      return;
    }
    if (!Number.isFinite(priceCents) || priceCents < 0) {
      setMessage(tr("Giá món không hợp lệ.", "Ungültiger Preis."));
      return;
    }
    setSavingId("custom-line");
    setMessage("");
    const orderId = await ensureOrder();
    if (!orderId) {
      setSavingId(null);
      return;
    }
    const { error } = await supabase.rpc("add_custom_pos_order_item", {
      p_order_id: orderId,
      p_name: name,
      p_unit_price: priceCents,
      p_quantity: customLine.quantity,
      p_item_type: customLine.itemType,
      p_kitchen_category: customLine.itemType === "DRINK" ? "BAR" : customLine.kitchenCategory,
      p_note: customLine.note.trim() || null,
    });
    if (error) {
      setMessage(error.message);
    } else {
      setCustomLineOpen(false);
      setCustomLine({ name: "", price: "", quantity: 1, itemType: "FOOD", kitchenCategory: "KITCHEN", note: "" });
      await refreshOperationsNow();
    }
    setSavingId(null);
  }

  async function setCustomQuantity(line: PosItem, quantity: number, note?: string | null) {
    if (draftWriteInFlight.current || savingId) return;
    draftWriteInFlight.current = true;
    setSavingId(line.id);
    setMessage("");
    try {
      const { error } = await supabase.rpc("set_custom_pos_order_item_quantity", {
        p_order_item_id: line.id,
        p_quantity: Math.max(0, quantity),
        p_note: note ?? null,
      });
      if (error) setMessage(error.message);
      await refreshOperationsNow();
    } finally {
      draftWriteInFlight.current = false;
      setSavingId(null);
    }
  }

  async function voidSubmittedItem(line: PosItem) {
    if (line.status === "confirmed") return;
    const reason = window.prompt(tr(
      "Nhập lý do hủy món đã gửi bếp/bar:",
      "Grund für die Stornierung eingeben:",
    ));
    if (!reason?.trim()) return;
    setSavingId(line.id);
    setMessage("");
    const { error } = await supabase.rpc("void_order_item", {
      p_order_item_id: line.id,
      p_quantity: line.quantity,
      p_reason: reason.trim(),
    });
    if (error) setMessage(error.message);
    else await refreshOperationsNow();
    setSavingId(null);
  }

  async function checkout() {
    if (!selectedOrder || !checkoutQuantity) return;
    setSavingId("checkout");
    setMessage("");
    const { data, error } = await supabase.rpc("checkout_order_items_safe", {
      p_order_id: selectedOrder.id,
      p_items: checkoutLines.map(line => ({
        order_item_id: line.item.id,
        quantity: line.quantity,
        discount_percent: line.discountPercent,
      })),
      p_payment_method: paymentMethod,
      p_discount_percent: discountMode === "percent" ? discount : 0,
      p_discount_amount: discountMode === "amount" ? appliedDiscount : 0,
      p_cash_given: paymentMethod === "cash" ? cashGivenCents : 0,
      p_idempotency_key: crypto.randomUUID(),
      p_terminal_id: window.localStorage.getItem("humami-terminal-id") ?? "WEB-POS",
    });
    if (error) {
      setMessage(error.message);
      setSavingId(null);
      return;
    }
    setCheckoutOpen(false);
    setDiscountMode("percent");
    setPaymentMode("full");
    setDiscount(0);
    setDiscountAmount("");
    setItemDiscounts({});
    setSplitQuantities({});
    setCashGiven("");
    if (closesOrder) {
      setMobileCart(false);
      setOrders(current => current.filter(order => order.id !== selectedOrder.id));
      setTables(current => current.map(table =>
        table.id === selectedOrder.table_id ? { ...table, status: "cleaning" } : table
      ));
      window.localStorage.removeItem("humami-pos-table");
      router.push("/tables");
      scheduleOperationsRefresh();
    } else {
      await refreshOperationsNow();
    }
    window.alert(tr(`Thanh toán thành công · Hóa đơn #${data.invoice_number}`, `Zahlung erfolgreich · Rechnung #${data.invoice_number}`));
    setSavingId(null);
  }

  function openCheckout() {
    const initialQuantities = Object.fromEntries((selectedOrder?.order_items ?? []).map(item => [item.id, 0]));
    setPaymentMode("full");
    setItemDiscounts({});
    setSplitQuantities(initialQuantities);
    setDiscountMode("percent");
    setDiscount(0);
    setDiscountAmount("");
    setCashGiven("");
    setMessage("");
    setCheckoutOpen(true);
  }

  async function closeCheckout() {
    setCheckoutOpen(false);
    if (!selectedOrder?.id) return;
    const { error } = await supabase.rpc("cancel_session_payment", { p_order_id: selectedOrder.id });
    if (error) setMessage(error.message);
    else scheduleOperationsRefresh();
  }

  async function prepareCheckout() {
    if (draftWriteInFlight.current) return;
    if (!billQuantity) return;
    if (draftQty > 0 && !(await submitKitchen(false))) return;
    const { error } = await supabase.rpc("request_session_payment", { p_order_id: selectedOrder?.id });
    if (error) {
      setMessage(error.message);
      return;
    }
    await printProvisional(false);
    openCheckout();
  }

  function openTableAction(action: "transfer" | "split") {
    setMessage("");
    setTargetTableId("");
    setTableSplitQuantities({});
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
    if (!selectedOrder || !targetTableId) return;
    setSavingId("table-action");
    const selectedItems = selectedOrder.order_items
      .filter(item => item.custom_item_type !== "BUFFET")
      .map(item => ({ item, quantity: Math.min(item.quantity, Math.max(0, tableSplitQuantities[item.id] ?? 0)) }))
      .filter(entry => entry.quantity > 0);
    if (!selectedItems.length) {
      setSavingId(null);
      return;
    }
    const { error } = await supabase.rpc("split_order_items_to_table", {
      p_order_id: selectedOrder.id,
      p_items: selectedItems.map(({ item, quantity }) => ({ order_item_id: item.id, quantity })),
      p_target_table_id: targetTableId,
    });
    if (error) {
      setMessage(error.message);
    } else {
      setTableAction(null);
      setTableSplitQuantities({});
      await refreshOperationsNow();
    }
    setSavingId(null);
  }

  async function printProvisional(showConfirmation = true) {
    if (!selectedOrder?.order_items.length) return;
    setSavingId("provisional");
    setMessage("");
    const { data, error } = await supabase.from("print_jobs").insert({
      job_type: "provisional",
      station: "CASHIER",
      order_id: selectedOrder.id,
      idempotency_key: `provisional:${selectedOrder.id}:${crypto.randomUUID()}`,
      payload: {
        order_number: selectedOrder.order_number,
        created_at: selectedOrder.created_at,
        table: selectedTable?.number,
        subtotal: total,
        items: selectedOrder.order_items.map(item => ({
          name: item.custom_name ?? item.menu_item?.name,
          name_de: item.custom_name_de ?? item.menu_item?.name_de,
          quantity: item.quantity,
          unit_price: item.unit_price,
          line_total: item.quantity * item.unit_price,
          note: item.note,
        })),
      },
    }).select("id").single();
    if (error) setMessage(error.message);
    else if (showConfirmation) setMessage(tr(`Đã xếp hàng in tạm tính · Job ${data.id}`, `Proforma-Druck eingereiht · Job ${data.id}`));
    setSavingId(null);
  }

  function tableSummary(table: TableRow) {
    const order = orders.find(entry => entry.table_id === table.id);
    const quantity = (order?.order_items ?? []).filter(item => item.custom_item_type !== "BUFFET").reduce((sum, item) => sum + item.quantity, 0);
    const amount = (order?.order_items ?? []).reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
    return { order, quantity, amount };
  }

  if (!operationsReady) {
    return <main className="pos-shell pos-loading-shell"><span className="brand">HUMAMI<span>●</span></span><p>{tr("Đang mở khu vực bán hàng…", "Kassenbereich wird geöffnet…")}</p></main>;
  }

  if (!selectedTable || operationsError) {
    const available = tables.filter(table => table.status === "available").length;
    const occupied = tables.filter(table => table.status === "occupied").length;
    const paying = tables.filter(table => table.status === "paying" || table.status === "cleaning").length;
    return (
      <main className="pos-shell pos-floor-shell">
        <header className="pos-topbar">
          <div><span className="pos-brand">HUMAMI</span><span className="pos-mode">POINT OF SALE</span></div>
          <div className="pos-user"><LanguageSwitcher /><span>{staff?.name} · {staff?.role}</span><button onClick={signOut}><LogOut size={16} /></button></div>
        </header>
        <section className="pos-table-page">
          <div className="pos-page-head">
            <div><p className="section-kicker">Floor map</p><h1>{tr("Quản lý bàn", "Tischverwaltung")}</h1></div>
            <div className="pos-table-stats"><span><b>{operationsError === "tables" ? "—" : tables.length}</b>{tr("Tổng", "Gesamt")}</span><span><b>{operationsError === "tables" ? "—" : available}</b>{tr("Trống", "Frei")}</span><span><b>{operationsError === "tables" ? "—" : occupied}</b>{tr("Phục vụ", "Bedienung")}</span><span><b>{operationsError === "tables" ? "—" : paying}</b>{tr("Chờ dọn", "Reinigung")}</span></div>
          </div>
          {operationsError && <div className="pos-load-error" role="alert">
            <p>{operationsError === "tables"
              ? tr("Chưa tải được danh sách bàn. Vui lòng thử lại.", "Die Tischliste konnte nicht geladen werden. Bitte erneut versuchen.")
              : tr("Chưa tải được món và hóa đơn của các bàn. Vui lòng thử lại trước khi tiếp tục thao tác.", "Artikel und Rechnungen konnten nicht geladen werden. Bitte vor weiteren Aktionen erneut versuchen.")}</p>
            <button type="button" className="primary-btn" onClick={() => void refreshOperationsNow()}>{tr("Thử lại", "Erneut versuchen")}</button>
          </div>}
          <div className="pos-table-grid">
            {tables.map(table => {
              const summary = tableSummary(table);
              const status = table.status;
              return (
                <button className={`pos-table-tile ${status}`} key={table.id} disabled={Boolean(operationsError)} onClick={() => handleTableClick(table, status !== "available")}>
                  <div className="pos-table-tile-head"><strong>{table.label || table.number}</strong><span>{status === "available" ? tr("TRỐNG", "FREI") : status === "occupied" ? tr("PHỤC VỤ", "BEDIENUNG") : tr("CHỜ DỌN", "REINIGUNG")}</span></div>
                  {status === "available"
                    ? <div className="pos-empty-table"><small>{tr("Sẵn sàng phục vụ", "Bereit")}</small><i><Plus size={20} /></i></div>
                    : operationsError
                      ? <div className="pos-busy-table"><small>{tr("Dữ liệu món chưa sẵn sàng", "Artikeldaten nicht verfügbar")}</small></div>
                      : <div className="pos-busy-table"><small><Utensils size={14} /> {summary.quantity} {tr("món", "Gerichte")}</small><b>{money(summary.amount)}</b></div>}
                </button>
              );
            })}
          </div>
        </section>
        {openingTable && !operationsError && <div className="modal-backdrop" onClick={() => setOpeningTable(null)}>
          <section className="pos-checkout-modal pos-open-table-modal" onClick={event => event.stopPropagation()}>
            <header><div><p>TABLE SESSION</p><h2>{tr("Mở bàn", "Tisch öffnen")} {openingTable.label || openingTable.number}</h2></div><button onClick={() => setOpeningTable(null)}><X size={18} /></button></header>
            {!buffetGuestTypes.length || !buffetTimeSlots.length ? <div className="open-table-config-missing"><b>{tr("Chưa có cấu hình buffet", "Buffet noch nicht konfiguriert")}</b><span>{tr("Vào Cấu hình → Giá buffet để thêm nhóm khách, khung giờ và bảng giá.", "Unter Einstellungen → Buffetpreise Gruppen, Zeitfenster und Preise anlegen.")}</span></div> : <>
              <label className="pos-open-time-slot"><span>{tr("Khung giá", "Preiszeitfenster")}</span><select value={openingTimeSlotId} onChange={event => setOpeningTimeSlotId(event.target.value)}><option value="">{tr("Tự động theo giờ quán", "Automatisch nach Restaurantzeit")}{automaticTimeSlot ? ` · ${locale === "de" ? automaticTimeSlot.name_de || automaticTimeSlot.name_vi : automaticTimeSlot.name_vi}` : ` · ${tr("đang đồng bộ…", "wird synchronisiert…")}`}</option>{buffetTimeSlots.map(slot => <option value={slot.id} key={slot.id}>{locale === "de" ? slot.name_de || slot.name_vi : slot.name_vi} · {slot.start_time.slice(0, 5)}–{slot.end_time.slice(0, 5)}</option>)}</select></label>
              <div className="pos-open-guest-list">{buffetGuestTypes.map(guestType => {
                const count = openingGuestCounts[guestType.id] ?? 0;
                const price = openingTimeSlot ? buffetPriceMap.get(buffetPriceKey(guestType.id, openingTimeSlot.id)) : null;
                return <div key={guestType.id}><span><b>{locale === "de" ? guestType.name_de || guestType.name_vi : guestType.name_vi}</b><small>{price == null ? tr("Chọn khung giờ", "Zeitfenster wählen") : `${money(price)} / ${tr("người", "Person")}`}</small></span><div><button disabled={count <= 0} onClick={() => setOpeningGuestCounts(current => ({ ...current, [guestType.id]: Math.max(0, count - 1) }))}><Minus size={15} /></button><input aria-label={guestType.name_vi} type="number" min="0" max="99" value={count} onChange={event => setOpeningGuestCounts(current => ({ ...current, [guestType.id]: Math.max(0, Math.min(99, Number(event.target.value) || 0)) }))} /><button disabled={openingGuestTotal >= 99} onClick={() => setOpeningGuestCounts(current => ({ ...current, [guestType.id]: Math.min(99, count + 1) }))}><Plus size={15} /></button></div></div>;
              })}</div>
              <div className="open-table-price-summary"><span><small>{tr("Tổng khách", "Gäste gesamt")}</small><b>{openingGuestTotal}</b></span><span><small>{tr("Giá buffet", "Buffetpreis")}</small><b>{money(openingBuffetTotal)}</b></span></div>
              <div className="open-table-policy"><b>{openingGuestTotal * 5} {tr("món / vòng", "Artikel / Runde")}</b><span>{tr("Mỗi người 5 món · vòng mới sau 10 phút · gọi món trong 120 phút", "5 Artikel pro Gast · neue Runde nach 10 Minuten · 120 Minuten Bestellzeit")}</span></div>
            </>}
            {message && <p className="form-error">{message}</p>}
            <button className="primary-btn full" disabled={openingBusy || !openingGuestTotal || !buffetGuestTypes.length || !buffetTimeSlots.length || !openingTimeSlot} onClick={openTableForGuests}>{openingBusy ? tr("Đang mở…", "Wird geöffnet…") : tr("Xác nhận mở bàn", "Tisch öffnen")}</button>
          </section>
        </div>}
      </main>
    );
  }

  return (
    <main className="pos-shell pos-order-shell">
      <header className="pos-topbar">
        <div className="pos-order-title"><button onClick={() => router.push("/tables")}><ArrowLeft size={18} /></button><span><small>{tr("Đang phục vụ", "In Bedienung")}</small><b>{tr("Bàn", "Tisch")} {selectedTable.label || selectedTable.number}</b></span></div>
        <div className="pos-user"><LanguageSwitcher /><span>{staff?.name}</span><button onClick={signOut}><LogOut size={16} /></button></div>
      </header>
      <div className="pos-workspace">
        <section className="pos-menu-panel">
          <div className="pos-menu-tools">
            <div className="pos-search"><Search size={17} /><input placeholder={tr("Tìm món…", "Gericht suchen…")} value={query} onChange={event => setQuery(event.target.value)} /></div>
            <button className="pos-floor-button" onClick={() => router.push("/tables")}><Grid2X2 size={17} />{tr("Sơ đồ bàn", "Tischplan")}</button>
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
                  <button className="pos-food-photo" disabled={savingId !== null} style={menuItem.image_url ? { backgroundImage: `url("${menuItem.image_url}")` } : undefined} onClick={() => setQuantity(menuItem, (line?.quantity ?? 0) + 1)}>
                    {!menuItem.image_url && <Sparkles size={26} />}
                    {!!line?.quantity && <span>{line.quantity}</span>}
                  </button>
                  <div><h3>{name}</h3><footer><strong>{isBuffetSession ? menuItem.included_in_buffet !== false ? tr("Đã bao gồm", "Inklusive") : `+${money(menuItem.extra_price ?? 0)}` : money(menuItem.price)}</strong>{line
                    ? <div className="pos-qty"><button disabled={savingId === menuItem.id} onClick={() => setQuantity(menuItem, line.quantity - 1, line.note)}><Minus size={15} /></button><b>{line.quantity}</b><button disabled={savingId === menuItem.id} onClick={() => setQuantity(menuItem, line.quantity + 1, line.note)}><Plus size={15} /></button></div>
                    : <button className="pos-add" disabled={savingId === menuItem.id} onClick={() => setQuantity(menuItem, 1)}><Plus size={17} /></button>}</footer></div>
                </article>
              );
            })}
          </div>
        </section>
        <aside className={`pos-cart ${mobileCart ? "open" : ""}`}>
          <div className="pos-cart-head">
            <div><h2>{tr("Bàn", "Tisch")} {selectedTable.label || selectedTable.number}</h2><small>ORDER #{selectedOrder?.order_number ?? "—"}</small>{selectedOrder?.session?.guest_access_code && <p>{tr("Mã QR lượt này", "QR-Besuchscode")}: <strong>{selectedOrder.session.guest_access_code}</strong></p>}</div>
            <div className="pos-cart-head-actions">
              {!!selectedOrder?.session?.last_round_submitted_at && <button className="transfer-action" title={tr("Cho phép vòng mới", "Neue Runde freigeben")} onClick={overrideRoundWait}><Utensils size={19} /></button>}
              {!!selectedOrder?.order_items.length && <button className="transfer-action" title={tr("Chuyển bàn", "Tisch wechseln")} onClick={() => openTableAction("transfer")}><ArrowRightLeft size={19} /></button>}
              <button className="custom-action" title={tr("Món ngoài menu", "Außerhalb Speisekarte")} onClick={() => { setMessage(""); setCustomLineOpen(true); }}><ClipboardPlus size={19} /></button>
              {!!totalQty && <button className="split-action" title={tr("Tách bàn", "Tisch aufteilen")} onClick={() => openTableAction("split")}><Split size={19} /></button>}
            </div>
            <button className="pos-cart-mobile-close" onClick={() => setMobileCart(false)}>×</button>
          </div>
          <div className="pos-cart-lines">
            {!selectedOrder?.order_items.length && <div className="pos-cart-empty"><ShoppingCart size={28} /><p>{tr("Chưa có món nào", "Noch keine Gerichte")}</p></div>}
            {selectedOrder?.order_items.map(line => {
              const isBuffetCharge = line.custom_item_type === "BUFFET";
              const name = locale === "de" && line.custom_name_de ? line.custom_name_de : line.custom_name ?? (locale === "de" && line.menu_item?.name_de ? line.menu_item.name_de : line.menu_item?.name);
              const updateLine = (quantity: number, note?: string | null) => line.menu_item
                ? setQuantity(line.menu_item, quantity, note, line.id)
                : setCustomQuantity(line, quantity, note);
              return <div className={`pos-cart-line pos-cart-line-legacy ${line.custom_name && !isBuffetCharge ? "custom" : ""} ${isBuffetCharge ? "buffet-charge" : ""}`} key={line.id}>
                <div className="pos-cart-thumb" style={line.menu_item?.image_url ? { backgroundImage: `url("${line.menu_item.image_url}")` } : undefined}>{!line.menu_item?.image_url && (isBuffetCharge ? <CircleDollarSign size={17} /> : <Utensils size={17} />)}</div>
                <div className="pos-cart-line-info"><b>{name}</b><span>{isBuffetCharge ? <em className="buffet-line">{locale === "de" ? selectedOrder.session?.buffet_time_slot_name_de || selectedOrder.session?.buffet_time_slot_name : selectedOrder.session?.buffet_time_slot_name}</em> : line.custom_name && <em>{tr("Ngoài menu", "Sonderartikel")}</em>}{line.status === "confirmed" && <em className="new-item">+ {line.quantity} {tr("món mới", "neu")}</em>}</span>{!isBuffetCharge && <input className="pos-line-note" key={line.note ?? ""} readOnly={line.status !== "confirmed"} disabled={savingId !== null} maxLength={300} aria-label={tr(`Ghi chú cho ${name}`, `Notiz für ${name}`)} placeholder={line.status === "confirmed" ? tr("+ Ghi chú…", "+ Notiz…") : ""} defaultValue={line.note ?? ""} onBlur={event => {
                  const nextNote = event.currentTarget.value.trim() || null;
                  // Keep the last persisted note visible until the refresh
                  // confirms the write; a failed request must not look saved.
                  event.currentTarget.value = line.note ?? "";
                  if (line.status === "confirmed" && nextNote !== (line.note ?? null)) void updateLine(line.quantity, nextNote);
                }} />}</div>
                <div className="pos-cart-line-controls"><div>{isBuffetCharge ? <b>{line.quantity} × {money(line.unit_price)}</b> : line.status === "confirmed" ? <><button disabled={savingId !== null} onClick={() => updateLine(line.quantity - 1, line.note)}><Minus size={12} /></button><b>{String(line.quantity).padStart(2, "0")}</b><button disabled={savingId !== null} onClick={() => updateLine(line.quantity + 1, line.note)}><Plus size={12} /></button></> : <><b>{String(line.quantity).padStart(2, "0")}</b><button className="pos-void-line" disabled={savingId !== null} title={tr("Hủy món đã gửi", "Gesendeten Artikel stornieren")} onClick={() => voidSubmittedItem(line)}><Trash2 size={12} /></button></>}</div><strong>{money(line.quantity * line.unit_price)}</strong></div>
              </div>;
            })}
          </div>
          {message && <p className="pos-error">{message}</p>}
          {!!billQuantity && <><div className="pos-cart-billing"><span>{tr("Tạm tính", "Zwischensumme")}<b>{money(total)}</b></span><strong>{tr("Tổng cộng", "Gesamt")}<b>{money(total)}</b></strong></div>
            <div className="pos-cart-action-grid"><button disabled={!totalQty || savingId === "submit"} onClick={() => submitKitchen()}><Utensils size={17} />{tr("Gửi Bếp / Bar", "Küche / Bar")}</button><button disabled={savingId === "provisional"} onClick={() => printProvisional()}><Printer size={17} />{tr("Tạm tính", "Proforma")}</button></div>
            <div className="pos-primary-actions"><button className="pos-pay-button checkout" disabled={savingId === "submit" || savingId === "checkout"} onClick={prepareCheckout}><CircleDollarSign size={18} />{savingId === "submit" ? tr("Đang đồng bộ món…", "Artikel werden synchronisiert…") : tr("Thanh toán & in bill", "Bezahlen & Rechnung")}</button></div></>}
        </aside>
      </div>
      {!!billQuantity && <button className="pos-mobile-cart" onClick={() => setMobileCart(true)}><ShoppingCart size={19} /><span>{billQuantity}</span><b>{money(total)}</b></button>}
      {customLineOpen && <div className="pos-checkout-backdrop" onClick={() => setCustomLineOpen(false)}>
        <section className="pos-checkout-modal pos-custom-line-modal" onClick={event => event.stopPropagation()}>
          <header>
            <div><p>{tr("CHỈ THÊM VÀO BILL HIỆN TẠI", "NUR ZUR AKTUELLEN RECHNUNG")}</p><h2><ClipboardPlus size={25} />{tr("Món ngoài menu", "Sonderartikel")}</h2></div>
            <button onClick={() => setCustomLineOpen(false)}><X size={18} /></button>
          </header>
          <p className="pos-custom-line-intro">{tr(
            "Chỉ thêm vào bill hiện tại — không tạo món trong thực đơn hay trang quản lý.",
            "Nur zur aktuellen Rechnung – wird nicht in der Speisekarte gespeichert.",
          )}</p>
          <label className="pos-custom-field wide"><span>{tr("Tên món", "Artikelname")}</span><input autoFocus maxLength={120} placeholder={tr("VD: Phụ thu, món lẻ…", "z. B. Zuschlag, Sonderwunsch…")} value={customLine.name} onChange={event => setCustomLine({ ...customLine, name: event.target.value })} /></label>
          <div className="pos-custom-grid">
            <label className="pos-custom-field"><span>{tr("Giá (EUR)", "Preis (EUR)")}</span><input inputMode="decimal" placeholder="0,00" value={customLine.price} onChange={event => setCustomLine({ ...customLine, price: event.target.value })} /></label>
            <label className="pos-custom-field"><span>{tr("SL", "Menge")}</span><input type="number" min={1} max={99} value={customLine.quantity} onChange={event => setCustomLine({ ...customLine, quantity: Math.max(1, Math.min(99, Number(event.target.value) || 1)) })} /></label>
          </div>
          <label className="pos-custom-field wide"><span>{tr("Loại", "Typ")}</span><select value={customLine.itemType} onChange={event => {
            const itemType = event.target.value;
            setCustomLine({ ...customLine, itemType, kitchenCategory: itemType === "DRINK" ? "BAR" : customLine.kitchenCategory });
          }}><option value="FOOD">{tr("Đồ ăn (bếp)", "Speise (Küche)")}</option><option value="DRINK">{tr("Đồ uống (bar)", "Getränk (Bar)")}</option></select></label>
          <label className="pos-custom-field wide"><span>{tr("Nhóm in bếp", "Druckgruppe")}</span><select disabled={customLine.itemType === "DRINK"} value={customLine.itemType === "DRINK" ? "BAR" : customLine.kitchenCategory} onChange={event => setCustomLine({ ...customLine, kitchenCategory: event.target.value })}>{kitchenCategories.map(category => <option value={category.id} key={category.id}>{locale === "de" ? category.label_de : category.label_vi}</option>)}</select></label>
          {message && <p className="pos-error">{message}</p>}
          <footer>
            <button className="secondary" onClick={() => setCustomLineOpen(false)}>{tr("Hủy", "Abbrechen")}</button>
            <button className="primary" disabled={!customLine.name.trim() || savingId === "custom-line"} onClick={addCustomLine}>{savingId === "custom-line" ? "…" : tr("Thêm vào bill", "Zur Rechnung")}</button>
          </footer>
        </section>
      </div>}
      {tableAction && <div className="pos-checkout-backdrop" onClick={() => setTableAction(null)}>
        <section className="pos-checkout-modal pos-table-action-modal" onClick={event => event.stopPropagation()}>
          <header><div><p>TABLE ACTION · #{selectedOrder?.order_number}</p><h2>{tableAction === "transfer" ? tr("Chuyển bàn", "Tisch wechseln") : tr("Tách món", "Artikel teilen")}</h2></div><button onClick={() => setTableAction(null)}><X size={18} /></button></header>
          {tableAction === "split" && <div className="pos-split-items">
            <span>{tr("Chọn các món chuyển sang bàn khác", "Gerichte zum Verschieben auswählen")}</span>
            <div>{selectedOrder?.order_items.filter(line => line.custom_item_type !== "BUFFET").map(line => {
              const selectedQuantity = tableSplitQuantities[line.id] ?? 0;
              const name = locale === "de" && line.custom_name_de ? line.custom_name_de : line.custom_name ?? (locale === "de" && line.menu_item?.name_de ? line.menu_item.name_de : line.menu_item?.name);
              return <div className={selectedQuantity > 0 ? "selected" : ""} key={line.id}>
                <i>{selectedQuantity > 0 && <Check size={14} />}</i><b>{name}</b><small>{line.quantity} × {money(line.unit_price)}</small>
                <span className="pos-qty">
                  <button disabled={selectedQuantity === 0} onClick={() => setTableSplitQuantities(current => ({ ...current, [line.id]: Math.max(0, selectedQuantity - 1) }))}><Minus size={14} /></button>
                  <strong>{selectedQuantity}</strong>
                  <button disabled={selectedQuantity >= line.quantity} onClick={() => setTableSplitQuantities(current => ({ ...current, [line.id]: Math.min(line.quantity, selectedQuantity + 1) }))}><Plus size={14} /></button>
                </span>
              </div>;
            })}</div>
          </div>}
          <label className="pos-checkout-field"><span>{tr("Bàn đích", "Zieltisch")}</span><select value={targetTableId} onChange={event => setTargetTableId(event.target.value)}><option value="">{tr("Chọn bàn…", "Tisch wählen…")}</option>{tables.filter(table => table.id !== selectedTableId && table.status === "available").map(table => <option value={table.id} key={table.id}>{tr("Bàn", "Tisch")} {table.label || table.number}</option>)}</select></label>
          {message && <p className="pos-error">{message}</p>}
          <button className="pos-confirm-payment" disabled={!targetTableId || (tableAction === "split" && !Object.values(tableSplitQuantities).some(quantity => quantity > 0)) || savingId === "table-action"} onClick={tableAction === "transfer" ? transferTable : splitItemsToTable}>{savingId === "table-action" ? "…" : tableAction === "transfer" ? tr("Xác nhận chuyển bàn", "Tischwechsel bestätigen") : tr(`Tách ${Object.values(tableSplitQuantities).reduce((sum, quantity) => sum + quantity, 0)} món`, `${Object.values(tableSplitQuantities).reduce((sum, quantity) => sum + quantity, 0)} Artikel verschieben`)}<ArrowRightLeft size={18} /></button>
        </section>
      </div>}
      {checkoutOpen && <div className="pos-checkout-backdrop" onClick={() => void closeCheckout()}>
        <section className="pos-checkout-modal" onClick={event => event.stopPropagation()}>
          <header><div><p>CHECKOUT · #{selectedOrder?.order_number}</p><h2>{tr("Thanh toán", "Bezahlen")}</h2></div><button onClick={() => void closeCheckout()}><X size={18} /></button></header>
          <div className="pos-payment-methods">
            <button className={paymentMethod === "cash" ? "active" : ""} onClick={() => setPaymentMethod("cash")}><Banknote size={21} /><span>{tr("Tiền mặt", "Bar")}</span></button>
            <button className={paymentMethod === "card" ? "active" : ""} onClick={() => setPaymentMethod("card")}><CreditCard size={21} /><span>{tr("Thẻ", "Karte")}</span></button>
          </div>
          <div className="pos-payment-mode">
            <button className={paymentMode === "full" ? "active" : ""} onClick={() => setPaymentMode("full")}>{tr("Toàn bộ bill", "Gesamte Rechnung")}</button>
            <button className={paymentMode === "split" ? "active" : ""} onClick={() => setPaymentMode("split")}>{tr("Thanh toán tách", "Teilzahlung")}</button>
          </div>
          <div className="pos-checkout-items">
            {(selectedOrder?.order_items ?? []).map(line => {
              const name = locale === "de" && line.custom_name_de ? line.custom_name_de : line.custom_name ?? (locale === "de" && line.menu_item?.name_de ? line.menu_item.name_de : line.menu_item?.name);
              const selectedQuantity = paymentMode === "full" ? line.quantity : splitQuantities[line.id] ?? 0;
              return <article className={selectedQuantity ? "selected" : ""} key={line.id}>
                <div><b>{name}</b><small>{money(line.unit_price)} · {tr("có", "vorhanden")} {line.quantity}</small></div>
                {paymentMode === "split" && <div className="pos-split-qty">
                  <button onClick={() => setSplitQuantities(current => ({ ...current, [line.id]: Math.max(0, (current[line.id] ?? 0) - 1) }))}><Minus size={12} /></button>
                  <b>{selectedQuantity}</b>
                  <button onClick={() => setSplitQuantities(current => ({ ...current, [line.id]: Math.min(line.quantity, (current[line.id] ?? 0) + 1) }))}><Plus size={12} /></button>
                </div>}
                <label><span>{tr("Giảm", "Rabatt")}</span><input type="number" min="0" max="100" value={itemDiscounts[line.id] ?? 0} onChange={event => setItemDiscounts(current => ({ ...current, [line.id]: Math.min(100, Math.max(0, Number(event.target.value) || 0)) }))} /><i>%</i></label>
              </article>;
            })}
          </div>
          <div className="pos-discount-switch" aria-label={tr("Kiểu giảm giá", "Rabattart")}>
            <button className={discountMode === "percent" ? "active" : ""} onClick={() => setDiscountMode("percent")}>{tr("Theo phần trăm", "Prozent")} · %</button>
            <button className={discountMode === "amount" ? "active" : ""} onClick={() => setDiscountMode("amount")}>{tr("Theo số tiền", "Betrag")} · €</button>
          </div>
          {discountMode === "percent"
            ? <label className="pos-checkout-field"><span>{tr("Giảm giá hóa đơn", "Rechnungsrabatt")}</span><div><input type="number" min="0" max="100" value={discount} onChange={event => setDiscount(Math.min(100, Math.max(0, Number(event.target.value))))} /><b>%</b></div></label>
            : <label className="pos-checkout-field"><span>{tr("Số tiền giảm", "Rabattbetrag")}</span><div><input inputMode="decimal" placeholder="0,00" value={discountAmount} onChange={event => setDiscountAmount(event.target.value)} /><b>EUR</b></div></label>}
          {paymentMethod === "cash" && <>
            <label className="pos-checkout-field"><span>{tr("Tiền khách đưa", "Gegebener Betrag")}</span><div><input type="number" min="0" step="0.01" placeholder={(payableTotal / 100).toFixed(2)} value={cashGiven} onChange={event => setCashGiven(event.target.value)} /><b>EUR</b></div></label>
            <div className="pos-tender-suggestions">{tenderSuggestions.map(value => <button key={value} onClick={() => setCashGiven((value / 100).toFixed(2))}>{money(value)}</button>)}</div>
          </>}
          <div className="pos-checkout-totals">
            <span>{tr("Tạm tính phần chọn", "Ausgewählte Summe")}<b>{money(checkoutSubtotal)}</b></span>
            <span>{tr("Giảm từng món", "Artikelrabatt")}<b>− {money(itemDiscountTotal)}</b></span>
            <span>{tr("Giảm toàn bill", "Rechnungsrabatt")}<b>− {money(appliedDiscount)}</b></span>
            <strong>{tr("Tổng phải trả", "Zu zahlen")}<b>{money(payableTotal)}</b></strong>
            {paymentMethod === "cash" && cashGivenCents >= payableTotal && <span>{tr("Tiền thừa", "Rückgeld")}<b>{money(cashGivenCents - payableTotal)}</b></span>}
          </div>
          {message && <p className="pos-error">{message}</p>}
          <button className="pos-confirm-payment" disabled={!checkoutQuantity || savingId === "checkout" || (paymentMethod === "cash" && cashGivenCents < payableTotal)} onClick={checkout}>{savingId === "checkout" ? "…" : tr(`Thanh toán ${checkoutQuantity} mục`, `${checkoutQuantity} Positionen bezahlen`)}<strong>{money(payableTotal)}</strong></button>
        </section>
      </div>}
    </main>
  );
}

export default function PosPage() {
  return <PosWorkspace />;
}
