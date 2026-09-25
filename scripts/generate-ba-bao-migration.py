"""Generate the BA BAO catalog migration from reviewed JSON."""
import hashlib
import json
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
items = json.loads((root / "data/ba-bao-menu.json").read_text(encoding="utf-8"))
output = root / "supabase/migrations/202609250001_ba_bao_menu.sql"

categories = [
    ("buffet-sushi", "Buffet · Sushi", "Buffet · Sushi"),
    ("buffet-warm", "Buffet · Món nóng", "Buffet · Warme Gerichte"),
    ("buffet-dessert", "Buffet · Tráng miệng", "Buffet · Dessert"),
    ("ala-starters", "À la carte · Khai vị", "À la carte · Vorspeisen & Tacos"),
    ("ala-mains", "À la carte · Món chính", "À la carte · Hauptgerichte"),
    ("ala-sushi", "Signature Sushi", "Signature Sushi"),
    ("sushi-sets", "Sushi Set", "Sushi-Menüs"),
    ("ala-dessert", "À la carte · Tráng miệng", "À la carte · Desserts"),
    ("soft-drinks", "Nước & nước ngọt", "Wasser · Softdrinks · Säfte"),
    ("lemonades", "Lemonade", "Hausgemachte Limonaden"),
    ("cocktails", "Cocktail & Spritz", "Cocktails & Spritz"),
    ("spirits", "Rượu mạnh & Longdrink", "Spirituosen & Longdrinks"),
    ("beer-wine", "Bia & rượu vang", "Bier & Wein"),
    ("tea-coffee", "Sake · Trà · Cà phê", "Sake · Tee · Kaffee"),
]

def stable_uuid(value):
    raw = bytearray(hashlib.sha256(f"ba-bao-menu-2026/{value}".encode()).digest()[:16])
    raw[6] = (raw[6] & 15) | 80
    raw[8] = (raw[8] & 63) | 128
    value = raw.hex()
    return f"{value[:8]}-{value[8:12]}-{value[12:16]}-{value[16:20]}-{value[20:]}"

def q(value):
    return "null" if value is None else "'" + str(value).replace("'", "''") + "'"

category_ids = {code: stable_uuid("category/" + code) for code, _, _ in categories}
if len(set(item["code"] for item in items)) != len(items):
    raise ValueError("Duplicate menu codes")
if any(item["category"] not in category_ids for item in items):
    raise ValueError("Unknown menu category")

category_values = ",\n".join(
    f"  ({q(category_ids[code])}::uuid, {q(name)}, {q(name_de)}, {index})"
    for index, (code, name, name_de) in enumerate(categories, 1)
)
category_order = {code: index for index, (code, _, _) in enumerate(categories)}
items.sort(key=lambda item: (category_order[item["category"]], int(re.search(r"\d+", item["code"]).group())))
order_by_category = {}
item_values = []
for item in items:
    category = item["category"]
    order_by_category[category] = order_by_category.get(category, 0) + 1
    fields = [
        q(stable_uuid("item/" + item["code"])) + "::uuid",
        q(category_ids[category]) + "::uuid",
        q(item["name"]), q(item["name_de"]), str(item["price"]),
        q(item["description_de"]), q(item["item_type"]),
        q("BAR" if item["item_type"] == "DRINK" else "KITCHEN"),
        q(item["buffet_availability"]),
        "true" if item["included_in_buffet"] else "false",
        str(item["extra_price"]), str(order_by_category[category]),
    ]
    item_values.append("  (" + ", ".join(fields) + ")")

base = (root / "supabase/migrations/202609100001_read_performance.sql").read_text(encoding="utf-8")
def function(name):
    match = re.search(r"create function public\." + re.escape(name) + r"\(.*?\$\$;", base, re.S)
    if not match:
        raise ValueError("Missing function " + name)
    return match.group().replace("create function", "create or replace function", 1)

tablet_state = function("get_tablet_state")
marker = "'buffet_time_slot_name_de', session_row.buffet_time_slot_name_de, 'buffet_guests'"
if marker not in tablet_state:
    raise ValueError("Tablet state changed")
tablet_state = tablet_state.replace(
    marker,
    "'buffet_time_slot_name_de', session_row.buffet_time_slot_name_de, 'buffet_time_slot_id', session_row.buffet_time_slot_id, 'buffet_guests'",
)
guest_menu = function("get_guest_menu")
changes = [
    ("from public.categories), '[]'::jsonb)", "from public.categories where archived_at is null), '[]'::jsonb)"),
    ("'included_in_buffet', m.included_in_buffet, 'extra_price', m.extra_price,", "'included_in_buffet', m.included_in_buffet, 'extra_price', m.extra_price, 'buffet_availability', m.buffet_availability,"),
    ("order by m.name, m.id) from public.menu_items m where m.is_available", "order by m.sort_order, m.name, m.id) from public.menu_items m where m.is_available and m.archived_at is null"),
]
for old, new in changes:
    if old not in guest_menu:
        raise ValueError("Guest menu changed: " + old)
    guest_menu = guest_menu.replace(old, new)

