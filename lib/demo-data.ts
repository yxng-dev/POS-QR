import type { Category, MenuItem, Order } from "./types";

export const demoCategories: Category[] = [
  { id: "cat-signature", name: "Món đặc trưng", sort_order: 1 },
  { id: "cat-main", name: "Món chính", sort_order: 2 },
  { id: "cat-drink", name: "Đồ uống", sort_order: 3 },
];

export const demoMenu: MenuItem[] = [
  { id: "m1", category_id: "cat-signature", name: "Phở bò Mộc", price: 79000, description: "Nước dùng ủ 12 giờ, bò tái, gầu mềm và rau thơm.", image_url: "https://images.unsplash.com/photo-1582878826629-29b7ad1cdc43?auto=format&fit=crop&w=900&q=80", is_available: true },
  { id: "m2", category_id: "cat-signature", name: "Cơm gà nướng", price: 85000, description: "Gà nướng sả, cơm lá dứa và rau củ theo mùa.", image_url: "https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=900&q=80", is_available: true },
  { id: "m3", category_id: "cat-main", name: "Bún chả Hà Nội", price: 75000, description: "Thịt nướng than, nước chấm chua ngọt và rau sống.", image_url: "https://images.unsplash.com/photo-1529692236671-f1f6cf9683ba?auto=format&fit=crop&w=900&q=80", is_available: true },
  { id: "m4", category_id: "cat-main", name: "Gỏi cuốn tôm", price: 59000, description: "Tôm tươi, bún, rau thơm và sốt đậu phộng.", image_url: "https://images.unsplash.com/photo-1625938144755-652e08e359b7?auto=format&fit=crop&w=900&q=80", is_available: true },
  { id: "m5", category_id: "cat-drink", name: "Cà phê sữa đá", price: 39000, description: "Cà phê rang đậm, sữa đặc và đá viên.", image_url: "https://images.unsplash.com/photo-1592663527359-cf6642f54cff?auto=format&fit=crop&w=900&q=80", is_available: true },
  { id: "m6", category_id: "cat-drink", name: "Trà đào cam sả", price: 49000, description: "Trà đen, đào giòn, cam vàng và sả tươi.", image_url: "https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=900&q=80", is_available: true },
];

export const demoOrders: Order[] = [
  { id: "DEMO-1042", table_id: "t8", status: "pending", created_at: new Date(Date.now() - 4 * 60000).toISOString(), table: { number: 8 }, order_items: [{ id: "i1", quantity: 2, note: "1 tô không hành", status: "pending", menu_item: { name: "Phở bò Mộc" } }, { id: "i2", quantity: 1, note: null, status: "pending", menu_item: { name: "Trà đào cam sả" } }] },
  { id: "DEMO-1041", table_id: "t3", status: "cooking", created_at: new Date(Date.now() - 12 * 60000).toISOString(), table: { number: 3 }, order_items: [{ id: "i3", quantity: 2, note: "Gà nướng kỹ", status: "cooking", menu_item: { name: "Cơm gà nướng" } }] },
  { id: "DEMO-1039", table_id: "t5", status: "ready", created_at: new Date(Date.now() - 18 * 60000).toISOString(), table: { number: 5 }, order_items: [{ id: "i4", quantity: 1, note: null, status: "ready", menu_item: { name: "Bún chả Hà Nội" } }, { id: "i5", quantity: 2, note: null, status: "ready", menu_item: { name: "Cà phê sữa đá" } }] },
];
