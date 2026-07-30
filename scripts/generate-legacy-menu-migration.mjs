import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const input = path.join(root, "data", "legacy-menu.json");
const output = path.join(root, "supabase", "migrations", "202607300003_import_legacy_menu.sql");
const menu = JSON.parse(fs.readFileSync(input, "utf8"));

const q = (value) => `'${String(value ?? "").replaceAll("'", "''")}'`;
const categoryByType = {
  COMBO: "20000000-0000-0000-0000-000000000001",
  FOOD: "20000000-0000-0000-0000-000000000002",
  DRINK: "20000000-0000-0000-0000-000000000003",
};

const rows = menu.map((item) => {
  const type = ["COMBO", "FOOD", "DRINK"].includes(item.type) ? item.type : "FOOD";
  const price = Math.max(0, Math.round(Number(item.price) || 0));
  return `  (${Number(item.id)}, ${q(item.name)}, ${price}, ${q(type)}, ${q(type === "DRINK" ? "BAR" : "KITCHEN")}, ${q(categoryByType[type])}::uuid, ${item.image ? q(item.image) : "null"})`;
});

const sql = `alter table public.menu_items add column if not exists source_item_id integer;
alter table public.menu_items add column if not exists item_type text not null default 'FOOD';
alter table public.menu_items add column if not exists kitchen_category text not null default 'KITCHEN';
create unique index if not exists menu_items_source_item_id_idx on public.menu_items(source_item_id) where source_item_id is not null;
update public.menu_items set is_available = false where source_item_id is null;

insert into public.categories (id, name, name_de, sort_order) values
  ('20000000-0000-0000-0000-000000000001', 'Combo', 'Menüs & Combos', 1),
  ('20000000-0000-0000-0000-000000000002', 'Món ăn', 'Speisen', 2),
  ('20000000-0000-0000-0000-000000000003', 'Đồ uống', 'Getränke', 3)
on conflict (id) do update set name = excluded.name, name_de = excluded.name_de, sort_order = excluded.sort_order;

insert into public.menu_items (source_item_id, name, price, item_type, kitchen_category, category_id, image_url)
values
${rows.join(",\n")}
on conflict (source_item_id) where source_item_id is not null do update set
  name = excluded.name,
  price = excluded.price,
  item_type = excluded.item_type,
  kitchen_category = excluded.kitchen_category,
  category_id = excluded.category_id,
  image_url = coalesce(excluded.image_url, public.menu_items.image_url),
  is_available = true;
`;

fs.writeFileSync(output, sql, "utf8");
console.log(`Generated ${path.relative(root, output)} with ${menu.length} items.`);
