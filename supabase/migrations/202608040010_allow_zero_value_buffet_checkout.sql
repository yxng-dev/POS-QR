-- Buffet-inclusive dishes legitimately have a zero payable value. They still
-- need an immutable invoice so the visit can be closed and audited.
do $$
declare function_definition text; updated_definition text;
begin
  select pg_get_functiondef('public.checkout_order_items(uuid,jsonb,public.payment_method,numeric,integer,integer)'::regprocedure)
  into function_definition;
  updated_definition := replace(function_definition,
    'if subtotal_value <= 0 then raise exception ''Selection has no payable value''; end if;',
    'if subtotal_value < 0 then raise exception ''Selection has invalid payable value''; end if;');
  if updated_definition = function_definition then raise exception 'Checkout value guard was not found'; end if;
  execute updated_definition;
end;
$$;

create or replace function public.cancel_session_payment(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare order_row public.orders;
begin
  if not public.has_staff_role(array['admin','waiter','cashier']::public.staff_role[]) then
    raise exception 'POS access required';
  end if;
  select * into order_row from public.orders where id=p_order_id and status not in ('paid','cancelled') for update;
  if order_row.id is null then return; end if;
  if exists (select 1 from public.invoices where order_id=p_order_id) then return; end if;
  update public.dining_sessions set status='open', payment_requested_at=null, updated_at=now()
    where id=order_row.session_id and closed_at is null and status='payment_pending';
  update public.restaurant_tables set status='occupied', updated_at=now()
    where id=order_row.table_id and status='paying';
end;
$$;

revoke execute on function public.cancel_session_payment(uuid) from public;
grant execute on function public.cancel_session_payment(uuid) to authenticated;
