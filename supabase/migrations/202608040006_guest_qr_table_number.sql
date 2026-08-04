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
    return jsonb_build_object(
      'state', 'stale_session',
      'table_status', table_row.status::text,
      'table_number', table_row.number
    );
  end if;
  if session_row.id is null and p_expected_session_id is not null then
    return jsonb_build_object(
      'state', 'stale_session',
      'table_status', table_row.status::text,
      'table_number', table_row.number
    );
  end if;

  base_state := public.get_guest_qr_state(p_table_token, p_guest_token)
    || jsonb_build_object('table_number', table_row.number);
  if session_row.id is not null and base_state->>'state' in ('open', 'ordering_locked') then
    base_state := base_state || jsonb_build_object(
      'session_id', session_row.id,
      'session_nonce', session_row.session_nonce
    );
  end if;
  return base_state;
end;
$$;

revoke execute on function public.get_guest_qr_state(uuid, uuid, uuid, uuid) from public;
grant execute on function public.get_guest_qr_state(uuid, uuid, uuid, uuid) to anon, authenticated;
