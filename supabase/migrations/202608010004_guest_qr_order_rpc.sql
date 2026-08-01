-- Guest QR ordering without requiring Supabase Anonymous Auth.
-- Prices and availability are resolved inside PostgreSQL; the browser cannot set them.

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
  cached public.pos_operation_results;
begin
  if p_table_token is null or p_guest_token is null or p_idempotency_key is null then
    raise exception 'Invalid guest order request';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50 then
    raise exception 'Order must contain between 1 and 50 lines';
  end if;

  select * into cached from public.pos_operation_results
  where idempotency_key = p_idempotency_key for update;
  if cached.idempotency_key is not null then
    if cached.operation <> 'guest_order' then raise exception 'Idempotency key conflict'; end if;
    select * into order_row from public.orders where id = cached.resource_id;
    return order_row;
  end if;

  -- Serialize scans for the same QR so two phones cannot create duplicate sessions.
  perform pg_advisory_xact_lock(hashtextextended(p_table_token::text, 0));
  select * into table_row from public.restaurant_tables where qr_token = p_table_token;
  if table_row.id is null then raise exception 'Table QR code is invalid'; end if;

  select * into session_row from public.dining_sessions
  where table_id = table_row.id and closed_at is null
  order by opened_at desc limit 1 for update;

  if session_row.id is null then
    insert into public.dining_sessions(table_id, customer_token, status)
    values (table_row.id, p_guest_token, 'open') returning * into session_row;
    insert into public.session_tables(session_id, table_id, is_primary)
    values (session_row.id, table_row.id, true);
  elsif session_row.status in ('payment_pending', 'cleaning') then
    raise exception 'This table is currently being paid';
  end if;

  select * into order_row from public.orders
  where session_id = session_row.id and customer_token = p_guest_token
    and status not in ('paid', 'cancelled')
  order by created_at desc limit 1 for update;

  if order_row.id is null then
    insert into public.orders(session_id, table_id, customer_token, status)
    values (session_row.id, table_row.id, p_guest_token, 'confirmed')
    returning * into order_row;
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_items) as x(menu_item_id uuid, quantity integer, note text)
    left join public.menu_items mi on mi.id = x.menu_item_id
    where mi.id is null or not mi.is_available or x.quantity is null or x.quantity < 1 or x.quantity > 20
      or char_length(coalesce(x.note, '')) > 300
  ) then raise exception 'One or more items are invalid or unavailable'; end if;

  insert into public.order_submission_batches(order_id, guest_token, idempotency_key)
  values (order_row.id, p_guest_token, p_idempotency_key) returning * into batch_row;

  insert into public.order_items(
    order_id, menu_item_id, quantity, note, unit_price, status,
    guest_token, submission_batch_id
  )
  select order_row.id, mi.id, x.quantity, nullif(btrim(x.note), ''), mi.price,
    'confirmed', p_guest_token, batch_row.id
  from jsonb_to_recordset(p_items) as x(menu_item_id uuid, quantity integer, note text)
  join public.menu_items mi on mi.id = x.menu_item_id and mi.is_available;

  -- Transition after insert so the existing kitchen-print trigger receives every line.
  update public.order_items
  set status = 'pending', submitted_at = now(), updated_at = now()
  where order_id = order_row.id and submission_batch_id = batch_row.id and status = 'confirmed';

  update public.orders set status = 'pending', submitted_at = coalesce(submitted_at, now()), updated_at = now()
  where id = order_row.id returning * into order_row;
  update public.dining_sessions set status = 'open', updated_at = now() where id = session_row.id;
  update public.restaurant_tables set status = 'occupied', updated_at = now() where id = table_row.id;

  insert into public.pos_operation_results(idempotency_key, operation, actor_id, resource_id, result)
  values (p_idempotency_key, 'guest_order', null, order_row.id, to_jsonb(order_row));
  return order_row;
end;
$$;

revoke execute on function public.place_guest_qr_order(uuid, uuid, jsonb, uuid) from public;
grant execute on function public.place_guest_qr_order(uuid, uuid, jsonb, uuid) to anon, authenticated;

