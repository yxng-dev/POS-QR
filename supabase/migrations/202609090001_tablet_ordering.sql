-- Replace public QR access with revocable, staff-provisioned tablet credentials.
-- Historical ordering functions remain private implementation details so bills,
-- kitchen processing, round limits and immutable invoice data are preserved.
begin;
create table public.ordering_tablets (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  table_id uuid not null references public.restaurant_tables(id),
  token_hash text not null unique,
  is_active boolean not null default true,
  assigned_by uuid references public.staff(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.ordering_tablets enable row level security;
revoke all on public.ordering_tablets from anon, authenticated;
grant select(id,name,table_id,is_active,assigned_by,updated_at) on public.ordering_tablets to authenticated;
create policy "floor staff read registered tablets" on public.ordering_tablets for select to authenticated
  using (public.has_staff_role(array['admin','waiter','cashier']::public.staff_role[]));

create function public.configure_ordering_tablet(p_device_token text, p_table_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare tablet_id uuid;
begin
  if not public.has_staff_role(array['admin','waiter','cashier']::public.staff_role[]) then raise exception 'Staff access required'; end if;
  if p_device_token is null or p_device_token !~ '^[0-9a-f]{64}$' then raise exception 'Invalid device token'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then raise exception 'Invalid device name'; end if;
  insert into public.ordering_tablets(name,table_id,token_hash,assigned_by)
  values (btrim(p_name),p_table_id,encode(sha256(convert_to(p_device_token,'UTF8')),'hex'),auth.uid())
  on conflict (token_hash) do update set name=excluded.name,table_id=excluded.table_id,is_active=true,assigned_by=auth.uid(),updated_at=now()
  returning id into tablet_id;
  return tablet_id;
end;
$$;
revoke execute on function public.configure_ordering_tablet(text,uuid,text) from public,anon;
grant execute on function public.configure_ordering_tablet(text,uuid,text) to authenticated;

create function public.revoke_ordering_tablet(p_tablet_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_staff_role(array['admin','waiter','cashier']::public.staff_role[]) then raise exception 'Staff access required'; end if;
  update public.ordering_tablets set is_active=false,updated_at=now() where id=p_tablet_id;
end;
$$;
revoke execute on function public.revoke_ordering_tablet(uuid) from public,anon;
grant execute on function public.revoke_ordering_tablet(uuid) to authenticated;

create function public.tablet_operation(
  p_device_token text, p_action text default 'state', p_expected_session_id uuid default null,
  p_expected_session_nonce uuid default null, p_items jsonb default null,
  p_idempotency_key uuid default null, p_message text default ''
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare tablet_row public.ordering_tablets; table_row public.restaurant_tables;
  session_row public.dining_sessions; result jsonb; order_row public.orders; cached public.pos_operation_results;
begin
  if p_device_token is null or p_device_token !~ '^[0-9a-f]{64}$' then raise exception 'TABLET_NOT_AUTHORIZED'; end if;
  select * into tablet_row from public.ordering_tablets
    where token_hash=encode(sha256(convert_to(p_device_token,'UTF8')),'hex') and is_active for share;
  if tablet_row.id is null then raise exception 'TABLET_NOT_AUTHORIZED'; end if;
  select * into table_row from public.restaurant_tables where id=tablet_row.table_id;
  -- Use the existing operation lock before session locks (consistent lock order).
  perform pg_advisory_xact_lock(hashtextextended(table_row.qr_token::text,0));
  select * into session_row from public.dining_sessions where table_id=table_row.id and closed_at is null
    order by opened_at desc limit 1 for update;
  if p_action = 'state' then
    result := jsonb_build_object('table_id',table_row.id,'table_number',coalesce(nullif(table_row.label,''),table_row.number),
      'table_status',table_row.status,'device_name',tablet_row.name,'server_time',now());
    if session_row.id is null or table_row.status in ('available','cleaning') then
      return result || jsonb_build_object('state','not_open','items','[]'::jsonb);
    end if;
    result := result || public.get_guest_qr_state(table_row.qr_token,tablet_row.id,session_row.id,session_row.session_nonce);
    return result || jsonb_build_object('items',public.get_guest_order_status(table_row.qr_token,tablet_row.id,session_row.id,session_row.session_nonce)->'items');
  end if;
  if session_row.id is null or session_row.id is distinct from p_expected_session_id
    or session_row.session_nonce is distinct from p_expected_session_nonce then raise exception 'STALE_TABLE_SESSION'; end if;
  if table_row.status not in ('occupied','paying') then raise exception 'TABLE_NOT_OPEN'; end if;
  if p_action = 'order' then
    if p_idempotency_key is null then raise exception 'Idempotency key required'; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text,1));
    select * into cached from public.pos_operation_results where idempotency_key=p_idempotency_key;
    if cached.idempotency_key is not null and (cached.operation <> 'guest_order' or not exists (
      select 1 from public.order_submission_batches b join public.orders o on o.id=b.order_id
      where b.idempotency_key=p_idempotency_key and b.guest_token=tablet_row.id and o.session_id=session_row.id
    )) then raise exception 'Idempotency key conflict'; end if;
    order_row := public.place_guest_qr_order(table_row.qr_token,tablet_row.id,p_items,p_idempotency_key,session_row.id,session_row.session_nonce);
    return jsonb_build_object('order_id',order_row.id);
  elsif p_action = 'service' then
    return public.request_guest_service(table_row.qr_token,session_row.id,session_row.session_nonce,p_message);
  elsif p_action = 'payment' then
    return public.request_guest_session_payment(table_row.qr_token,tablet_row.id,session_row.id,session_row.session_nonce);
  end if;
  raise exception 'Invalid tablet action';
end;
$$;
revoke execute on function public.tablet_operation(text,text,uuid,uuid,jsonb,uuid,text) from public;
grant execute on function public.tablet_operation(text,text,uuid,uuid,jsonb,uuid,text) to anon,authenticated;

-- Retire every legacy guest entry point, including overloads used by old clients.
do $$
declare fn record;
begin
  for fn in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('get_guest_qr_state','place_guest_qr_order','bind_guest_qr_session',
      'get_guest_order_status','request_guest_session_payment','request_guest_service') loop
    execute format('revoke execute on function %s from public,anon,authenticated',fn.signature);
  end loop;
end;
$$;
-- Obsolete code entry is removed. Keep the old POS columns until the new web
-- deployment is ready; the next migration drops them without a rolling outage.
drop function public.bind_guest_qr_session(uuid,uuid,text);
commit;
notify pgrst, 'reload schema';
