-- Buffet-style ordering rounds: 5 counted items per guest, 10 minute cooldown,
-- and a 120 minute ordering window. Payment/session closing stays independent.

alter table public.dining_sessions
  add column if not exists round_items_per_guest integer not null default 5 check (round_items_per_guest > 0),
  add column if not exists round_cooldown_minutes integer not null default 10 check (round_cooldown_minutes >= 0),
  add column if not exists ordering_duration_minutes integer not null default 120 check (ordering_duration_minutes > 0),
  add column if not exists expires_at timestamptz,
  add column if not exists ordering_locked_at timestamptz,
  add column if not exists ordering_locked_reason text,
  add column if not exists last_round_submitted_at timestamptz;

update public.dining_sessions
set expires_at = opened_at + make_interval(mins => ordering_duration_minutes)
where expires_at is null;

create table if not exists public.ordering_rounds (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.dining_sessions(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  round_number integer not null check (round_number > 0),
  item_limit integer not null check (item_limit > 0),
  counted_item_quantity integer not null check (counted_item_quantity >= 0),
  total_item_quantity integer not null check (total_item_quantity > 0),
  submitted_at timestamptz not null default now(),
  next_round_at timestamptz not null,
  submitted_by uuid references public.staff(id),
  guest_token uuid,
  idempotency_key uuid not null unique,
  override_reason text,
  unique(session_id, round_number)
);

create table if not exists public.ordering_round_overrides (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.dining_sessions(id) on delete cascade,
  staff_id uuid not null references public.staff(id),
  reason text not null check (char_length(btrim(reason)) >= 3),
  created_at timestamptz not null default now()
);

create index if not exists ordering_rounds_session_submitted_idx
  on public.ordering_rounds(session_id, submitted_at desc);

alter table public.order_items
  add column if not exists ordering_round_id uuid references public.ordering_rounds(id),
  add column if not exists counts_toward_round_limit boolean not null default true;

alter table public.ordering_rounds enable row level security;
create policy "staff reads ordering rounds" on public.ordering_rounds for select to authenticated
using (public.is_staff());
alter table public.ordering_round_overrides enable row level security;
create policy "staff reads ordering round overrides" on public.ordering_round_overrides for select to authenticated
using (public.is_staff());

create or replace function public.open_staff_table_order(
  p_table_id uuid,
  p_guest_count integer default 1
)
returns public.orders
language plpgsql security definer set search_path = ''
as $$
declare
  current_session public.dining_sessions;
  current_order public.orders;
  clean_guest_count integer := greatest(1, least(coalesce(p_guest_count, 1), 99));
begin
  if not public.has_staff_role(array['admin', 'waiter', 'cashier']::public.staff_role[]) then
    raise exception 'POS access required';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_table_id::text, 0));
  select * into current_session from public.dining_sessions
  where table_id = p_table_id and closed_at is null
  order by opened_at desc limit 1 for update;

  if current_session.id is null then
    insert into public.dining_sessions(
      table_id, customer_token, guest_count, opened_by, status,
      round_items_per_guest, round_cooldown_minutes, ordering_duration_minutes, expires_at
    ) values (
      p_table_id, auth.uid(), clean_guest_count, auth.uid(), 'open', 5, 10, 120,
      now() + interval '120 minutes'
    ) returning * into current_session;
    insert into public.session_tables(session_id, table_id, is_primary)
    values (current_session.id, p_table_id, true) on conflict do nothing;
  end if;

  select * into current_order from public.orders
  where session_id = current_session.id and status not in ('paid', 'cancelled')
  order by created_at desc limit 1 for update;
  if current_order.id is null then
    insert into public.orders(session_id, table_id, customer_token, status, opened_by)
    values (current_session.id, p_table_id, auth.uid(), 'confirmed', auth.uid())
    returning * into current_order;
  end if;

  update public.restaurant_tables set status = 'occupied', updated_at = now() where id = p_table_id;
  return current_order;
end;
$$;

create or replace function public.place_guest_qr_order(
  p_table_token uuid,
  p_guest_token uuid,
  p_items jsonb,
  p_idempotency_key uuid
)
returns public.orders
language plpgsql security definer set search_path = ''
as $$
declare
  table_row public.restaurant_tables;
  session_row public.dining_sessions;
  order_row public.orders;
  batch_row public.order_submission_batches;
  round_row public.ordering_rounds;
  cached public.pos_operation_results;
  counted_quantity integer;
  total_quantity integer;
  next_number integer;
  current_time timestamptz := now();
