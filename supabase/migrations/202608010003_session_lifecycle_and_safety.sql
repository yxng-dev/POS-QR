-- Restaurant session lifecycle, kitchen submission batches and idempotent POS operations.
-- This migration is additive and keeps the existing POS RPCs available for older clients.

alter table public.dining_sessions
  add column if not exists status text not null default 'open'
    check (status in ('pending', 'open', 'payment_pending', 'cleaning', 'closed', 'cancelled', 'merged')),
  add column if not exists payment_requested_at timestamptz,
  add column if not exists cleaning_started_at timestamptz,
  add column if not exists merged_into_session_id uuid references public.dining_sessions(id),
  add column if not exists closed_by uuid references public.staff(id),
  add column if not exists close_reason text;

update public.dining_sessions
set status = case when closed_at is null then 'open' else 'closed' end
where status is distinct from case when closed_at is null then 'open' else 'closed' end;

create table if not exists public.session_tables (
  session_id uuid not null references public.dining_sessions(id) on delete cascade,
  table_id uuid not null references public.restaurant_tables(id),
  is_primary boolean not null default false,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (session_id, table_id, joined_at)
);

insert into public.session_tables (session_id, table_id, is_primary, joined_at, left_at)
select id, table_id, true, opened_at, closed_at from public.dining_sessions
on conflict do nothing;

create index if not exists session_tables_active_session_idx
  on public.session_tables(session_id) where left_at is null;
create index if not exists session_tables_active_table_idx
  on public.session_tables(table_id) where left_at is null;
create unique index if not exists session_tables_one_primary_per_session_idx
  on public.session_tables(session_id) where left_at is null and is_primary;

create table if not exists public.order_submission_batches (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  submitted_by uuid references public.staff(id),
  guest_token uuid,
  idempotency_key uuid not null unique,
  submitted_at timestamptz not null default now()
);

alter table public.order_items
  add column if not exists submission_batch_id uuid references public.order_submission_batches(id),
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references public.staff(id),
  add column if not exists void_reason text,
  add column if not exists guest_token uuid;

alter table public.payments
  add column if not exists session_id uuid references public.dining_sessions(id),
  add column if not exists staff_id uuid references public.staff(id),
  add column if not exists idempotency_key uuid,
  add column if not exists terminal_id text,
  add column if not exists status text not null default 'completed'
    check (status in ('pending', 'completed', 'failed', 'refunded', 'voided'));

update public.payments p
set session_id = o.session_id
from public.orders o
where p.order_id = o.id and p.session_id is null;

create unique index if not exists payments_idempotency_key_idx
  on public.payments(idempotency_key) where idempotency_key is not null;

create table if not exists public.pos_operation_results (
  idempotency_key uuid primary key,
  operation text not null,
  actor_id uuid,
  resource_id uuid,
  result jsonb,
  created_at timestamptz not null default now()
);

alter table public.session_tables enable row level security;
alter table public.order_submission_batches enable row level security;
alter table public.pos_operation_results enable row level security;

create policy "staff reads session tables" on public.session_tables for select to authenticated
using (public.is_staff());
create policy "staff reads submission batches" on public.order_submission_batches for select to authenticated
using (public.is_staff());
create policy "staff reads operation results" on public.pos_operation_results for select to authenticated
using (public.is_staff() and actor_id = auth.uid());

create or replace function public.submit_pos_order_safe(p_order_id uuid, p_idempotency_key uuid)
returns public.orders
language plpgsql security definer set search_path = ''
as $$
declare
  cached public.pos_operation_results;
  batch_row public.order_submission_batches;
  result public.orders;
begin
  if not public.has_staff_role(array['admin', 'waiter', 'cashier']::public.staff_role[]) then
    raise exception 'POS access required';
  end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;

  select * into cached from public.pos_operation_results
  where idempotency_key = p_idempotency_key for update;
  if cached.idempotency_key is not null then
    if cached.operation <> 'submit_order' or cached.actor_id is distinct from auth.uid() then
      raise exception 'Idempotency key conflict';
    end if;
    select * into result from public.orders where id = cached.resource_id;
    return result;
  end if;

  perform 1 from public.orders where id = p_order_id for update;
  insert into public.order_submission_batches(order_id, submitted_by, idempotency_key)
  values (p_order_id, auth.uid(), p_idempotency_key) returning * into batch_row;

  update public.order_items
  set submission_batch_id = batch_row.id
  where order_id = p_order_id and status = 'confirmed' and submission_batch_id is null;

  result := public.submit_pos_order(p_order_id);
  insert into public.pos_operation_results(idempotency_key, operation, actor_id, resource_id, result)
  values (p_idempotency_key, 'submit_order', auth.uid(), result.id, to_jsonb(result));
  return result;
end;
$$;

create or replace function public.checkout_order_items_safe(
  p_order_id uuid,
  p_items jsonb,
  p_payment_method public.payment_method,
  p_discount_percent numeric default 0,
  p_cash_given integer default 0,
  p_discount_amount integer default 0,
  p_idempotency_key uuid default gen_random_uuid(),
  p_terminal_id text default null
)
returns public.invoices
language plpgsql security definer set search_path = ''
as $$
declare
  cached public.pos_operation_results;
  result public.invoices;