sql = """-- Replace the catalog with BA_BAO_MENU.docx (2026-09-25).
-- Preserve historical line-item names and prices, but remove links to deleted menu rows.
begin;

alter table public.categories add column if not exists archived_at timestamptz;
alter table public.menu_items
  add column if not exists archived_at timestamptz,
  add column if not exists sort_order integer not null default 9999,
  add column if not exists buffet_availability text not null default 'BOTH';
alter table public.menu_items drop constraint if exists menu_items_buffet_availability_check;
alter table public.menu_items add constraint menu_items_buffet_availability_check
  check (buffet_availability in ('BOTH', 'DINNER', 'HALF', 'NONE'));

create temporary table ba_bao_categories (
  id uuid primary key, name text not null, name_de text not null, sort_order integer not null
) on commit drop;
insert into ba_bao_categories values
""" + category_values + """;

create temporary table ba_bao_items (
  id uuid primary key, category_id uuid not null, name text not null, name_de text not null,
  price integer not null, description_de text, item_type text not null,
  kitchen_category text not null, buffet_availability text not null,
  included_in_buffet boolean not null, extra_price integer not null, sort_order integer not null
) on commit drop;
insert into ba_bao_items values
""" + ",\n".join(item_values) + """;

-- Keep historical orders readable after severing their menu references.
update public.order_items oi set
  custom_name = coalesce(nullif(btrim(oi.custom_name), ''), m.name),
  custom_name_de = coalesce(nullif(btrim(oi.custom_name_de), ''), nullif(btrim(m.name_de), ''), m.name),
  custom_item_type = coalesce(nullif(btrim(oi.custom_item_type), ''), m.item_type),
  custom_kitchen_category = coalesce(nullif(btrim(oi.custom_kitchen_category), ''), m.kitchen_category),
  menu_item_id = null
from public.menu_items m
where oi.menu_item_id = m.id
  and not exists (select 1 from public.app_settings where key = 'ba_bao_menu_import_20260925')
  and not exists (select 1 from ba_bao_items fresh where fresh.id = m.id);
update public.invoice_items ii set menu_item_id = null
where not exists (select 1 from public.app_settings where key = 'ba_bao_menu_import_20260925')
  and exists (select 1 from public.menu_items m where m.id = ii.menu_item_id
    and not exists (select 1 from ba_bao_items fresh where fresh.id = m.id));

-- Buffet assignments cascade from menu_items; orders and invoices are retained.
delete from public.menu_items m
where not exists (select 1 from public.app_settings where key = 'ba_bao_menu_import_20260925')
  and not exists (select 1 from ba_bao_items fresh where fresh.id = m.id);
delete from public.categories c
where not exists (select 1 from public.app_settings where key = 'ba_bao_menu_import_20260925')
  and not exists (select 1 from ba_bao_categories fresh where fresh.id = c.id)
  and not exists (select 1 from public.menu_items m where m.category_id = c.id);

insert into public.categories (id, name, name_de, sort_order, archived_at)
select id, name, name_de, sort_order, null from ba_bao_categories
where not exists (select 1 from public.app_settings where key = 'ba_bao_menu_import_20260925')
on conflict (id) do update set name = excluded.name, name_de = excluded.name_de,
  sort_order = excluded.sort_order, archived_at = null;

insert into public.menu_items (id, category_id, name, name_de, price, description_de,
  item_type, kitchen_category, buffet_availability, included_in_buffet, extra_price,
  sort_order, is_available, archived_at)
select id, category_id, name, name_de, price, description_de,
  item_type, kitchen_category, buffet_availability, included_in_buffet, extra_price,
  sort_order, true, null from ba_bao_items
where not exists (select 1 from public.app_settings where key = 'ba_bao_menu_import_20260925')
on conflict (id) do update set category_id = excluded.category_id, name = excluded.name,
  name_de = excluded.name_de, price = excluded.price, description_de = excluded.description_de,
  item_type = excluded.item_type, kitchen_category = excluded.kitchen_category,
  buffet_availability = excluded.buffet_availability,
  included_in_buffet = excluded.included_in_buffet, extra_price = excluded.extra_price,
  sort_order = excluded.sort_order, is_available = true, archived_at = null;

""" + tablet_state + "\n\n" + guest_menu + """

create or replace function public.enforce_buffet_menu_time_slot()
returns trigger language plpgsql security definer set search_path = '' as $$
declare menu_row public.menu_items; session_row public.dining_sessions;
begin
  if new.menu_item_id is null then return new; end if;
  select * into menu_row from public.menu_items where id = new.menu_item_id;
  select s.* into session_row from public.orders o
    join public.dining_sessions s on s.id = o.session_id where o.id = new.order_id;
  if session_row.is_buffet and menu_row.buffet_availability = 'DINNER'
    and session_row.buffet_time_slot_id is distinct from 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4'::uuid then
    raise exception 'This item is available for dinner buffet only';
  end if;
  return new;
end;
$$;
drop trigger if exists enforce_buffet_menu_time_slot on public.order_items;
create trigger enforce_buffet_menu_time_slot before insert or update of menu_item_id, order_id
on public.order_items for each row execute function public.enforce_buffet_menu_time_slot();

do $$
begin
  if not exists (select 1 from public.app_settings where key = 'ba_bao_menu_import_20260925')
    and (select count(*) from public.menu_items where archived_at is null) <> """ + str(len(items)) + """ then
    raise exception 'BA BAO menu count mismatch';
  end if;
end;
$$;

insert into public.app_settings(key, value)
values ('ba_bao_menu_import_20260925', '{"source":"BA_BAO_MENU.docx","item_count":310,"category_count":14}'::jsonb)
on conflict (key) do nothing;

commit;
notify pgrst, 'reload schema';
"""
output.write_text(sql, encoding="utf-8")
print(f"Wrote {output} ({len(items)} items, {len(categories)} categories)")
