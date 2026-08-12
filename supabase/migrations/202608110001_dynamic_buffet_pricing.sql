-- Dynamic buffet pricing by guest type and time slot.
-- Catalog items keep their reference price; buffet sessions snapshot the
-- applicable cover price and use only configured menu surcharges afterwards.

create table if not exists public.buffet_guest_types (
  id uuid primary key default gen_random_uuid(),
  name_vi text not null check (char_length(btrim(name_vi)) between 1 and 80),
  name_de text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.buffet_time_slots (
  id uuid primary key default gen_random_uuid(),
  name_vi text not null check (char_length(btrim(name_vi)) between 1 and 80),
  name_de text,
  start_time time not null,
  end_time time not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint buffet_time_slots_non_empty check (start_time <> end_time)
);

create table if not exists public.buffet_prices (
  guest_type_id uuid not null references public.buffet_guest_types(id) on delete cascade,
  time_slot_id uuid not null references public.buffet_time_slots(id) on delete cascade,
  price integer not null default 0 check (price >= 0),
  updated_at timestamptz not null default now(),
  primary key (guest_type_id, time_slot_id)
);

alter table public.dining_sessions
  add column if not exists is_buffet boolean not null default false,
  add column if not exists buffet_time_slot_id uuid references public.buffet_time_slots(id) on delete set null,
  add column if not exists buffet_time_slot_name text,
  add column if not exists buffet_time_slot_name_de text;

alter table public.order_items
  add column if not exists buffet_guest_type_id uuid references public.buffet_guest_types(id) on delete set null,
  add column if not exists buffet_time_slot_id uuid references public.buffet_time_slots(id) on delete set null;

create index if not exists buffet_guest_types_active_sort_idx
  on public.buffet_guest_types(is_active, sort_order);
create index if not exists buffet_time_slots_active_sort_idx
  on public.buffet_time_slots(is_active, sort_order);
create index if not exists order_items_buffet_guest_type_idx
  on public.order_items(buffet_guest_type_id) where buffet_guest_type_id is not null;

alter table public.buffet_guest_types enable row level security;
alter table public.buffet_time_slots enable row level security;
alter table public.buffet_prices enable row level security;

create policy "staff reads buffet guest types" on public.buffet_guest_types
  for select to authenticated using (public.is_staff());
create policy "admins manage buffet guest types" on public.buffet_guest_types
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "staff reads buffet time slots" on public.buffet_time_slots
  for select to authenticated using (public.is_staff());
create policy "admins manage buffet time slots" on public.buffet_time_slots
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "staff reads buffet prices" on public.buffet_prices
  for select to authenticated using (public.is_staff());
create policy "admins manage buffet prices" on public.buffet_prices
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.buffet_time_slots_overlap(
  a_start time, a_end time, b_start time, b_end time
)
returns boolean language sql immutable set search_path = '' as $$
  with seconds as (
    select extract(epoch from a_start)::integer as a_s,
      extract(epoch from a_end)::integer as a_e,
      extract(epoch from b_start)::integer as b_s,
      extract(epoch from b_end)::integer as b_e
  ), ranges as (
    select
      case when a_s < a_e
        then array[int4range(a_s, a_e, '[)')]
        else array[int4range(a_s, 86400, '[)'), int4range(0, a_e, '[)')]
      end as a_ranges,
      case when b_s < b_e
        then array[int4range(b_s, b_e, '[)')]
        else array[int4range(b_s, 86400, '[)'), int4range(0, b_e, '[)')]
      end as b_ranges
    from seconds
  )
  select exists (
    select 1 from ranges,
      unnest(a_ranges) as a(value),
      unnest(b_ranges) as b(value)
    where a.value && b.value
  );
$$;

create or replace function public.guard_buffet_time_slot_overlap()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not new.is_active then return new; end if;
  if exists (
    select 1 from public.buffet_time_slots slot
    where slot.id <> new.id and slot.is_active
      and public.buffet_time_slots_overlap(new.start_time, new.end_time, slot.start_time, slot.end_time)
  ) then
    raise exception 'BUFFET_TIME_SLOT_OVERLAP';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_buffet_time_slot_overlap on public.buffet_time_slots;
create trigger guard_buffet_time_slot_overlap
before insert or update of start_time, end_time, is_active on public.buffet_time_slots
for each row execute function public.guard_buffet_time_slot_overlap();

insert into public.buffet_guest_types(id, name_vi, name_de, sort_order)
values
  ('11111111-1111-4111-8111-111111111111', 'Người lớn', 'Erwachsene', 0),
  ('22222222-2222-4222-8222-222222222222', 'Trẻ em', 'Kinder', 1)
on conflict (id) do nothing;

insert into public.buffet_time_slots(id, name_vi, name_de, start_time, end_time, sort_order)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Buổi sáng', 'Morgen', '06:00', '11:00', 0),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'Buổi trưa', 'Mittag', '11:00', '14:00', 1),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'Buổi chiều', 'Nachmittag', '14:00', '18:00', 2),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', 'Buổi tối', 'Abend', '18:00', '06:00', 3)
on conflict (id) do nothing;

