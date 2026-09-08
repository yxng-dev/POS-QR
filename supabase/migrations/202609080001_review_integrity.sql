-- Forward-only fixes for staff authorization, draft edits and atomic operations.
begin;

create or replace function public.has_staff_role(allowed public.staff_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_role(allowed);
$$;

-- POS sessions use the opening staff ID as customer_token. The obsolete
-- customer policies otherwise let a locked staff account read its old rows.
-- QR guests already use nonce-checked RPCs, not authenticated table reads.
drop policy if exists "customer reads own session" on public.dining_sessions;
drop policy if exists "customer reads own order" on public.orders;
drop policy if exists "customer reads own items" on public.order_items;

-- Checkout inserts the invoice header before its lines. Build the receipt
-- after the transaction has populated the complete immutable snapshot.
drop trigger if exists queue_receipt_print on public.invoices;
create constraint trigger queue_receipt_print
after insert on public.invoices deferrable initially deferred
for each row execute function public.queue_receipt_after_checkout();

create or replace function public.edit_pos_draft_item(
  p_order_id uuid, p_order_item_id uuid, p_menu_item_id uuid,
  p_quantity integer, p_note text default null
)
returns public.order_items language plpgsql security definer set search_path = '' as $$
declare order_row public.orders; item_row public.order_items; menu_row public.menu_items;
begin
  if not public.has_staff_role(array['admin','waiter','cashier']::public.staff_role[]) then
    raise exception 'POS access required';
  end if;
  if p_quantity is null or p_quantity < 0 or p_quantity > 99 then raise exception 'Invalid quantity'; end if;
  if char_length(coalesce(p_note, '')) > 300 then raise exception 'Note is too long'; end if;
  select * into order_row from public.orders
  where id = p_order_id and status not in ('paid','cancelled') for update;
  if order_row.id is null then raise exception 'Active order not found'; end if;

  if p_order_item_id is not null then
    select * into item_row from public.order_items
    where id = p_order_item_id and order_id = p_order_id for update;
    if item_row.id is null or item_row.menu_item_id is distinct from p_menu_item_id then
      raise exception 'Draft item not found';
    end if;
    if item_row.status <> 'confirmed' then raise exception 'Submitted items cannot be edited'; end if;
    if p_quantity = 0 then
      delete from public.order_items where id = item_row.id;
    else
      update public.order_items set quantity = p_quantity, note = nullif(btrim(p_note), ''),
        updated_at = now(), updated_by = auth.uid()
      where id = item_row.id returning * into item_row;
    end if;
  else
    if p_quantity = 0 then return item_row; end if;
    select * into menu_row from public.menu_items where id = p_menu_item_id and is_available;
    if menu_row.id is null then raise exception 'Menu item is unavailable'; end if;
    insert into public.order_items(order_id, menu_item_id, quantity, note, unit_price, status, updated_by)
    values (p_order_id, p_menu_item_id, p_quantity, nullif(btrim(p_note), ''), menu_row.price, 'confirmed', auth.uid())
    returning * into item_row;
  end if;
  update public.orders set updated_at = now() where id = p_order_id;
  return item_row;
end;
$$;
revoke execute on function public.edit_pos_draft_item(uuid,uuid,uuid,integer,text) from public, anon;
grant execute on function public.edit_pos_draft_item(uuid,uuid,uuid,integer,text) to authenticated;

-- Keep the legacy signature safe for clients still using menu-id based edits.
create or replace function public.set_pos_order_item_quantity(
  p_order_id uuid, p_menu_item_id uuid, p_quantity integer, p_note text default null
)
returns public.order_items language plpgsql security definer set search_path = '' as $$
declare item_id uuid;
begin
  if not public.has_staff_role(array['admin','waiter','cashier']::public.staff_role[]) then
    raise exception 'POS access required';
  end if;
  perform 1 from public.orders where id = p_order_id for update;
  select id into item_id from public.order_items where order_id = p_order_id
    and menu_item_id = p_menu_item_id and status = 'confirmed'
    and coalesce(note, '') = coalesce(nullif(btrim(p_note), ''), '') order by id limit 1;
  return public.edit_pos_draft_item(p_order_id, item_id, p_menu_item_id, p_quantity, p_note);
end;
$$;

create or replace function public.set_custom_pos_order_item_quantity(
  p_order_item_id uuid, p_quantity integer, p_note text default null
)
returns public.order_items language plpgsql security definer set search_path = '' as $$
declare order_id_value uuid;
begin
  select order_id into order_id_value from public.order_items where id = p_order_item_id and menu_item_id is null;
  return public.edit_pos_draft_item(order_id_value, p_order_item_id, null, p_quantity, p_note);
end;
$$;

create or replace function public.split_order_items_to_table(p_order_id uuid, p_items jsonb, p_target_table_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare source_order public.orders; target_order public.orders; target_session public.dining_sessions;
  source_item public.order_items; selection record;
begin
  if not public.has_staff_role(array['admin','waiter','cashier']::public.staff_role[]) then raise exception 'POS access required'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Select at least one item';
  end if;
  -- The same lock as opening a table prevents two operations claiming an empty table.
  perform pg_advisory_xact_lock(hashtextextended(p_target_table_id::text, 0));
  perform 1 from public.restaurant_tables where id = p_target_table_id and status = 'available' for update;
  if not found then raise exception 'Target table is not available'; end if;
  select * into source_order from public.orders where id = p_order_id and status not in ('paid','cancelled') for update;
  if source_order.id is null then raise exception 'Active order not found'; end if;
  if source_order.table_id = p_target_table_id then raise exception 'Choose another table'; end if;
  if exists (select 1 from public.dining_sessions where table_id = p_target_table_id and closed_at is null) then
    raise exception 'Target table already has an active session';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_items) as x(order_item_id uuid, quantity integer)
    group by x.order_item_id having count(*) > 1) then raise exception 'Duplicate item selection'; end if;
  perform 1 from public.order_items where order_id = p_order_id order by id for update;
  if exists (
    select 1 from jsonb_to_recordset(p_items) as x(order_item_id uuid, quantity integer)
    left join public.order_items oi on oi.id = x.order_item_id and oi.order_id = p_order_id
    where oi.id is null or oi.status in ('paid','cancelled') or oi.custom_item_type = 'BUFFET'
      or x.quantity is null or x.quantity < 1 or x.quantity > oi.quantity
  ) then raise exception 'Invalid item selection'; end if;

  -- Splitting articles does not split the buffet cover: their price snapshots
  -- are moved to a separate bill, while the covers remain on the source bill.
  insert into public.dining_sessions(table_id, customer_token, guest_count, opened_by, expires_at)
  values (p_target_table_id, source_order.customer_token, 1, auth.uid(), now() + interval '120 minutes')
  returning * into target_session;
  insert into public.session_tables(session_id, table_id, is_primary) values (target_session.id, p_target_table_id, true);
  insert into public.orders(session_id, table_id, customer_token, status, opened_by)
  values (target_session.id, p_target_table_id, source_order.customer_token, 'pending', auth.uid()) returning * into target_order;
  for selection in select * from jsonb_to_recordset(p_items) as x(order_item_id uuid, quantity integer) loop
    select * into source_item from public.order_items where id = selection.order_item_id;
    if selection.quantity = source_item.quantity then
      update public.order_items set order_id = target_order.id, updated_at = now(), updated_by = auth.uid() where id = source_item.id;
    else
      update public.order_items set quantity = quantity - selection.quantity, updated_at = now(), updated_by = auth.uid() where id = source_item.id;
      insert into public.order_items(order_id, menu_item_id, quantity, note, unit_price, status,
        custom_name, custom_name_de, custom_item_type, custom_kitchen_category,
        submitted_at, started_at, ready_at, served_at, updated_by, guest_token,
        submission_batch_id, ordering_round_id, counts_toward_round_limit)
      values (target_order.id, source_item.menu_item_id, selection.quantity, source_item.note, source_item.unit_price, source_item.status,
        source_item.custom_name, source_item.custom_name_de, source_item.custom_item_type, source_item.custom_kitchen_category,
        source_item.submitted_at, source_item.started_at, source_item.ready_at, source_item.served_at, auth.uid(), source_item.guest_token,
        source_item.submission_batch_id, source_item.ordering_round_id, source_item.counts_toward_round_limit);
    end if;
  end loop;
  update public.restaurant_tables set status = 'occupied', updated_at = now() where id = p_target_table_id;
  if not exists (select 1 from public.order_items where order_id = p_order_id and status not in ('paid','cancelled')) then
    update public.orders set status = 'cancelled', updated_at = now() where id = p_order_id;
    update public.dining_sessions set status = 'closed', closed_at = now(), closed_by = auth.uid(), close_reason = 'items_transferred'
    where id = source_order.session_id;
    update public.restaurant_tables set status = 'cleaning', updated_at = now() where id = source_order.table_id;
  end if;
  return target_order.id;
