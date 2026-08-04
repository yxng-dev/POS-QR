do $$
declare
  function_definition text;
  updated_definition text;
begin
  select pg_get_functiondef('public.place_guest_qr_order(uuid,uuid,jsonb,uuid)'::regprocedure)
  into function_definition;
  updated_definition := replace(function_definition, 'x.quantity > 20', 'x.quantity > 99');
  if updated_definition = function_definition then
    raise exception 'Guest order quantity guard was not found';
  end if;
  execute updated_definition;
end;
$$;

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

revoke execute on function public.place_guest_qr_order(uuid, uuid, jsonb, uuid, uuid, uuid) from public;
grant execute on function public.place_guest_qr_order(uuid, uuid, jsonb, uuid, uuid, uuid) to anon, authenticated;
