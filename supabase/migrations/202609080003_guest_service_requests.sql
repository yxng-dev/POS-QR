-- Service calls never lock ordering or change payment state.
begin;
create table public.guest_service_requests (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.dining_sessions(id) on delete cascade,
  table_id uuid not null references public.restaurant_tables(id) on delete cascade,
  table_number text not null,
  message text not null default '' check (char_length(message) <= 300),
  requested_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.staff(id) on delete set null
);
create index guest_service_requests_pending_idx on public.guest_service_requests(requested_at) where resolved_at is null;
alter table public.guest_service_requests enable row level security;
revoke all on public.guest_service_requests from anon, authenticated;
grant select on public.guest_service_requests to authenticated;
create policy "active floor staff read service requests" on public.guest_service_requests
  for select to authenticated using (public.has_staff_role(array['admin','waiter','cashier']::public.staff_role[]));
alter publication supabase_realtime add table public.guest_service_requests;

create function public.request_guest_service(
  p_table_token uuid, p_expected_session_id uuid, p_expected_session_nonce uuid, p_message text default ''
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare session_row public.dining_sessions; table_row public.restaurant_tables;
  request_row public.guest_service_requests;
begin
  if p_expected_session_id is null or p_expected_session_nonce is null then raise exception 'STALE_TABLE_SESSION'; end if;
  if char_length(coalesce(p_message, '')) > 300 then raise exception 'Message is too long'; end if;
  select * into table_row from public.restaurant_tables where qr_token = p_table_token;
  if table_row.id is null or table_row.status not in ('occupied','paying') then raise exception 'TABLE_NOT_OPEN'; end if;
  select * into session_row from public.dining_sessions
    where table_id = table_row.id and closed_at is null order by opened_at desc limit 1 for update;
  if session_row.id is null or session_row.id is distinct from p_expected_session_id
    or session_row.session_nonce is distinct from p_expected_session_nonce then raise exception 'STALE_TABLE_SESSION'; end if;
  if session_row.status not in ('open','payment_pending') then raise exception 'TABLE_NOT_OPEN'; end if;
  select * into request_row from public.guest_service_requests where session_id = session_row.id for update;
  if request_row.requested_at > now() - interval '60 seconds' then raise exception 'RATE_LIMITED'; end if;
  insert into public.guest_service_requests(session_id,table_id,table_number,message)
  values (session_row.id,table_row.id,coalesce(nullif(table_row.label,''),table_row.number),btrim(coalesce(p_message,'')))
  on conflict (session_id) do update set message=excluded.message, requested_at=now(), resolved_at=null, resolved_by=null,
    table_id=excluded.table_id, table_number=excluded.table_number
  returning * into request_row;
  return jsonb_build_object('request_id',request_row.id,'requested_at',request_row.requested_at);
end;
$$;
-- Internal implementation; only the registered-tablet wrapper may invoke it.
revoke execute on function public.request_guest_service(uuid,uuid,uuid,text) from public, anon, authenticated;

create function public.resolve_guest_service_request(p_request_id uuid, p_requested_at timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_staff_role(array['admin','waiter','cashier']::public.staff_role[]) then raise exception 'Staff access required'; end if;
  -- An old notification must not dismiss a newer request.
  update public.guest_service_requests set resolved_at=now(), resolved_by=auth.uid()
    where id=p_request_id and requested_at=p_requested_at and resolved_at is null;
  return found;
end;
$$;
revoke execute on function public.resolve_guest_service_request(uuid,timestamptz) from public, anon;
grant execute on function public.resolve_guest_service_request(uuid,timestamptz) to authenticated;

create function public.close_guest_service_requests()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.closed_at is not null then
    update public.guest_service_requests set resolved_at=coalesce(resolved_at,now()) where session_id=new.id and resolved_at is null;
  end if;
  return new;
end;
$$;
create trigger close_guest_service_requests after update of closed_at on public.dining_sessions
  for each row execute function public.close_guest_service_requests();
commit;
notify pgrst, 'reload schema';
