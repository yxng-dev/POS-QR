alter table public.invoices
  drop constraint if exists invoices_order_id_key;

create index if not exists invoices_order_id_idx on public.invoices(order_id);

alter table public.invoice_items
  add column if not exists order_item_id uuid,
  add column if not exists original_unit_price integer,
  add column if not exists item_discount_percent numeric(5,2) not null default 0,
  add column if not exists item_discount_amount integer not null default 0;

create or replace function public.checkout_order_items(
  p_order_id uuid,
  p_items jsonb,
  p_payment_method public.payment_method,
  p_discount_percent numeric default 0,
  p_cash_given integer default 0,
  p_discount_amount integer default 0
)
returns public.invoices
language plpgsql security definer set search_path = ''
as $$
declare
  order_row public.orders;
  invoice_row public.invoices;
  selection record;
  subtotal_value integer;
  item_discount_value integer;
  after_item_discount integer;
  discount_rate numeric;
  percent_discount_value integer;
  fixed_discount_value integer;
  bill_discount_value integer;
  total_discount_value integer;
  total_value integer;
  cash_value integer;
  remaining_count integer;
begin
  if not public.has_staff_role(array['admin', 'cashier', 'waiter']::public.staff_role[]) then
    raise exception 'POS access required';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Select at least one item';
  end if;

  select * into order_row
  from public.orders
  where id = p_order_id and status not in ('paid', 'cancelled')
  for update;
  if order_row.id is null then raise exception 'Active order not found'; end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_items) as x(order_item_id uuid, quantity integer, discount_percent numeric)
    group by x.order_item_id
    having count(*) > 1
  ) then
    raise exception 'Duplicate order item selection';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_items) as x(order_item_id uuid, quantity integer, discount_percent numeric)
    left join public.order_items oi on oi.id = x.order_item_id and oi.order_id = p_order_id
    where oi.id is null
      or oi.status = 'cancelled'
      or x.quantity is null
      or x.quantity <= 0
      or x.quantity > oi.quantity
      or coalesce(x.discount_percent, 0) < 0
      or coalesce(x.discount_percent, 0) > 100
  ) then
    raise exception 'Invalid item selection';
  end if;

  perform 1
  from public.order_items oi
  join jsonb_to_recordset(p_items) as x(order_item_id uuid, quantity integer, discount_percent numeric)
    on x.order_item_id = oi.id
  where oi.order_id = p_order_id
  for update of oi;

  select
    coalesce(sum(oi.unit_price * x.quantity), 0)::integer,
    coalesce(sum(round(oi.unit_price * x.quantity * greatest(0, least(coalesce(x.discount_percent, 0), 100)) / 100.0)), 0)::integer
  into subtotal_value, item_discount_value
  from jsonb_to_recordset(p_items) as x(order_item_id uuid, quantity integer, discount_percent numeric)
  join public.order_items oi on oi.id = x.order_item_id and oi.order_id = p_order_id;

  if subtotal_value <= 0 then raise exception 'Selection has no payable value'; end if;

  after_item_discount := greatest(0, subtotal_value - item_discount_value);
  discount_rate := greatest(0, least(coalesce(p_discount_percent, 0), 100));
  percent_discount_value := round(after_item_discount * discount_rate / 100.0)::integer;
  fixed_discount_value := greatest(0, least(coalesce(p_discount_amount, 0), after_item_discount));
  bill_discount_value := greatest(percent_discount_value, fixed_discount_value);
  total_discount_value := item_discount_value + bill_discount_value;
  total_value := greatest(0, subtotal_value - total_discount_value);
  cash_value := greatest(0, coalesce(p_cash_given, 0));

  if p_payment_method = 'cash' and cash_value < total_value then
    raise exception 'Cash given is less than total';
  end if;

  insert into public.invoices (
    order_id, session_id, table_id, subtotal, discount_percent,
    discount_amount, total, payment_method, cash_given, change_due, created_by
  )
  values (
    order_row.id, order_row.session_id, order_row.table_id, subtotal_value,
    case when subtotal_value > 0 then round(total_discount_value::numeric * 100 / subtotal_value, 2) else 0 end,
    total_discount_value, total_value, p_payment_method,
    case when p_payment_method = 'cash' then cash_value else 0 end,
    case when p_payment_method = 'cash' then cash_value - total_value else 0 end,
    auth.uid()
  )
  returning * into invoice_row;

  insert into public.invoice_items (
    invoice_id, order_item_id, menu_item_id, item_name, item_name_de, item_type,
    quantity, unit_price, original_unit_price, item_discount_percent,
    item_discount_amount, note, line_total
  )
  select
    invoice_row.id,
    oi.id,
    oi.menu_item_id,
    coalesce(oi.custom_name, mi.name),
    coalesce(oi.custom_name_de, mi.name_de),
    coalesce(oi.custom_item_type, mi.item_type),
    x.quantity,
    greatest(0, oi.unit_price - round(oi.unit_price * greatest(0, least(coalesce(x.discount_percent, 0), 100)) / 100.0)::integer),
    oi.unit_price,
    greatest(0, least(coalesce(x.discount_percent, 0), 100)),
    round(oi.unit_price * x.quantity * greatest(0, least(coalesce(x.discount_percent, 0), 100)) / 100.0)::integer,
    oi.note,
    greatest(0, oi.unit_price * x.quantity - round(oi.unit_price * x.quantity * greatest(0, least(coalesce(x.discount_percent, 0), 100)) / 100.0)::integer)
  from jsonb_to_recordset(p_items) as x(order_item_id uuid, quantity integer, discount_percent numeric)
  join public.order_items oi on oi.id = x.order_item_id and oi.order_id = p_order_id
  left join public.menu_items mi on mi.id = oi.menu_item_id;

  insert into public.payments (order_id, method, amount, paid_at)
  values (p_order_id, p_payment_method, total_value, invoice_row.paid_at);

  for selection in
    select x.order_item_id, x.quantity, oi.quantity as current_quantity
    from jsonb_to_recordset(p_items) as x(order_item_id uuid, quantity integer, discount_percent numeric)
    join public.order_items oi on oi.id = x.order_item_id and oi.order_id = p_order_id
  loop
    if selection.quantity >= selection.current_quantity then
      delete from public.order_items where id = selection.order_item_id;
    else
      update public.order_items
      set quantity = quantity - selection.quantity, updated_at = now(), updated_by = auth.uid()
      where id = selection.order_item_id;
    end if;
  end loop;

  select count(*)::integer into remaining_count
  from public.order_items
  where order_id = p_order_id and status <> 'cancelled';

  if remaining_count = 0 then
    update public.orders set status = 'paid', updated_at = now() where id = p_order_id;
    update public.dining_sessions set closed_at = now(), updated_at = now() where id = order_row.session_id;
    update public.restaurant_tables set status = 'cleaning', updated_at = now() where id = order_row.table_id;
  else
    update public.orders set status = 'pending', updated_at = now() where id = p_order_id;
    update public.restaurant_tables set status = 'occupied', updated_at = now() where id = order_row.table_id;
  end if;

  return invoice_row;
end;
$$;
