drop function if exists public.checkout_order(uuid, public.payment_method, numeric, integer);

create or replace function public.checkout_order(
  p_order_id uuid,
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
  subtotal_value integer;
  discount_rate numeric;
  percent_discount_value integer;
  fixed_discount_value integer;
  discount_value integer;
  total_value integer;
  cash_value integer;
begin
  if not public.is_staff() then raise exception 'Staff access required'; end if;

  select * into order_row from public.orders
  where id = p_order_id and status not in ('paid', 'cancelled')
  for update;
  if order_row.id is null then raise exception 'Active order not found'; end if;

  select coalesce(sum(quantity * unit_price), 0)::integer into subtotal_value
  from public.order_items
  where order_id = p_order_id and status <> 'cancelled';
  if subtotal_value <= 0 then raise exception 'Order has no payable items'; end if;

  discount_rate := greatest(0, least(coalesce(p_discount_percent, 0), 100));
  percent_discount_value := round(subtotal_value * discount_rate / 100.0)::integer;
  fixed_discount_value := greatest(0, least(coalesce(p_discount_amount, 0), subtotal_value));
  discount_value := greatest(percent_discount_value, fixed_discount_value);
  total_value := greatest(0, subtotal_value - discount_value);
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
    case when fixed_discount_value > percent_discount_value and subtotal_value > 0
      then round((fixed_discount_value::numeric * 100) / subtotal_value, 2)
      else discount_rate
    end,
    discount_value, total_value, p_payment_method,
    case when p_payment_method = 'cash' then cash_value else 0 end,
    case when p_payment_method = 'cash' then cash_value - total_value else 0 end,
    auth.uid()
  )
  returning * into invoice_row;

  insert into public.invoice_items (
    invoice_id, menu_item_id, item_name, item_name_de, item_type,
    quantity, unit_price, note, line_total
  )
  select
    invoice_row.id,
    oi.menu_item_id,
    coalesce(oi.custom_name, mi.name),
    coalesce(oi.custom_name_de, mi.name_de),
    coalesce(oi.custom_item_type, mi.item_type),
    oi.quantity,
    oi.unit_price,
    oi.note,
    oi.quantity * oi.unit_price
  from public.order_items oi
  left join public.menu_items mi on mi.id = oi.menu_item_id
  where oi.order_id = p_order_id and oi.status <> 'cancelled';

  insert into public.payments (order_id, method, amount, paid_at)
  values (p_order_id, p_payment_method, total_value, invoice_row.paid_at);

  update public.order_items
  set status = 'paid', updated_at = now(), updated_by = auth.uid()
  where order_id = p_order_id and status <> 'cancelled';

  update public.orders set status = 'paid', updated_at = now() where id = p_order_id;
  update public.dining_sessions set closed_at = now(), updated_at = now() where id = order_row.session_id;
  update public.restaurant_tables set status = 'cleaning', updated_at = now() where id = order_row.table_id;

  return invoice_row;
end;
$$;