begin
  if not public.has_staff_role(array['admin', 'cashier', 'waiter']::public.staff_role[]) then
    raise exception 'POS access required';
  end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;

  select * into cached from public.pos_operation_results
  where idempotency_key = p_idempotency_key for update;
  if cached.idempotency_key is not null then
    if cached.operation <> 'checkout' or cached.actor_id is distinct from auth.uid() then
      raise exception 'Idempotency key conflict';
    end if;
    select * into result from public.invoices where id = cached.resource_id;
    return result;
  end if;

  perform 1 from public.orders where id = p_order_id for update;
  result := public.checkout_order_items(
    p_order_id, p_items, p_payment_method, p_discount_percent,
    p_cash_given, p_discount_amount
  );

  update public.payments
  set idempotency_key = p_idempotency_key,
      session_id = result.session_id,
      staff_id = auth.uid(),
      terminal_id = nullif(btrim(p_terminal_id), '')
  where id = (
    select id from public.payments
    where order_id = p_order_id and idempotency_key is null
    order by paid_at desc, id desc limit 1
  );

  insert into public.pos_operation_results(idempotency_key, operation, actor_id, resource_id, result)
  values (p_idempotency_key, 'checkout', auth.uid(), result.id, to_jsonb(result));
  return result;
end;
$$;

create or replace function public.void_order_item(
  p_order_item_id uuid,
  p_quantity integer,
  p_reason text
)
returns public.order_items
language plpgsql security definer set search_path = ''
as $$
declare
  source_row public.order_items;
  result public.order_items;
begin
  if not public.has_staff_role(array['admin', 'waiter', 'cashier', 'kitchen']::public.staff_role[]) then
    raise exception 'Staff access required';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Cancellation reason is required'; end if;

  select * into source_row from public.order_items
  where id = p_order_item_id and status not in ('paid', 'cancelled') for update;
  if source_row.id is null then raise exception 'Active order item not found'; end if;
  if p_quantity <= 0 or p_quantity > source_row.quantity then raise exception 'Invalid quantity'; end if;
  if source_row.status in ('cooking', 'ready', 'served') and not public.has_staff_role(array['admin']::public.staff_role[]) then
    raise exception 'Manager approval required after preparation has started';
  end if;

  if p_quantity = source_row.quantity then
    update public.order_items set status = 'cancelled', voided_at = now(), voided_by = auth.uid(),
      void_reason = btrim(p_reason), updated_at = now(), updated_by = auth.uid()
    where id = source_row.id returning * into result;
  else
    update public.order_items set quantity = quantity - p_quantity, updated_at = now(), updated_by = auth.uid()
    where id = source_row.id;
    insert into public.order_items(
      order_id, menu_item_id, quantity, note, unit_price, status, submitted_at,
      started_at, ready_at, served_at, updated_by, custom_name, custom_name_de,
      custom_item_type, custom_kitchen_category, submission_batch_id,
      voided_at, voided_by, void_reason, guest_token
    ) values (
      source_row.order_id, source_row.menu_item_id, p_quantity, source_row.note,
      source_row.unit_price, 'cancelled', source_row.submitted_at, source_row.started_at,
      source_row.ready_at, source_row.served_at, auth.uid(), source_row.custom_name,
      source_row.custom_name_de, source_row.custom_item_type, source_row.custom_kitchen_category,
      source_row.submission_batch_id, now(), auth.uid(), btrim(p_reason), source_row.guest_token
    ) returning * into result;
  end if;
  return result;
end;
$$;

create or replace function public.request_session_payment(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s_id uuid; t_id uuid;
begin
  if not public.has_staff_role(array['admin', 'waiter', 'cashier']::public.staff_role[]) then raise exception 'POS access required'; end if;
  select session_id, table_id into s_id, t_id from public.orders where id = p_order_id and status not in ('paid', 'cancelled') for update;
  if s_id is null then raise exception 'Active order not found'; end if;
  update public.dining_sessions set status = 'payment_pending', payment_requested_at = now(), updated_at = now() where id = s_id;
  update public.restaurant_tables set status = 'paying', updated_at = now() where id = t_id;
end;
$$;

-- Existing checkout RPC closes the session when the final item is paid. Keep lifecycle columns consistent.
create or replace function public.sync_session_lifecycle_after_checkout()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'paid' and old.status is distinct from new.status then
    update public.dining_sessions set status = 'cleaning', cleaning_started_at = now(), updated_at = now()
    where id = new.session_id and closed_at is not null;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_session_lifecycle_after_checkout on public.orders;
create trigger sync_session_lifecycle_after_checkout after update of status on public.orders
for each row execute function public.sync_session_lifecycle_after_checkout();

grant execute on function public.submit_pos_order_safe(uuid, uuid) to authenticated;
grant execute on function public.checkout_order_items_safe(uuid, jsonb, public.payment_method, numeric, integer, integer, uuid, text) to authenticated;
grant execute on function public.void_order_item(uuid, integer, text) to authenticated;
grant execute on function public.request_session_payment(uuid) to authenticated;