begin
  if p_table_token is null or p_guest_token is null or p_idempotency_key is null then raise exception 'Invalid guest order request'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50 then
    raise exception 'Order must contain between 1 and 50 lines';
  end if;

  select * into cached from public.pos_operation_results where idempotency_key = p_idempotency_key for update;
  if cached.idempotency_key is not null then
    if cached.operation <> 'guest_order' then raise exception 'Idempotency key conflict'; end if;
    select * into order_row from public.orders where id = cached.resource_id;
    return order_row;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_table_token::text, 0));
  select * into table_row from public.restaurant_tables where qr_token = p_table_token;
  if table_row.id is null then raise exception 'Table QR code is invalid'; end if;

  select * into session_row from public.dining_sessions
  where table_id = table_row.id and closed_at is null
  order by opened_at desc limit 1 for update;
  if session_row.id is null then raise exception 'Table has not been opened by staff'; end if;
  if session_row.status in ('payment_pending', 'cleaning') or table_row.status in ('paying', 'cleaning') then
    raise exception 'This table is currently being paid';
  end if;
  if session_row.ordering_locked_at is not null or current_time >= session_row.expires_at then
    update public.dining_sessions set ordering_locked_at = coalesce(ordering_locked_at, current_time),
      ordering_locked_reason = coalesce(ordering_locked_reason, 'session_expired'), updated_at = current_time
    where id = session_row.id;
    raise exception 'Ordering time has ended';
  end if;
  if session_row.last_round_submitted_at is not null
    and current_time < session_row.last_round_submitted_at + make_interval(mins => session_row.round_cooldown_minutes) then
    raise exception 'Please wait before submitting the next round';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_items) as x(menu_item_id uuid, quantity integer, note text)
    left join public.menu_items mi on mi.id = x.menu_item_id
    where mi.id is null or not mi.is_available or x.quantity is null or x.quantity < 1 or x.quantity > 20
      or char_length(coalesce(x.note, '')) > 300
  ) then raise exception 'One or more items are invalid or unavailable'; end if;

  select coalesce(sum(x.quantity), 0)::integer,
    coalesce(sum(x.quantity) filter (where coalesce(mi.item_type, 'FOOD') <> 'DRINK'), 0)::integer
  into total_quantity, counted_quantity
  from jsonb_to_recordset(p_items) as x(menu_item_id uuid, quantity integer, note text)
  join public.menu_items mi on mi.id = x.menu_item_id;
  if counted_quantity > session_row.guest_count * session_row.round_items_per_guest then
    raise exception 'Round item limit exceeded: maximum % items', session_row.guest_count * session_row.round_items_per_guest;
  end if;

  -- A table session owns one shared bill. guest_token remains on items/rounds for audit.
  select * into order_row from public.orders
  where session_id = session_row.id and status not in ('paid', 'cancelled')
  order by created_at desc limit 1 for update;
  if order_row.id is null then
    insert into public.orders(session_id, table_id, customer_token, status)
    values (session_row.id, table_row.id, p_guest_token, 'confirmed') returning * into order_row;
  end if;

  select coalesce(max(round_number), 0) + 1 into next_number from public.ordering_rounds where session_id = session_row.id;
  insert into public.order_submission_batches(order_id, guest_token, idempotency_key)
  values (order_row.id, p_guest_token, p_idempotency_key) returning * into batch_row;
  insert into public.ordering_rounds(
    session_id, order_id, round_number, item_limit, counted_item_quantity,
    total_item_quantity, submitted_at, next_round_at, guest_token, idempotency_key
  ) values (
    session_row.id, order_row.id, next_number,
    session_row.guest_count * session_row.round_items_per_guest,
    counted_quantity, total_quantity, current_time,
    current_time + make_interval(mins => session_row.round_cooldown_minutes),
    p_guest_token, p_idempotency_key
  ) returning * into round_row;

  insert into public.order_items(
    order_id, menu_item_id, quantity, note, unit_price, status, guest_token,
    submission_batch_id, ordering_round_id, counts_toward_round_limit
  )
  select order_row.id, mi.id, x.quantity, nullif(btrim(x.note), ''), mi.price,
    'confirmed', p_guest_token, batch_row.id, round_row.id,
    coalesce(mi.item_type, 'FOOD') <> 'DRINK'
  from jsonb_to_recordset(p_items) as x(menu_item_id uuid, quantity integer, note text)
  join public.menu_items mi on mi.id = x.menu_item_id and mi.is_available;

  update public.order_items set status = 'pending', submitted_at = current_time, updated_at = current_time
  where order_id = order_row.id and submission_batch_id = batch_row.id and status = 'confirmed';
  update public.orders set status = 'pending', submitted_at = coalesce(submitted_at, current_time), updated_at = current_time
  where id = order_row.id returning * into order_row;
  update public.dining_sessions set last_round_submitted_at = current_time, status = 'open', updated_at = current_time
  where id = session_row.id;
  update public.restaurant_tables set status = 'occupied', updated_at = current_time where id = table_row.id;
  insert into public.pos_operation_results(idempotency_key, operation, actor_id, resource_id, result)
  values (p_idempotency_key, 'guest_order', null, order_row.id, to_jsonb(order_row));
  return order_row;
