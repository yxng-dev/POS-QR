-- Configurable buffet menus per guest type.
-- Existing and newly-created guest types/menu items start with every item
-- enabled so the migration is backwards compatible. Admins can then replace
-- the complete assignment matrix from Settings -> Buffet pricing.

create table if not exists public.buffet_guest_type_menu_items (
  guest_type_id uuid not null references public.buffet_guest_types(id) on delete cascade,
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (guest_type_id, menu_item_id)
);

create index if not exists buffet_guest_type_menu_items_menu_idx
  on public.buffet_guest_type_menu_items(menu_item_id, guest_type_id);

alter table public.buffet_guest_type_menu_items enable row level security;

drop policy if exists "public reads buffet guest menus" on public.buffet_guest_type_menu_items;
create policy "public reads buffet guest menus" on public.buffet_guest_type_menu_items
  for select to anon, authenticated using (true);

drop policy if exists "admins manage buffet guest menus" on public.buffet_guest_type_menu_items;
create policy "admins manage buffet guest menus" on public.buffet_guest_type_menu_items
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "public reads active buffet guest types" on public.buffet_guest_types;
create policy "public reads active buffet guest types" on public.buffet_guest_types
  for select to anon using (is_active);

insert into public.buffet_guest_type_menu_items(guest_type_id, menu_item_id)
select guest_type.id, menu_item.id
from public.buffet_guest_types guest_type
cross join public.menu_items menu_item
on conflict (guest_type_id, menu_item_id) do nothing;

create or replace function public.seed_buffet_menu_for_guest_type()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.buffet_guest_type_menu_items(guest_type_id, menu_item_id)
  select new.id, menu_item.id from public.menu_items menu_item
  on conflict (guest_type_id, menu_item_id) do nothing;
  return new;
end;
$$;

drop trigger if exists seed_buffet_menu_for_guest_type on public.buffet_guest_types;
create trigger seed_buffet_menu_for_guest_type
after insert on public.buffet_guest_types
for each row execute function public.seed_buffet_menu_for_guest_type();

create or replace function public.seed_buffet_guest_types_for_menu_item()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.buffet_guest_type_menu_items(guest_type_id, menu_item_id)
  select guest_type.id, new.id from public.buffet_guest_types guest_type
  on conflict (guest_type_id, menu_item_id) do nothing;
  return new;
end;
$$;

drop trigger if exists seed_buffet_guest_types_for_menu_item on public.menu_items;
create trigger seed_buffet_guest_types_for_menu_item
after insert on public.menu_items
for each row execute function public.seed_buffet_guest_types_for_menu_item();

create or replace function public.replace_buffet_guest_menu_assignments(p_assignments jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_assignments is null or jsonb_typeof(p_assignments) <> 'array' then
    raise exception 'Assignments must be a JSON array';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_assignments) as assignment(guest_type_id uuid, menu_item_id uuid)
    where assignment.guest_type_id is null or assignment.menu_item_id is null
  ) then raise exception 'Invalid buffet menu assignment'; end if;

  delete from public.buffet_guest_type_menu_items;
  insert into public.buffet_guest_type_menu_items(guest_type_id, menu_item_id)
  select distinct assignment.guest_type_id, assignment.menu_item_id
  from jsonb_to_recordset(p_assignments) as assignment(guest_type_id uuid, menu_item_id uuid)
  join public.buffet_guest_types guest_type on guest_type.id = assignment.guest_type_id
  join public.menu_items menu_item on menu_item.id = assignment.menu_item_id
  on conflict (guest_type_id, menu_item_id) do nothing;
end;
$$;

revoke execute on function public.replace_buffet_guest_menu_assignments(jsonb) from public;
grant execute on function public.replace_buffet_guest_menu_assignments(jsonb) to authenticated;

notify pgrst, 'reload schema';
