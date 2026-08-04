create or replace function public.guard_available_table_session()
returns trigger language plpgsql security definer set search_path = '' as $$
declare active_session_id uuid;
begin
  if new.status <> 'available' or old.status = 'available' then return new; end if;
  select id into active_session_id from public.dining_sessions where table_id = new.id and closed_at is null
    order by opened_at desc limit 1 for update;
  if active_session_id is null then return new; end if;
  if exists (
    select 1 from public.orders o join public.order_items oi on oi.order_id = o.id
    where o.session_id = active_session_id and o.status not in ('paid','cancelled')
      and oi.status <> 'cancelled' and oi.quantity > 0
  ) then raise exception 'TABLE_HAS_ACTIVE_ITEMS'; end if;
  update public.orders set status = 'cancelled', updated_at = now()
    where session_id = active_session_id and status not in ('paid','cancelled');
  update public.dining_sessions set status = 'cancelled', closed_at = now(), closed_by = auth.uid(),
    close_reason = 'empty_table_released', updated_at = now() where id = active_session_id;
  return new;
end;
$$;

drop trigger if exists guard_available_table_session on public.restaurant_tables;
create trigger guard_available_table_session before update of status on public.restaurant_tables
for each row execute function public.guard_available_table_session();

-- Repair pre-existing empty sessions whose table was manually marked free.
update public.orders o set status = 'cancelled', updated_at = now()
where o.status not in ('paid','cancelled')
  and exists (select 1 from public.dining_sessions s join public.restaurant_tables t on t.id=s.table_id
    where s.id=o.session_id and s.closed_at is null and t.status='available')
  and not exists (select 1 from public.order_items oi where oi.order_id=o.id and oi.status<>'cancelled' and oi.quantity>0);

update public.dining_sessions s set status='cancelled', closed_at=now(), close_reason='repaired_available_table', updated_at=now()
from public.restaurant_tables t where t.id=s.table_id and t.status='available' and s.closed_at is null
  and not exists (select 1 from public.orders o join public.order_items oi on oi.order_id=o.id
    where o.session_id=s.id and o.status not in ('paid','cancelled') and oi.status<>'cancelled' and oi.quantity>0);

create or replace function public.place_guest_qr_order(
  p_table_token uuid, p_guest_token uuid, p_items jsonb, p_idempotency_key uuid,
  p_expected_session_id uuid, p_expected_session_nonce uuid
)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare table_row public.restaurant_tables; session_row public.dining_sessions;
begin
  if p_expected_session_id is null or p_expected_session_nonce is null then raise exception 'A bound table session is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_table_token::text,0));
  select * into table_row from public.restaurant_tables where qr_token=p_table_token;
  if table_row.id is null then raise exception 'Table QR code is invalid'; end if;
  if table_row.status <> 'occupied' then raise exception 'TABLE_NOT_OPEN'; end if;
  select * into session_row from public.dining_sessions where table_id=table_row.id and closed_at is null
    order by opened_at desc limit 1 for update;
  if session_row.id is null then raise exception 'Table has not been opened by staff'; end if;
  if session_row.id<>p_expected_session_id or session_row.session_nonce<>p_expected_session_nonce then raise exception 'STALE_TABLE_SESSION'; end if;
  return public.place_guest_qr_order(p_table_token,p_guest_token,p_items,p_idempotency_key);
end;
$$;

create or replace function public.get_guest_qr_state(
  p_table_token uuid, p_guest_token uuid, p_expected_session_id uuid, p_expected_session_nonce uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare table_row public.restaurant_tables; session_row public.dining_sessions; base_state jsonb;
begin
  select * into table_row from public.restaurant_tables where qr_token=p_table_token;
  if table_row.id is null then return jsonb_build_object('state','invalid'); end if;
  if table_row.status='available' then return jsonb_build_object(
    'state',case when p_expected_session_id is null then 'not_open' else 'stale_session' end,
    'table_status',table_row.status::text,'table_number',table_row.number); end if;
  select * into session_row from public.dining_sessions where table_id=table_row.id and closed_at is null
    order by opened_at desc limit 1;
  if session_row.id is not null and p_expected_session_id is not null
    and (session_row.id<>p_expected_session_id or session_row.session_nonce<>p_expected_session_nonce) then
    return jsonb_build_object('state','stale_session','table_status',table_row.status::text,'table_number',table_row.number); end if;
  if session_row.id is null and p_expected_session_id is not null then
    return jsonb_build_object('state','stale_session','table_status',table_row.status::text,'table_number',table_row.number); end if;
  base_state:=public.get_guest_qr_state(p_table_token,p_guest_token)||jsonb_build_object('table_number',table_row.number);
  if session_row.id is not null and base_state->>'state' in ('open','ordering_locked') then
    base_state:=base_state||jsonb_build_object('session_id',session_row.id,'session_nonce',session_row.session_nonce); end if;
  return base_state;
end;
$$;

revoke execute on function public.place_guest_qr_order(uuid,uuid,jsonb,uuid,uuid,uuid) from public;
grant execute on function public.place_guest_qr_order(uuid,uuid,jsonb,uuid,uuid,uuid) to anon,authenticated;
revoke execute on function public.get_guest_qr_state(uuid,uuid,uuid,uuid) from public;
grant execute on function public.get_guest_qr_state(uuid,uuid,uuid,uuid) to anon,authenticated;
