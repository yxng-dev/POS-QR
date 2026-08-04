alter table public.menu_items
  add column if not exists included_in_buffet boolean not null default true,
  add column if not exists extra_price integer not null default 0 check (extra_price >= 0);

create or replace function public.apply_buffet_menu_price()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  menu_row public.menu_items;
begin
  if new.menu_item_id is null then return new; end if;
  select * into menu_row from public.menu_items where id = new.menu_item_id;
  if menu_row.id is null then raise exception 'Menu item not found'; end if;
  new.unit_price := case
    when menu_row.included_in_buffet then 0
    else menu_row.extra_price
  end;
  return new;
end;
$$;

drop trigger if exists set_buffet_menu_price on public.order_items;
create trigger set_buffet_menu_price
before insert on public.order_items
for each row execute function public.apply_buffet_menu_price();

comment on column public.menu_items.included_in_buffet is
  'True for regular buffet items. False means the item has a per-portion surcharge.';
comment on column public.menu_items.extra_price is
  'Per-portion surcharge in euro cents when included_in_buffet is false.';