end;
$$;

create or replace function public.get_guest_qr_state(p_table_token uuid, p_guest_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  table_row public.restaurant_tables;
  session_row public.dining_sessions;
  order_row public.orders;
  current_time timestamptz := now();
  next_round timestamptz;
begin
  select * into table_row from public.restaurant_tables where qr_token = p_table_token;
  if table_row.id is null then return jsonb_build_object('state', 'invalid'); end if;
  select * into session_row from public.dining_sessions
  where table_id = table_row.id and closed_at is null order by opened_at desc limit 1;

  if session_row.id is null and p_guest_token is not null and exists (
    select 1 from public.order_items oi join public.orders o on o.id = oi.order_id
    where oi.guest_token = p_guest_token and o.table_id = table_row.id
  ) then return jsonb_build_object('state', 'paid', 'table_status', table_row.status); end if;

  if session_row.id is null then
    return jsonb_build_object('state', case when table_row.status in ('paying','cleaning') then table_row.status else 'not_open' end,
      'table_status', table_row.status);
  end if;
  if session_row.status = 'payment_pending' or table_row.status = 'paying' then
    return jsonb_build_object('state', 'payment_pending', 'table_status', table_row.status);
  end if;
  if table_row.status = 'cleaning' then return jsonb_build_object('state', 'cleaning', 'table_status', table_row.status); end if;

  if session_row.ordering_locked_at is null and current_time >= session_row.expires_at then
    update public.dining_sessions set ordering_locked_at = current_time, ordering_locked_reason = 'session_expired', updated_at = current_time
    where id = session_row.id;
    session_row.ordering_locked_at := current_time;
  end if;
  next_round := case when session_row.last_round_submitted_at is null then current_time
    else session_row.last_round_submitted_at + make_interval(mins => session_row.round_cooldown_minutes) end;

  return jsonb_build_object(
    'state', case when session_row.ordering_locked_at is not null then 'ordering_locked' else 'open' end,
    'table_status', table_row.status,
    'guest_count', session_row.guest_count,
    'items_per_guest', session_row.round_items_per_guest,
    'round_item_limit', session_row.guest_count * session_row.round_items_per_guest,
    'expires_at', session_row.expires_at,
    'next_round_at', next_round,
    'server_time', current_time,
    'ordering_locked_reason', session_row.ordering_locked_reason
  );
end;
$$;

create or replace function public.override_ordering_round(p_session_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_staff_role(array['admin','waiter','cashier']::public.staff_role[]) then raise exception 'POS access required'; end if;
  if char_length(btrim(coalesce(p_reason,''))) < 3 then raise exception 'Override reason is required'; end if;
  update public.dining_sessions set last_round_submitted_at = null, updated_at = now()
  where id = p_session_id and closed_at is null;
  if not found then raise exception 'Active session not found'; end if;
  insert into public.ordering_round_overrides(session_id, staff_id, reason)
  values (p_session_id, auth.uid(), btrim(p_reason));
end;
$$;

revoke execute on function public.place_guest_qr_order(uuid, uuid, jsonb, uuid) from public;
grant execute on function public.place_guest_qr_order(uuid, uuid, jsonb, uuid) to anon, authenticated;
revoke execute on function public.get_guest_qr_state(uuid, uuid) from public;
grant execute on function public.get_guest_qr_state(uuid, uuid) to anon, authenticated;
grant execute on function public.override_ordering_round(uuid, text) to authenticated;
