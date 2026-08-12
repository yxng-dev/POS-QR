create table if not exists public.staff_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  device_label text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists staff_push_subscriptions_staff_idx
  on public.staff_push_subscriptions(staff_id, updated_at desc);

alter table public.staff_push_subscriptions enable row level security;

drop policy if exists "admins manage own push subscriptions" on public.staff_push_subscriptions;
create policy "admins manage own push subscriptions"
  on public.staff_push_subscriptions for all to authenticated
  using (public.is_admin() and staff_id = auth.uid())
  with check (public.is_admin() and staff_id = auth.uid());

create table if not exists public.guest_payment_requests (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.dining_sessions(id) on delete cascade,
  table_id uuid not null references public.restaurant_tables(id) on delete cascade,
  table_number text not null,
  guest_count integer not null default 0,
  requested_at timestamptz not null default now(),
  reminder_count integer not null default 0,
  delivery_count integer not null default 0,
  last_delivery_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists guest_payment_requests_open_idx
  on public.guest_payment_requests(requested_at desc) where resolved_at is null;

alter table public.guest_payment_requests enable row level security;

drop policy if exists "staff reads guest payment requests" on public.guest_payment_requests;
create policy "staff reads guest payment requests"
  on public.guest_payment_requests for select to authenticated
  using (public.has_staff_role(array['admin', 'waiter', 'cashier']::public.staff_role[]));

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'guest_payment_requests'
  ) then
    alter publication supabase_realtime add table public.guest_payment_requests;
  end if;
end;
$$;

create or replace function public.request_guest_session_payment(
  p_table_token uuid,
  p_guest_token uuid,
  p_expected_session_id uuid,
  p_expected_session_nonce uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  table_row public.restaurant_tables;
  session_row public.dining_sessions;
  request_row public.guest_payment_requests;
  should_notify boolean := false;
  request_time timestamptz := now();
begin
  if p_expected_session_id is null or p_expected_session_nonce is null then
    raise exception 'A bound table session is required';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_table_token::text, 0));

  select * into table_row
  from public.restaurant_tables
  where qr_token = p_table_token
  for update;

  if table_row.id is null then raise exception 'Table QR code is invalid'; end if;
  if table_row.status not in ('occupied', 'paying') then raise exception 'TABLE_NOT_OPEN'; end if;

  select * into session_row
  from public.dining_sessions
  where table_id = table_row.id and closed_at is null
  order by opened_at desc limit 1
  for update;

  if session_row.id is null then raise exception 'Table has not been opened by staff'; end if;
  if session_row.id <> p_expected_session_id or session_row.session_nonce <> p_expected_session_nonce then
    raise exception 'STALE_TABLE_SESSION';
  end if;
  if session_row.status not in ('open', 'payment_pending') then
    raise exception 'Table session cannot request payment';
  end if;

  select * into request_row
  from public.guest_payment_requests
  where session_id = session_row.id
  for update;

  if request_row.id is null then
    insert into public.guest_payment_requests(session_id, table_id, table_number, guest_count, requested_at)
    values (session_row.id, table_row.id, coalesce(table_row.label, table_row.number), coalesce(session_row.guest_count, 0), request_time)
    returning * into request_row;
    should_notify := true;
  elsif request_row.resolved_at is not null or request_row.requested_at <= request_time - interval '2 minutes' then
    update public.guest_payment_requests
    set requested_at = request_time,
        reminder_count = reminder_count + 1,
        resolved_at = null,
        updated_at = request_time
    where id = request_row.id
    returning * into request_row;
    should_notify := true;
  end if;

  update public.dining_sessions
  set status = 'payment_pending',
      payment_requested_at = coalesce(payment_requested_at, request_time),
      updated_at = request_time
  where id = session_row.id;

  update public.restaurant_tables
  set status = 'paying', updated_at = request_time
  where id = table_row.id;

  return jsonb_build_object(
    'request_id', request_row.id,
    'session_id', session_row.id,
    'table_id', table_row.id,
    'table_number', coalesce(table_row.label, table_row.number),
    'guest_count', coalesce(session_row.guest_count, 0),
    'requested_at', request_row.requested_at,
    'should_notify', should_notify,
    'already_requested', not should_notify
  );
end;
$$;

revoke execute on function public.request_guest_session_payment(uuid, uuid, uuid, uuid) from public;
grant execute on function public.request_guest_session_payment(uuid, uuid, uuid, uuid) to anon, authenticated;

create or replace function public.resolve_guest_payment_request()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'payment_pending' and new.status <> 'payment_pending' then
    update public.guest_payment_requests
    set resolved_at = coalesce(resolved_at, now()), updated_at = now()
    where session_id = new.id and resolved_at is null;
  end if;
  return new;
end;
$$;

drop trigger if exists resolve_guest_payment_request on public.dining_sessions;
create trigger resolve_guest_payment_request
after update of status on public.dining_sessions
for each row execute function public.resolve_guest_payment_request();