end;
$$;
revoke execute on function public.split_order_items_to_table(uuid,jsonb,uuid) from public, anon;
grant execute on function public.split_order_items_to_table(uuid,jsonb,uuid) to authenticated;

create or replace function public.split_order_item_to_table(p_order_item_id uuid, p_quantity integer, p_target_table_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare source_order_id uuid;
begin
  select order_id into source_order_id from public.order_items where id = p_order_item_id;
  return public.split_order_items_to_table(source_order_id,
    jsonb_build_array(jsonb_build_object('order_item_id', p_order_item_id, 'quantity', p_quantity)), p_target_table_id);
end;
$$;

create or replace function public.save_buffet_configuration(p_guest_types jsonb, p_time_slots jsonb, p_prices jsonb, p_assignments jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if p_guest_types is null or jsonb_typeof(p_guest_types) <> 'array' or jsonb_array_length(p_guest_types) = 0
    or p_time_slots is null or jsonb_typeof(p_time_slots) <> 'array' or jsonb_array_length(p_time_slots) = 0
    or p_prices is null or jsonb_typeof(p_prices) <> 'array'
    or p_assignments is null or jsonb_typeof(p_assignments) <> 'array' then raise exception 'Invalid buffet configuration'; end if;
  -- Serialize other writers too, including the older individual-table UI.
  lock table public.buffet_guest_types, public.buffet_time_slots, public.buffet_prices, public.buffet_guest_type_menu_items in share row exclusive mode;
  if not exists (select 1 from jsonb_to_recordset(p_guest_types) as x(is_active boolean) where x.is_active)
    or not exists (select 1 from jsonb_to_recordset(p_time_slots) as x(is_active boolean) where x.is_active) then
    raise exception 'At least one active guest type and time slot is required'; end if;
  update public.buffet_time_slots set is_active = false
    where id in (select x.id from jsonb_to_recordset(p_time_slots) as x(id uuid));
  insert into public.buffet_guest_types(id, name_vi, name_de, sort_order, is_active)
  select id, name_vi, name_de, sort_order, is_active from jsonb_to_recordset(p_guest_types)
    as x(id uuid, name_vi text, name_de text, sort_order integer, is_active boolean)
  on conflict (id) do update set name_vi = excluded.name_vi, name_de = excluded.name_de,
    sort_order = excluded.sort_order, is_active = excluded.is_active, updated_at = now();
  insert into public.buffet_time_slots(id, name_vi, name_de, start_time, end_time, sort_order, is_active)
  select id, name_vi, name_de, start_time, end_time, sort_order, is_active from jsonb_to_recordset(p_time_slots)
    as x(id uuid, name_vi text, name_de text, start_time time, end_time time, sort_order integer, is_active boolean)
  on conflict (id) do update set name_vi = excluded.name_vi, name_de = excluded.name_de,
    start_time = excluded.start_time, end_time = excluded.end_time, sort_order = excluded.sort_order,
    is_active = excluded.is_active, updated_at = now();
  insert into public.buffet_prices(guest_type_id, time_slot_id, price)
  select guest_type_id, time_slot_id, price from jsonb_to_recordset(p_prices) as x(guest_type_id uuid, time_slot_id uuid, price integer)
  on conflict (guest_type_id,time_slot_id) do update set price = excluded.price, updated_at = now();
  if exists (
    select 1 from jsonb_to_recordset(p_guest_types) as g(id uuid)
    cross join jsonb_to_recordset(p_time_slots) as s(id uuid)
    where not exists (select 1 from jsonb_to_recordset(p_prices) as p(guest_type_id uuid,time_slot_id uuid)
      where p.guest_type_id = g.id and p.time_slot_id = s.id)
  ) then raise exception 'Incomplete buffet price matrix'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_assignments) as a(guest_type_id uuid,menu_item_id uuid)
    left join public.buffet_guest_types g on g.id = a.guest_type_id
    left join public.menu_items m on m.id = a.menu_item_id
    where g.id is null or m.id is null
  ) then raise exception 'Invalid buffet menu assignment'; end if;
  perform public.replace_buffet_guest_menu_assignments(p_assignments);
end;
$$;
revoke execute on function public.save_buffet_configuration(jsonb,jsonb,jsonb,jsonb) from public, anon;
grant execute on function public.save_buffet_configuration(jsonb,jsonb,jsonb,jsonb) to authenticated;

commit;
notify pgrst, 'reload schema';
