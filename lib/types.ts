export type MenuItem = {
  id: string;
  source_item_id?: number | null;
  category_id: string;
  name: string;
  name_de?: string | null;
  price: number;
  included_in_buffet?: boolean;
  extra_price?: number;
  buffet_availability?: "BOTH" | "DINNER" | "HALF" | "NONE";
  sort_order?: number;
  archived_at?: string | null;
  buffet_guest_type_ids?: string[];
  description: string | null;
  description_de?: string | null;
  image_url: string | null;
  is_available: boolean;
  item_type?: "COMBO" | "FOOD" | "DRINK";
};

export type Category = { id: string; name: string; name_de?: string | null; sort_order: number; archived_at?: string | null };
export type BuffetGuestType = { id: string; name_vi: string; name_de?: string | null; sort_order: number; is_active?: boolean };
export type OrderStatus = "pending" | "confirmed" | "cooking" | "ready" | "served" | "paid" | "cancelled";

export type Order = {
  id: string;
  table_id: string;
  status: OrderStatus;
  created_at: string;
  table?: { number: string | number } | null;
  order_items?: Array<{
    id: string;
    quantity: number;
    note: string | null;
    status: OrderStatus;
    menu_item?: { name: string } | null;
  }>;
};
