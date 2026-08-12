-- Keep receipt and kitchen print payloads bilingual so the bridge can render
-- the configured print language without falling back to the Vietnamese name.

create or replace function public.queue_invoice_print(p_invoice_id uuid, p_reprint boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare invoice_row public.invoices; job_id uuid; job_key text;
begin
  if not public.has_staff_role(array['admin', 'cashier', 'waiter']::public.staff_role[]) then raise exception 'POS access required'; end if;
  select * into invoice_row from public.invoices where id = p_invoice_id;
  if invoice_row.id is null then raise exception 'Invoice not found'; end if;
  job_key := case when p_reprint then 'reprint:' || invoice_row.id || ':' || gen_random_uuid()
                  else 'receipt:' || invoice_row.id end;
  insert into public.print_jobs (job_type, station, invoice_id, order_id, payload, idempotency_key)
  select case when p_reprint then 'reprint'::public.print_job_type else 'receipt'::public.print_job_type end,
    'CASHIER', invoice_row.id, invoice_row.order_id,
    jsonb_build_object('invoice_number', invoice_row.invoice_number, 'paid_at', invoice_row.paid_at,
      'table', t.number, 'subtotal', invoice_row.subtotal, 'discount_amount', invoice_row.discount_amount,
      'total', invoice_row.total, 'payment_method', invoice_row.payment_method,
      'cash_given', invoice_row.cash_given, 'change_due', invoice_row.change_due,
      'items', (select jsonb_agg(jsonb_build_object('name', ii.item_name, 'name_de', ii.item_name_de,
        'quantity', ii.quantity, 'unit_price', ii.unit_price, 'line_total', ii.line_total, 'note', ii.note) order by ii.id)
        from public.invoice_items ii where ii.invoice_id = invoice_row.id)), job_key
  from public.restaurant_tables t where t.id = invoice_row.table_id
  on conflict (idempotency_key) where idempotency_key is not null do update set idempotency_key = excluded.idempotency_key
  returning id into job_id;
  return job_id;
end;
$$;

create or replace function public.queue_kitchen_items()
returns trigger language plpgsql security definer set search_path = '' as $$
declare menu_row public.menu_items; order_row public.orders; table_number text; station_name text;
begin
  if new.status = 'pending' and old.status = 'confirmed' then
    select * into menu_row from public.menu_items where id = new.menu_item_id;
    select * into order_row from public.orders where id = new.order_id;
    select number into table_number from public.restaurant_tables where id = order_row.table_id;
    station_name := coalesce(new.custom_kitchen_category, menu_row.kitchen_category,
      case when coalesce(new.custom_item_type, menu_row.item_type) = 'DRINK' then 'BAR' else 'KITCHEN' end);
    insert into public.print_jobs (job_type, station, order_id, payload, idempotency_key)
    values ('kitchen', station_name, new.order_id,
      jsonb_build_object('order_number', order_row.order_number, 'table', table_number,
        'submitted_at', new.submitted_at, 'item_name', coalesce(new.custom_name, menu_row.name),
        'item_name_de', coalesce(new.custom_name_de, menu_row.name_de, new.custom_name, menu_row.name),
        'quantity', new.quantity, 'note', new.note, 'station', station_name),
      'kitchen:' || new.id || ':' || coalesce(new.submission_batch_id::text, 'staff'))
    on conflict (idempotency_key) where idempotency_key is not null do nothing;
  end if;
  return new;
end;
$$;
