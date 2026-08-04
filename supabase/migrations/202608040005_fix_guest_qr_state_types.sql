create or replace function public.get_guest_qr_state(p_table_token uuid, p_guest_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  table_row public.restaurant_tables;
  session_row public.dining_sessions;
  v_now timestamptz := now();
  v_next_round timestamptz;
begin
  select * into table_row from public.restaurant_tables where qr_token = p_table_token;
  if table_row.id is null then return jsonb_build_object('state', 'invalid'); end if;

  select * into session_row from public.dining_sessions
  where table_id = table_row.id and closed_at is null order by opened_at desc limit 1;

  if session_row.id is null and p_guest_token is not null and exists (
    select 1 from public.order_items oi join public.orders o on o.id = oi.order_id
    where oi.guest_token = p_guest_token and o.table_id = table_row.id
  ) then
    return jsonb_build_object('state', 'paid', 'table_status', table_row.status::text);
  end if;

  if session_row.id is null then
    return jsonb_build_object(
      'state', case when table_row.status in ('paying','cleaning') then table_row.status::text else 'not_open'::text end,
      'table_status', table_row.status::text
    );
  end if;
  if session_row.status = 'payment_pending' or table_row.status = 'paying' then
    return jsonb_build_object('state', 'payment_pending', 'table_status', table_row.status::text);
  end if;
  if table_row.status = 'cleaning' then
    return jsonb_build_object('state', 'cleaning', 'table_status', table_row.status::text);
  end if;

  if session_row.ordering_locked_at is null and v_now >= session_row.expires_at then
    update public.dining_sessions
    set ordering_locked_at = v_now, ordering_locked_reason = 'session_expired', updated_at = v_now
    where id = session_row.id;
    session_row.ordering_locked_at := v_now;
  end if;
  v_next_round := case when session_row.last_round_submitted_at is null then v_now
    else session_row.last_round_submitted_at + make_interval(mins => session_row.round_cooldown_minutes) end;

  return jsonb_build_object(
    'state', case when session_row.ordering_locked_at is not null then 'ordering_locked' else 'open' end,
    'table_status', table_row.status::text,
    'guest_count', session_row.guest_count,
    'items_per_guest', session_row.round_items_per_guest,
    'round_item_limit', session_row.guest_count * session_row.round_items_per_guest,
    'expires_at', session_row.expires_at,
    'next_round_at', v_next_round,
    'server_time', v_now,
    'ordering_locked_reason', session_row.ordering_locked_reason
  );
end;
$$;

revoke execute on function public.get_guest_qr_state(uuid, uuid) from public;
grant execute on function public.get_guest_qr_state(uuid, uuid) to anon, authenticated;
