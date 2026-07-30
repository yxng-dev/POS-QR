import type { Category, MenuItem, Order } from "./types";

export const demoCategories: Category[] = [
  { id: "cat-signature", name: "Humami Signature", sort_order: 1 },
  { id: "cat-main", name: "Sushi & Sashimi", sort_order: 2 },
  { id: "cat-drink", name: "Getränke · Đồ uống", sort_order: 3 },
];

export const demoMenu: MenuItem[] = [
  { id: "m1", category_id: "cat-signature", name: "Humami Omakase 8", price: 349000, description: "8 miếng nigiri theo lựa chọn của đầu bếp · 8 Nigiri nach Wahl des Sushi-Meisters.", image_url: "https://images.unsplash.com/photo-1579871494447-9811cf80d66c?auto=format&fit=crop&w=900&q=80", is_available: true },
  { id: "m2", category_id: "cat-signature", name: "Aburi Salmon Roll", price: 189000, description: "Cá hồi khò, bơ, dưa leo và sốt miso · Flambierter Lachs, Avocado und Miso.", image_url: "https://images.unsplash.com/photo-1617196034796-73dfa7b1fd56?auto=format&fit=crop&w=900&q=80", is_available: true },
  { id: "m3", category_id: "cat-main", name: "Sashimi Moriawase", price: 279000, description: "Cá tươi tuyển chọn trong ngày · Täglich ausgewählte Sashimi-Variation.", image_url: "https://images.unsplash.com/photo-1534482421-64566f976cfa?auto=format&fit=crop&w=900&q=80", is_available: true },
  { id: "m4", category_id: "cat-main", name: "Ebi Tempura Maki", price: 159000, description: "Tôm tempura, mè rang và sốt unagi · Tempura-Garnele, Sesam und Unagi-Sauce.", image_url: "https://images.unsplash.com/photo-1615361200141-f45040f367be?auto=format&fit=crop&w=900&q=80", is_available: true },
  { id: "m5", category_id: "cat-drink", name: "Yuzu Soda", price: 69000, description: "Yuzu, soda và shiso · Yuzu, Soda und Shiso.", image_url: "https://images.unsplash.com/photo-1544145945-f90425340c7e?auto=format&fit=crop&w=900&q=80", is_available: true },
  { id: "m6", category_id: "cat-drink", name: "Genmaicha", price: 59000, description: "Trà xanh gạo rang Nhật Bản · Japanischer Grüntee mit geröstetem Reis.", image_url: "https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=900&q=80", is_available: true },
];

export const demoOrders: Order[] = [
  { id: "DEMO-1042", table_id: "t8", status: "pending", created_at: new Date(Date.now() - 4 * 60000).toISOString(), table: { number: 8 }, order_items: [{ id: "i1", quantity: 2, note: "1 phần không wasabi", status: "pending", menu_item: { name: "Humami Omakase 8" } }, { id: "i2", quantity: 1, note: null, status: "pending", menu_item: { name: "Yuzu Soda" } }] },
  { id: "DEMO-1041", table_id: "t3", status: "cooking", created_at: new Date(Date.now() - 12 * 60000).toISOString(), table: { number: 3 }, order_items: [{ id: "i3", quantity: 2, note: "Không mè", status: "cooking", menu_item: { name: "Ebi Tempura Maki" } }] },
  { id: "DEMO-1039", table_id: "t5", status: "ready", created_at: new Date(Date.now() - 18 * 60000).toISOString(), table: { number: 5 }, order_items: [{ id: "i4", quantity: 1, note: null, status: "ready", menu_item: { name: "Sashimi Moriawase" } }, { id: "i5", quantity: 2, note: null, status: "ready", menu_item: { name: "Genmaicha" } }] },
];