insert into public.buffet_prices(guest_type_id, time_slot_id, price)
select guest_type.id, slot.id, 0
from public.buffet_guest_types guest_type
cross join public.buffet_time_slots slot
on conflict (guest_type_id, time_slot_id) do nothing;

create or replace function public.open_buffet_table_order(
  p_table_id uuid,
  p_guest_counts jsonb,
  p_time_slot_id uuid default null
)
returns public.orders
language plpgsql security definer set search_path = ''
as $$
declare
  current_session public.dining_sessions;
  current_order public.orders;
  selected_slot public.buffet_time_slots;
  clean_guest_count integer;
  timezone_name text := 'Europe/Berlin';
  restaurant_time time;
begin
  if not public.has_staff_role(array['admin', 'waiter', 'cashier']::public.staff_role[]) then
    raise exception 'POS access required';
  end if;
  if p_table_id is null then raise exception 'Bàn không hợp lệ'; end if;
  if p_guest_counts is null or jsonb_typeof(p_guest_counts) <> 'array' or jsonb_array_length(p_guest_counts) = 0 then
    raise exception 'Chọn ít nhất một nhóm khách';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_guest_counts) as x(guest_type_id uuid, quantity integer)
    where x.guest_type_id is null or x.quantity is null or x.quantity < 1 or x.quantity > 99
  ) then raise exception 'Số lượng khách không hợp lệ'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_guest_counts) as x(guest_type_id uuid, quantity integer)
    group by x.guest_type_id having count(*) > 1
  ) then raise exception 'Nhóm khách bị trùng'; end if;

  select sum(x.quantity)::integer into clean_guest_count
  from jsonb_to_recordset(p_guest_counts) as x(guest_type_id uuid, quantity integer);
  if clean_guest_count < 1 or clean_guest_count > 99 then raise exception 'Tổng số khách phải từ 1 đến 99'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_table_id::text, 0));
  select * into current_session from public.dining_sessions
  where table_id = p_table_id and closed_at is null
  order by opened_at desc limit 1 for update;
  if current_session.id is not null then
    select * into current_order from public.orders
    where session_id = current_session.id and status not in ('paid', 'cancelled')
    order by created_at desc limit 1;
    if current_order.id is null then raise exception 'Bàn đã có phiên nhưng chưa có order'; end if;
    return current_order;
  end if;

  if p_time_slot_id is not null then
    select * into selected_slot from public.buffet_time_slots
    where id = p_time_slot_id and is_active;
  else
    select coalesce(value->>'timezone', timezone_name) into timezone_name
    from public.app_settings where key = 'store_profile';
    timezone_name := coalesce(timezone_name, 'Europe/Berlin');
    begin
      restaurant_time := (now() at time zone timezone_name)::time;
    exception when others then
      restaurant_time := (now() at time zone 'Europe/Berlin')::time;
    end;
    select * into selected_slot from public.buffet_time_slots slot
    where slot.is_active and (
      (slot.start_time < slot.end_time and restaurant_time >= slot.start_time and restaurant_time < slot.end_time)
      or (slot.start_time > slot.end_time and (restaurant_time >= slot.start_time or restaurant_time < slot.end_time))
    ) order by slot.sort_order, slot.start_time limit 1;
  end if;
  if selected_slot.id is null then raise exception 'Không tìm thấy khung giờ buffet đang áp dụng'; end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_guest_counts) as x(guest_type_id uuid, quantity integer)
    left join public.buffet_guest_types guest_type
      on guest_type.id = x.guest_type_id and guest_type.is_active
    left join public.buffet_prices price
      on price.guest_type_id = x.guest_type_id and price.time_slot_id = selected_slot.id
    where guest_type.id is null or price.guest_type_id is null
  ) then raise exception 'Nhóm khách chưa có giá trong khung giờ đã chọn'; end if;

  insert into public.dining_sessions(
    table_id, customer_token, guest_count, opened_by, status,
    round_items_per_guest, round_cooldown_minutes, ordering_duration_minutes, expires_at,
    is_buffet, buffet_time_slot_id, buffet_time_slot_name, buffet_time_slot_name_de
  ) values (
    p_table_id, auth.uid(), clean_guest_count, auth.uid(), 'open',
    5, 10, 120, now() + interval '120 minutes',
    true, selected_slot.id, selected_slot.name_vi, selected_slot.name_de
  ) returning * into current_session;

  insert into public.session_tables(session_id, table_id, is_primary)
  values (current_session.id, p_table_id, true) on conflict do nothing;

  insert into public.orders(session_id, table_id, customer_token, status, opened_by)
  values (current_session.id, p_table_id, auth.uid(), 'confirmed', auth.uid())
  returning * into current_order;

  insert into public.order_items(
    order_id, menu_item_id, quantity, unit_price, status,
    custom_name, custom_name_de, custom_item_type, custom_kitchen_category,
    served_at, updated_by, counts_toward_round_limit,
    buffet_guest_type_id, buffet_time_slot_id
  )
  select current_order.id, null, x.quantity, price.price, 'served',
    'Buffet · ' || guest_type.name_vi,
    'Buffet · ' || coalesce(nullif(btrim(guest_type.name_de), ''), guest_type.name_vi),
    'BUFFET', null, now(), auth.uid(), false, guest_type.id, selected_slot.id
  from jsonb_to_recordset(p_guest_counts) as x(guest_type_id uuid, quantity integer)
  join public.buffet_guest_types guest_type on guest_type.id = x.guest_type_id
  join public.buffet_prices price
    on price.guest_type_id = guest_type.id and price.time_slot_id = selected_slot.id
  order by guest_type.sort_order;

  update public.restaurant_tables set status = 'occupied', updated_at = now()
  where id = p_table_id;
  return current_order;
