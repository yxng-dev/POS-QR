-- Printed QR codes identify a table, not permission to join its next visit.
begin;

alter table public.dining_sessions
  add column guest_access_code text not null default
    lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % 1000000)::text, 6, '0')
    check (guest_access_code ~ '^[0-9]{6}$'),
  add column guest_access_failures integer not null default 0,
  add column guest_access_retry_at timestamptz;

-- Previously issued nonces were publicly discoverable. Active guests must
-- enter the new visit code once after this migration is deployed.
update public.dining_sessions set session_nonce = gen_random_uuid() where closed_at is null;

drop policy if exists "public finds table by token" on public.restaurant_tables;
revoke execute on function public.get_guest_qr_state(uuid,uuid) from public, anon, authenticated;

create or replace function public.get_guest_qr_state(
  p_table_token uuid, p_guest_token uuid, p_expected_session_id uuid, p_expected_session_nonce uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare table_row public.restaurant_tables; session_row public.dining_sessions;
  base_state jsonb; guest_breakdown jsonb;
begin
  select * into table_row from public.restaurant_tables where qr_token = p_table_token;
  if table_row.id is null then return jsonb_build_object('state', 'invalid'); end if;
  base_state := jsonb_build_object('table_status', table_row.status::text, 'table_number', table_row.number);
  select * into session_row from public.dining_sessions where table_id = table_row.id and closed_at is null
    order by opened_at desc limit 1;
  if table_row.status = 'available' or session_row.id is null then
    return base_state || jsonb_build_object('state', case
      when table_row.status = 'cleaning' then 'cleaning'
      when p_expected_session_id is not null then 'stale_session' else 'not_open' end);
  end if;
  -- IS DISTINCT FROM also rejects a missing nonce; <> allowed NULL to bypass
  -- the old mismatch check and disclose the current session's credentials.
  if session_row.id is distinct from p_expected_session_id
    or session_row.session_nonce is distinct from p_expected_session_nonce then
    return base_state || jsonb_build_object('state', case
      when p_expected_session_id is null then 'code_required' else 'stale_session' end);
  end if;
  base_state := base_state || public.get_guest_qr_state(p_table_token, p_guest_token);
  select coalesce(jsonb_agg(jsonb_build_object(
    'name_vi', replace(item.custom_name, 'Buffet · ', ''),
    'name_de', replace(coalesce(item.custom_name_de, item.custom_name), 'Buffet · ', ''),
    'quantity', item.quantity, 'unit_price', item.unit_price
  ) order by item.id), '[]'::jsonb) into guest_breakdown
  from public.orders order_row join public.order_items item on item.order_id = order_row.id
  where order_row.session_id = session_row.id and item.custom_item_type = 'BUFFET' and item.status <> 'cancelled';
  return base_state || jsonb_build_object(
    'session_id', session_row.id, 'session_nonce', session_row.session_nonce,
    'is_buffet', session_row.is_buffet, 'buffet_time_slot_name', session_row.buffet_time_slot_name,
    'buffet_time_slot_name_de', session_row.buffet_time_slot_name_de, 'buffet_guests', guest_breakdown
  );
end;
$$;
revoke execute on function public.get_guest_qr_state(uuid,uuid,uuid,uuid) from public;
grant execute on function public.get_guest_qr_state(uuid,uuid,uuid,uuid) to anon, authenticated;

create function public.bind_guest_qr_session(p_table_token uuid, p_guest_token uuid, p_access_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare session_row public.dining_sessions; failures integer;
begin
  if p_guest_token is null then return jsonb_build_object('state', 'invalid'); end if;
  select s.* into session_row from public.dining_sessions s
    join public.restaurant_tables t on t.id = s.table_id
    where t.qr_token = p_table_token and t.status in ('occupied','paying') and s.closed_at is null
    order by s.opened_at desc limit 1 for update of s;
  if session_row.id is null then return jsonb_build_object('state', 'not_open'); end if;
  if session_row.guest_access_retry_at > now() then
    return jsonb_build_object('state', 'code_required', 'error', 'TOO_MANY_ATTEMPTS',
      'retry_after_seconds', ceil(extract(epoch from session_row.guest_access_retry_at - now())));
  end if;
  if session_row.guest_access_code is distinct from btrim(p_access_code) then
    failures := case when session_row.guest_access_retry_at is not null then 1
      else session_row.guest_access_failures + 1 end;
    update public.dining_sessions set guest_access_failures = failures,
      guest_access_retry_at = case when failures >= 5 then now() + interval '60 seconds' else null end
    where id = session_row.id;
    -- Return instead of raising so the failed-attempt counter is committed.
    return jsonb_build_object('state', 'code_required', 'error', 'INVALID_ACCESS_CODE',
      'retry_after_seconds', case when failures >= 5 then 60 else 0 end);
  end if;
  update public.dining_sessions set guest_access_failures = 0, guest_access_retry_at = null where id = session_row.id;
  return public.get_guest_qr_state(p_table_token, p_guest_token, session_row.id, session_row.session_nonce);
end;
$$;
revoke execute on function public.bind_guest_qr_session(uuid,uuid,text) from public;
grant execute on function public.bind_guest_qr_session(uuid,uuid,text) to anon, authenticated;

commit;
notify pgrst, 'reload schema';
