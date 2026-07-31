alter table public.order_items
  alter column menu_item_id drop not null,
  add column if not exists custom_name text,
  add column if not exists custom_name_de text,
  add column if not exists custom_item_type text,
  add column if not exists custom_kitchen_category text;

alter table public.order_items
  drop constraint if exists order_items_menu_or_custom_check;
alter table public.order_items
  add constraint order_items_menu_or_custom_check check (
    menu_item_id is not null
    or nullif(btrim(custom_name), '') is not null
  );

create or replace function public.add_custom_pos_order_item(
  p_order_id uuid,
  p_name text,
  p_unit_price integer,
  p_quantity integer default 1,
  p_item_type text default 'FOOD',
  p_kitchen_category text default 'KITCHEN',
  p_note text default null
)
returns public.order_items
language plpgsql security definer set search_path = ''
as $$
declare
  order_row public.orders;
  result public.order_items;
  clean_name text := btrim(coalesce(p_name, ''));
  clean_type text := upper(coalesce(p_item_type, 'FOOD'));
begin
  if not public.has_staff_role(array['admin', 'cashier', 'waiter']::public.staff_role[]) then
    raise exception 'POS access required';
  end if;
  if clean_name = '' or char_length(clean_name) > 120 then raise exception 'Invalid item name'; end if;
  if coalesce(p_unit_price, -1) < 0 then raise exception 'Invalid price'; end if;
  if coalesce(p_quantity, 0) < 1 or p_quantity > 99 then raise exception 'Invalid quantity'; end if;
  if clean_type not in ('FOOD', 'DRINK') then raise exception 'Invalid item type'; end if;

  select * into order_row from public.orders
  where id = p_order_id and status not in ('paid', 'cancelled')
  for update;
  if order_row.id is null then raise exception 'Active order not found'; end if;

  insert into public.order_items (
    order_id, menu_item_id, quantity, note, unit_price, status,
    custom_name, custom_item_type, custom_kitchen_category, updated_by
  ) values (
    p_order_id, null, p_quantity, nullif(btrim(coalesce(p_note, '')), ''), p_unit_price, 'confirmed',
    clean_name, clean_type,
    case when clean_type = 'DRINK' then 'BAR' else coalesce(nullif(btrim(p_kitchen_category), ''), 'KITCHEN') end,
    auth.uid()
  )
  returning * into result;

  return result;
end;
$$;

create or replace function public.set_custom_pos_order_item_quantity(
  p_order_item_id uuid,
  p_quantity integer,
  p_note text default null
)
returns public.order_items
language plpgsql security definer set search_path = ''
as $$
declare
  current_item public.order_items;
  result public.order_items;
begin
  if not public.has_staff_role(array['admin', 'cashier', 'waiter']::public.staff_role[]) then
    raise exception 'POS access required';
  end if;
  select * into current_item from public.order_items
  where id = p_order_item_id and menu_item_id is null
  for update;
  if current_item.id is null then raise exception 'Custom item not found'; end if;
  if current_item.status <> 'confirmed' and p_quantity < current_item.quantity then
    raise exception 'Submitted items cannot be reduced';
  end if;

  if p_quantity <= 0 then
    if current_item.status <> 'confirmed' then raise exception 'Submitted items cannot be removed'; end if;
    delete from public.order_items where id = p_order_item_id returning * into result;
  else
    update public.order_items
    set quantity = least(p_quantity, 99),
        note = nullif(btrim(coalesce(p_note, '')), ''),
        updated_at = now(),
        updated_by = auth.uid()
    where id = p_order_item_id returning * into result;
  end if;
  return result;
end;
$$;