end;
$$;

revoke execute on function public.open_buffet_table_order(uuid, jsonb, uuid) from public;
grant execute on function public.open_buffet_table_order(uuid, jsonb, uuid) to authenticated;

create or replace function public.apply_buffet_menu_price()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  menu_row public.menu_items;
  buffet_session boolean;
begin
  if new.menu_item_id is null then return new; end if;
  select * into menu_row from public.menu_items where id = new.menu_item_id;
  if menu_row.id is null then return new; end if;
  select session.is_buffet into buffet_session
  from public.orders order_row
  join public.dining_sessions session on session.id = order_row.session_id
  where order_row.id = new.order_id;
  if not coalesce(buffet_session, false) then return new; end if;
  -- Transferred/split rows already contain a price snapshot and must not change.
  if new.unit_price is distinct from menu_row.price then return new; end if;
  new.unit_price := case when menu_row.included_in_buffet then 0 else menu_row.extra_price end;
  return new;
end;
$$;

drop trigger if exists set_buffet_menu_price on public.order_items;
create trigger set_buffet_menu_price
before insert on public.order_items
for each row execute function public.apply_buffet_menu_price();

create or replace function public.get_guest_qr_state(
  p_table_token uuid, p_guest_token uuid, p_expected_session_id uuid, p_expected_session_nonce uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  table_row public.restaurant_tables;
  session_row public.dining_sessions;
  base_state jsonb;
  guest_breakdown jsonb;
begin
  select * into table_row from public.restaurant_tables where qr_token = p_table_token;
  if table_row.id is null then return jsonb_build_object('state', 'invalid'); end if;
  if table_row.status = 'available' then return jsonb_build_object(
    'state', case when p_expected_session_id is null then 'not_open' else 'stale_session' end,
    'table_status', table_row.status::text, 'table_number', table_row.number); end if;
  select * into session_row from public.dining_sessions where table_id = table_row.id and closed_at is null
    order by opened_at desc limit 1;
  if session_row.id is not null and p_expected_session_id is not null
    and (session_row.id <> p_expected_session_id or session_row.session_nonce <> p_expected_session_nonce) then
    return jsonb_build_object('state', 'stale_session', 'table_status', table_row.status::text, 'table_number', table_row.number); end if;
  if session_row.id is null and p_expected_session_id is not null then
    return jsonb_build_object('state', 'stale_session', 'table_status', table_row.status::text, 'table_number', table_row.number); end if;

  base_state := public.get_guest_qr_state(p_table_token, p_guest_token)
    || jsonb_build_object('table_number', table_row.number);
  if session_row.id is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
      'name_vi', replace(item.custom_name, 'Buffet · ', ''),
      'name_de', replace(coalesce(item.custom_name_de, item.custom_name), 'Buffet · ', ''),
      'quantity', item.quantity,
      'unit_price', item.unit_price
    ) order by item.id), '[]'::jsonb)
    into guest_breakdown
    from public.orders order_row
    join public.order_items item on item.order_id = order_row.id
    where order_row.session_id = session_row.id
      and item.custom_item_type = 'BUFFET' and item.status <> 'cancelled';
    base_state := base_state || jsonb_build_object(
      'is_buffet', session_row.is_buffet,
      'buffet_time_slot_name', session_row.buffet_time_slot_name,
      'buffet_time_slot_name_de', session_row.buffet_time_slot_name_de,
      'buffet_guests', guest_breakdown
    );
  end if;
  if session_row.id is not null and base_state->>'state' in ('open', 'ordering_locked') then
    base_state := base_state || jsonb_build_object('session_id', session_row.id, 'session_nonce', session_row.session_nonce);
  end if;
  return base_state;
