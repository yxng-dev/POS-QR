-- Deploy before the web bundle. Existing tablet_operation callers remain valid.
begin;

create index if not exists order_items_kitchen_active_idx
  on public.order_items(submitted_at)
  where status in ('pending', 'cooking', 'ready');
create index if not exists invoices_active_paid_at_idx
  on public.invoices(paid_at) where voided_at is null;

-- One MVCC snapshot, no advisory/row locks and no writes on state polling.
-- Expiration is computed here; order/payment mutations still enforce it under locks.
create function public.get_tablet_state(p_device_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  tablet_row public.ordering_tablets;
  table_row public.restaurant_tables;
  session_row public.dining_sessions;
  result jsonb;
  item_rows jsonb;
  guest_rows jsonb;
  state_name text;
begin
  if p_device_token is null or p_device_token !~ '^[0-9a-f]{64}$' then raise exception 'TABLET_NOT_AUTHORIZED'; end if;
  select * into tablet_row from public.ordering_tablets
    where token_hash = encode(sha256(convert_to(p_device_token, 'UTF8')), 'hex') and is_active;
  if tablet_row.id is null then raise exception 'TABLET_NOT_AUTHORIZED'; end if;
  select * into table_row from public.restaurant_tables where id = tablet_row.table_id;
  result := jsonb_build_object('table_id', table_row.id,
    'table_number', coalesce(nullif(table_row.label, ''), table_row.number),
    'table_status', table_row.status, 'device_name', tablet_row.name, 'server_time', now());
  select * into session_row from public.dining_sessions
    where table_id = table_row.id and closed_at is null order by opened_at desc limit 1;
  if session_row.id is null or table_row.status in ('available', 'cleaning') then
    return result || jsonb_build_object('state', 'not_open', 'items', '[]'::jsonb);
  end if;
  state_name := case
    when session_row.status = 'payment_pending' or table_row.status = 'paying' then 'payment_pending'
    when session_row.ordering_locked_at is not null or now() >= session_row.expires_at then 'ordering_locked'
    else 'open' end;

  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', item.id,
      'name_vi', coalesce(nullif(btrim(item.custom_name), ''), menu.name),
      'name_de', coalesce(nullif(btrim(item.custom_name_de), ''), nullif(btrim(menu.name_de), ''), nullif(btrim(item.custom_name), ''), menu.name),
      'quantity', item.quantity, 'note', item.note, 'unit_price', item.unit_price,
      'status', item.status, 'submitted_at', coalesce(item.submitted_at, batch.submitted_at, item.updated_at)
    ) order by coalesce(item.submitted_at, batch.submitted_at, item.updated_at) desc, item.id)
      filter (where coalesce(item.custom_item_type, '') <> 'BUFFET'), '[]'::jsonb),
    coalesce(jsonb_agg(jsonb_build_object(
      'name_vi', replace(item.custom_name, 'Buffet · ', ''),
      'name_de', replace(coalesce(item.custom_name_de, item.custom_name), 'Buffet · ', ''),
      'quantity', item.quantity, 'unit_price', item.unit_price
    ) order by item.id) filter (where item.custom_item_type = 'BUFFET' and item.status <> 'cancelled'), '[]'::jsonb)
    into item_rows, guest_rows
  from public.orders o join public.order_items item on item.order_id = o.id
    left join public.menu_items menu on menu.id = item.menu_item_id
    left join public.order_submission_batches batch on batch.id = item.submission_batch_id
  where o.session_id = session_row.id;

  return result || jsonb_build_object(
    'state', state_name, 'session_id', session_row.id, 'session_nonce', session_row.session_nonce,
    'guest_count', session_row.guest_count, 'items_per_guest', session_row.round_items_per_guest,
    'round_item_limit', session_row.guest_count * session_row.round_items_per_guest,
    'expires_at', session_row.expires_at,
    'next_round_at', coalesce(session_row.last_round_submitted_at + make_interval(mins => session_row.round_cooldown_minutes), now()),
    'ordering_locked_reason', coalesce(session_row.ordering_locked_reason, case when now() >= session_row.expires_at then 'session_expired' end),
    'is_buffet', session_row.is_buffet, 'buffet_time_slot_name', session_row.buffet_time_slot_name,
    'buffet_time_slot_name_de', session_row.buffet_time_slot_name_de, 'buffet_guests', guest_rows, 'items', item_rows
  );
end;
$$;
revoke execute on function public.get_tablet_state(text) from public, anon, authenticated;