create or replace function public.split_order_item_to_table(
  p_order_item_id uuid,
  p_quantity integer,
  p_target_table_id uuid
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  source_item public.order_items;
  source_order public.orders;
  target_session public.dining_sessions;
  target_order public.orders;
begin
  if not public.is_staff() then raise exception 'Staff access required'; end if;
  if p_quantity < 1 then raise exception 'Quantity must be positive'; end if;

  select * into source_item from public.order_items where id = p_order_item_id for update;
  if source_item.id is null or p_quantity > source_item.quantity then raise exception 'Invalid quantity'; end if;
  select * into source_order from public.orders where id = source_item.order_id for update;
  if source_order.table_id = p_target_table_id then raise exception 'Choose another table'; end if;

  select * into target_session from public.dining_sessions
  where table_id = p_target_table_id and closed_at is null
  order by opened_at desc limit 1 for update;

  if target_session.id is null then
    insert into public.dining_sessions (table_id, customer_token)
    values (p_target_table_id, source_order.customer_token)
    returning * into target_session;
  end if;

  select * into target_order from public.orders
  where table_id = p_target_table_id and status in ('pending', 'confirmed', 'cooking')
  order by created_at desc limit 1 for update;

  if target_order.id is null then
    insert into public.orders (session_id, table_id, customer_token, status)
    values (target_session.id, p_target_table_id, source_order.customer_token, source_order.status)
    returning * into target_order;
  end if;

  if p_quantity = source_item.quantity then
    update public.order_items set order_id = target_order.id where id = source_item.id;
  else
    update public.order_items set quantity = quantity - p_quantity where id = source_item.id;
    insert into public.order_items (
      order_id, menu_item_id, quantity, note, unit_price, status,
      custom_name, custom_name_de, custom_item_type, custom_kitchen_category,
      submitted_at, started_at, ready_at, served_at, updated_by
    )
    values (
      target_order.id, source_item.menu_item_id, p_quantity, source_item.note,
      source_item.unit_price, source_item.status, source_item.custom_name,
      source_item.custom_name_de, source_item.custom_item_type,
      source_item.custom_kitchen_category, source_item.submitted_at,
      source_item.started_at, source_item.ready_at, source_item.served_at, auth.uid()
    );
  end if;

  update public.restaurant_tables set status = 'occupied' where id = p_target_table_id;
  return target_order.id;
end;
$$;

create or replace function public.queue_kitchen_items()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare menu_row public.menu_items; order_row public.orders; table_number text;
begin
  if new.status = 'pending' and old.status = 'confirmed' then
    if new.menu_item_id is not null then
      select * into menu_row from public.menu_items where id = new.menu_item_id;
    end if;
    select * into order_row from public.orders where id = new.order_id;
    select number into table_number from public.restaurant_tables where id = order_row.table_id;
    insert into public.print_jobs (job_type, station, order_id, payload)
    values (
      'kitchen',
      coalesce(new.custom_kitchen_category, menu_row.kitchen_category, 'KITCHEN'),
      new.order_id,
      jsonb_build_object(
        'order_number', order_row.order_number,
        'table', table_number,
        'submitted_at', new.submitted_at,
        'item_name', coalesce(new.custom_name, menu_row.name),
        'quantity', new.quantity,
        'note', new.note,
        'station', coalesce(new.custom_kitchen_category, menu_row.kitchen_category, 'KITCHEN'),
        'is_custom', new.menu_item_id is null
      )
    );
  end if;
  return new;
end;
$$;

create or replace function public.checkout_order(
  p_order_id uuid,
  p_payment_method public.payment_method,
  p_discount_percent numeric default 0,
  p_cash_given integer default 0
)
returns public.invoices
language plpgsql security definer set search_path = ''
as $$
declare
  order_row public.orders;
  invoice_row public.invoices;
  subtotal_value integer;
  discount_rate numeric;
  discount_value integer;
  total_value integer;
  cash_value integer;
begin
  if not public.is_staff() then raise exception 'Staff access required'; end if;
  select * into order_row from public.orders
  where id = p_order_id and status not in ('paid', 'cancelled') for update;
  if order_row.id is null then raise exception 'Active order not found'; end if;

  select coalesce(sum(quantity * unit_price), 0)::integer into subtotal_value
  from public.order_items where order_id = p_order_id and status <> 'cancelled';
  if subtotal_value <= 0 then raise exception 'Order has no payable items'; end if;

  discount_rate := greatest(0, least(coalesce(p_discount_percent, 0), 100));
  discount_value := round(subtotal_value * discount_rate / 100.0)::integer;
  total_value := greatest(0, subtotal_value - discount_value);
  cash_value := greatest(0, coalesce(p_cash_given, 0));
  if p_payment_method = 'cash' and cash_value < total_value then
    raise exception 'Cash given is less than total';
  end if;

  insert into public.invoices (
    order_id, session_id, table_id, subtotal, discount_percent,
    discount_amount, total, payment_method, cash_given, change_due, created_by
  ) values (
    order_row.id, order_row.session_id, order_row.table_id, subtotal_value, discount_rate,
    discount_value, total_value, p_payment_method,
    case when p_payment_method = 'cash' then cash_value else 0 end,
    case when p_payment_method = 'cash' then cash_value - total_value else 0 end,
    auth.uid()
  ) returning * into invoice_row;

  insert into public.invoice_items (
    invoice_id, menu_item_id, item_name, item_name_de, item_type,
    quantity, unit_price, note, line_total
  )
  select invoice_row.id, oi.menu_item_id,
    coalesce(oi.custom_name, mi.name),
    coalesce(oi.custom_name_de, mi.name_de),
    coalesce(oi.custom_item_type, mi.item_type),
    oi.quantity, oi.unit_price, oi.note, oi.quantity * oi.unit_price
  from public.order_items oi
  left join public.menu_items mi on mi.id = oi.menu_item_id
  where oi.order_id = p_order_id and oi.status <> 'cancelled';

  insert into public.payments (order_id, method, amount, paid_at)
  values (p_order_id, p_payment_method, total_value, invoice_row.paid_at);
  update public.order_items set status = 'paid', updated_at = now(), updated_by = auth.uid()
  where order_id = p_order_id and status <> 'cancelled';
  update public.orders set status = 'paid', updated_at = now() where id = p_order_id;
  update public.dining_sessions set closed_at = now(), updated_at = now() where id = order_row.session_id;
  update public.restaurant_tables set status = 'cleaning', updated_at = now() where id = order_row.table_id;
  return invoice_row;
end;
$$;