end;
$$;

revoke execute on function public.get_guest_qr_state(uuid, uuid, uuid, uuid) from public;
grant execute on function public.get_guest_qr_state(uuid, uuid, uuid, uuid) to anon, authenticated;

-- Moving a table must move the whole dining session so its buffet snapshot,
-- guest count and QR ordering policy stay attached to the order.
create or replace function public.transfer_order_to_table(p_order_id uuid, p_target_table_id uuid)
returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  source_order public.orders;
  source_session public.dining_sessions;
  target_status public.table_status;
  result public.orders;
begin
  if not public.has_staff_role(array['admin', 'waiter', 'cashier']::public.staff_role[]) then
    raise exception 'POS access required';
  end if;
  select * into source_order from public.orders
  where id = p_order_id and status not in ('paid', 'cancelled') for update;
  if source_order.id is null then raise exception 'Active order not found'; end if;
  if source_order.table_id = p_target_table_id then return source_order; end if;
  select status into target_status from public.restaurant_tables where id = p_target_table_id for update;
  if target_status is null or target_status <> 'available' then raise exception 'Target table is not available'; end if;
  if exists (select 1 from public.dining_sessions where table_id = p_target_table_id and closed_at is null) then
    raise exception 'Target table already has an active session';
  end if;
  select * into source_session from public.dining_sessions where id = source_order.session_id for update;
  if source_session.id is null then raise exception 'Dining session not found'; end if;

  update public.session_tables set left_at = now()
  where session_id = source_session.id and left_at is null;
  update public.dining_sessions set table_id = p_target_table_id, updated_at = now()
  where id = source_session.id;
  insert into public.session_tables(session_id, table_id, is_primary)
  values (source_session.id, p_target_table_id, true);
  update public.orders set table_id = p_target_table_id, updated_at = now()
  where session_id = source_session.id and status not in ('paid', 'cancelled');
  select * into result from public.orders where id = p_order_id;

  update public.restaurant_tables set status = 'occupied', updated_at = now()
  where id = p_target_table_id;
  update public.restaurant_tables set status = 'available', updated_at = now()
  where id = source_order.table_id;
  return result;
end;
$$;

notify pgrst, 'reload schema';
