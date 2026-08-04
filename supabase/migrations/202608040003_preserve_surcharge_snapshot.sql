create or replace function public.apply_buffet_menu_price()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  menu_row public.menu_items;
begin
  if new.menu_item_id is null then return new; end if;
  select * into menu_row from public.menu_items where id = new.menu_item_id;
  if menu_row.id is null then raise exception 'Menu item not found'; end if;

  -- New selections pass the catalog price. Copies made by transfer/split pass the
  -- already snapshotted order price and must remain unchanged.
  if new.unit_price is distinct from menu_row.price then return new; end if;

  new.unit_price := case
    when menu_row.included_in_buffet then 0
    else menu_row.extra_price
  end;
  return new;
end;
$$;
