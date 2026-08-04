-- Phase 0 integrity: bind QR tabs to one visit, make printing idempotent,
-- enforce buffet surcharge invariants, and remove legacy direct guest writes.

alter table public.dining_sessions
  add column if not exists session_nonce uuid not null default gen_random_uuid();

-- The legacy four-argument function remains callable only from trusted SQL.
revoke execute on function public.place_guest_qr_order(uuid, uuid, jsonb, uuid) from public, anon, authenticated;

create or replace function public.place_guest_qr_order(
  p_table_token uuid,
  p_guest_token uuid,
  p_items jsonb,
  p_idempotency_key uuid,
  p_expected_session_id uuid,
  p_expected_session_nonce uuid
)
returns public.orders
language plpgsql security definer set search_path = ''
as $$
declare
  table_row public.restaurant_tables;
  session_row public.dining_sessions;
begin
  if p_expected_session_id is null or p_expected_session_nonce is null then
    raise exception 'A bound table session is required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_table_token::text, 0));
  select * into table_row from public.restaurant_tables where qr_token = p_table_token;
  if table_row.id is null then raise exception 'Table QR code is invalid'; end if;
  select * into session_row from public.dining_sessions
    where table_id = table_row.id and closed_at is null
    order by opened_at desc limit 1 for update;
  if session_row.id is null then raise exception 'Table has not been opened by staff'; end if;
  if session_row.id <> p_expected_session_id or session_row.session_nonce <> p_expected_session_nonce then
    raise exception 'STALE_TABLE_SESSION';
  end if;
  return public.place_guest_qr_order(p_table_token, p_guest_token, p_items, p_idempotency_key);
end;
$$;

grant execute on function public.place_guest_qr_order(uuid, uuid, jsonb, uuid, uuid, uuid) to anon, authenticated;

create or replace function public.get_guest_qr_state(
  p_table_token uuid,
  p_guest_token uuid,
  p_expected_session_id uuid,
  p_expected_session_nonce uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  table_row public.restaurant_tables;
  session_row public.dining_sessions;
  base_state jsonb;
begin
  select * into table_row from public.restaurant_tables where qr_token = p_table_token;
  if table_row.id is null then return jsonb_build_object('state', 'invalid'); end if;
  select * into session_row from public.dining_sessions
    where table_id = table_row.id and closed_at is null order by opened_at desc limit 1;

  if session_row.id is not null and p_expected_session_id is not null
     and (session_row.id <> p_expected_session_id or session_row.session_nonce <> p_expected_session_nonce) then
    return jsonb_build_object('state', 'stale_session', 'table_status', table_row.status);
  end if;
  if session_row.id is null and p_expected_session_id is not null then
    return jsonb_build_object('state', 'stale_session', 'table_status', table_row.status);
  end if;

  base_state := public.get_guest_qr_state(p_table_token, p_guest_token);
  if session_row.id is not null and base_state->>'state' in ('open', 'ordering_locked') then
    base_state := base_state || jsonb_build_object('session_id', session_row.id, 'session_nonce', session_row.session_nonce);
  end if;
  return base_state;
end;
$$;

grant execute on function public.get_guest_qr_state(uuid, uuid, uuid, uuid) to anon, authenticated;

alter table public.print_jobs
  add column if not exists idempotency_key text,
  add column if not exists max_attempts integer not null default 5 check (max_attempts between 1 and 20),
  add column if not exists next_retry_at timestamptz,
  add column if not exists last_attempt_at timestamptz,
  add column if not exists dead_lettered_at timestamptz;

create unique index if not exists print_jobs_idempotency_key_uidx
  on public.print_jobs(idempotency_key) where idempotency_key is not null;
create index if not exists print_jobs_retry_idx
  on public.print_jobs(status, next_retry_at, created_at);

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
      'items', (select jsonb_agg(jsonb_build_object('name', ii.item_name, 'quantity', ii.quantity,
        'unit_price', ii.unit_price, 'line_total', ii.line_total, 'note', ii.note) order by ii.id)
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
        'quantity', new.quantity, 'note', new.note, 'station', station_name),
      'kitchen:' || new.id || ':' || coalesce(new.submission_batch_id::text, 'staff'))
    on conflict (idempotency_key) where idempotency_key is not null do nothing;
  end if;
  return new;
end;
$$;

update public.menu_items set extra_price = 0 where included_in_buffet;
update public.menu_items set included_in_buffet = true where not included_in_buffet and extra_price = 0;
alter table public.menu_items drop constraint if exists menu_items_buffet_surcharge_consistent;
alter table public.menu_items add constraint menu_items_buffet_surcharge_consistent check (
  (included_in_buffet and extra_price = 0) or (not included_in_buffet and extra_price > 0)
);

drop policy if exists "customer opens session" on public.dining_sessions;
drop policy if exists "customer inserts own order" on public.orders;
drop policy if exists "customer inserts own items" on public.order_items;