create or replace function public.tablet_operation(
  p_device_token text, p_action text default 'state', p_expected_session_id uuid default null,
  p_expected_session_nonce uuid default null, p_items jsonb default null,
  p_idempotency_key uuid default null, p_message text default ''
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare tablet_row public.ordering_tablets; table_row public.restaurant_tables;
  session_row public.dining_sessions; order_row public.orders; cached public.pos_operation_results;
begin
  if p_action = 'state' then return public.get_tablet_state(p_device_token); end if;
  if p_device_token is null or p_device_token !~ '^[0-9a-f]{64}$' then raise exception 'TABLET_NOT_AUTHORIZED'; end if;
  select * into tablet_row from public.ordering_tablets
    where token_hash=encode(sha256(convert_to(p_device_token,'UTF8')),'hex') and is_active for share;
  if tablet_row.id is null then raise exception 'TABLET_NOT_AUTHORIZED'; end if;
  select * into table_row from public.restaurant_tables where id=tablet_row.table_id;
  perform pg_advisory_xact_lock(hashtextextended(table_row.qr_token::text,0));
  select * into session_row from public.dining_sessions where table_id=table_row.id and closed_at is null
    order by opened_at desc limit 1 for update;
  if session_row.id is null or session_row.id is distinct from p_expected_session_id
    or session_row.session_nonce is distinct from p_expected_session_nonce then raise exception 'STALE_TABLE_SESSION'; end if;
  if table_row.status not in ('occupied','paying') then raise exception 'TABLE_NOT_OPEN'; end if;
  if p_action = 'order' then
    if p_idempotency_key is null then raise exception 'Idempotency key required'; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text,1));
    select * into cached from public.pos_operation_results where idempotency_key=p_idempotency_key;
    if cached.idempotency_key is not null and (cached.operation <> 'guest_order' or not exists (
      select 1 from public.order_submission_batches b join public.orders o on o.id=b.order_id
      where b.idempotency_key=p_idempotency_key and b.guest_token=tablet_row.id and o.session_id=session_row.id
    )) then raise exception 'Idempotency key conflict'; end if;
    order_row := public.place_guest_qr_order(table_row.qr_token,tablet_row.id,p_items,p_idempotency_key,session_row.id,session_row.session_nonce);
    return jsonb_build_object('order_id',order_row.id);
  elsif p_action = 'service' then
    return public.request_guest_service(table_row.qr_token,session_row.id,session_row.session_nonce,p_message);
  elsif p_action = 'payment' then
    return public.request_guest_session_payment(table_row.qr_token,tablet_row.id,session_row.id,session_row.session_nonce);
  end if;
  raise exception 'Invalid tablet action';
end;
$$;
revoke execute on function public.tablet_operation(text,text,uuid,uuid,jsonb,uuid,text) from public;
grant execute on function public.tablet_operation(text,text,uuid,uuid,jsonb,uuid,text) to anon, authenticated;

-- Return bounded aggregates, including invoices beyond PostgREST's row cap.
create function public.get_sales_report(p_from timestamptz, p_to timestamptz, p_timezone text, p_hourly boolean default false)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not public.is_staff() then raise exception 'Staff access required'; end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '367 days' then
    raise exception 'Invalid report period';
  end if;
  if p_timezone is null or not exists (select 1 from pg_timezone_names where name = p_timezone) then
    raise exception 'Invalid report timezone';
  end if;
  with selected as materialized (
    select id, total, payment_method, paid_at from public.invoices
    where voided_at is null and paid_at >= p_from and paid_at < p_to
  ), totals as (
    select count(*) invoice_count, coalesce(sum(total), 0) revenue,
      coalesce(sum(total) filter (where payment_method = 'cash'), 0) cash,
      coalesce(sum(total) filter (where payment_method = 'card'), 0) card,
      coalesce(round(avg(total)), 0) average from selected
  ), buckets as (
    select date_trunc(case when p_hourly then 'hour' else 'day' end, paid_at at time zone p_timezone) bucket,
      sum(total) value from selected group by 1
  ), top_items as (
    select item.item_name name, sum(item.quantity) quantity, sum(item.line_total) revenue
    from selected s join public.invoice_items item on item.invoice_id = s.id
    group by item.item_name order by quantity desc, item.item_name limit 6
  )
  select to_jsonb(totals) || jsonb_build_object(
    'buckets', coalesce((select jsonb_agg(jsonb_build_object(
      'label', to_char(bucket, case when p_hourly then 'HH24' else 'DD.MM' end), 'value', value
    ) order by bucket) from buckets), '[]'::jsonb),
    'topItems', coalesce((select jsonb_agg(to_jsonb(top_items) order by quantity desc, name) from top_items), '[]'::jsonb)
  ) into result from totals;
  return result;
end;
$$;
revoke execute on function public.get_sales_report(timestamptz,timestamptz,text,boolean) from public, anon;
grant execute on function public.get_sales_report(timestamptz,timestamptz,text,boolean) to authenticated;

-- Only fields already public in the guest menu; one cached request instead of
-- four independent REST snapshots and no truncation of buffet assignments.
create function public.get_guest_menu()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'categories', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'name', name, 'name_de', name_de, 'sort_order', sort_order
    ) order by sort_order, id) from public.categories), '[]'::jsonb),
    'buffetGuestTypes', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'name_vi', name_vi, 'name_de', name_de, 'sort_order', sort_order
    ) order by sort_order, id) from public.buffet_guest_types where is_active), '[]'::jsonb),
    'menu', coalesce((select jsonb_agg(jsonb_build_object(
      'id', m.id, 'category_id', m.category_id, 'name', m.name, 'name_de', m.name_de,
      'price', m.price, 'description', m.description, 'description_de', m.description_de,
      'image_url', m.image_url, 'is_available', m.is_available, 'item_type', m.item_type,
      'included_in_buffet', m.included_in_buffet, 'extra_price', m.extra_price,
      'buffet_guest_type_ids', coalesce((select jsonb_agg(a.guest_type_id order by a.guest_type_id)
        from public.buffet_guest_type_menu_items a join public.buffet_guest_types g on g.id = a.guest_type_id
        where a.menu_item_id = m.id and g.is_active), '[]'::jsonb)
    ) order by m.name, m.id) from public.menu_items m where m.is_available), '[]'::jsonb)
  );
$$;
revoke execute on function public.get_guest_menu() from public;
grant execute on function public.get_guest_menu() to anon, authenticated;

do $$
declare table_name text;
begin
  foreach table_name in array array['categories', 'menu_items', 'buffet_guest_types', 'buffet_time_slots', 'buffet_prices', 'app_settings'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = table_name) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end;
$$;
commit;
notify pgrst, 'reload schema';
