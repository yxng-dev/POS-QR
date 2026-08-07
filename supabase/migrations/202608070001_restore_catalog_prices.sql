-- Restore classic à-la-carte pricing. Catalog prices remain the source of
-- truth; completed invoice snapshots are intentionally left untouched.
drop trigger if exists set_buffet_menu_price on public.order_items;

update public.order_items oi
set unit_price = mi.price,
    updated_at = now()
from public.menu_items mi,
     public.orders o
where oi.menu_item_id = mi.id
  and oi.order_id = o.id
  and o.status not in ('paid', 'cancelled')
  and oi.status <> 'cancelled'
  and oi.unit_price is distinct from mi.price;

notify pgrst, 'reload schema';
