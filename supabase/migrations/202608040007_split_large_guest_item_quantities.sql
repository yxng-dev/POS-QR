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
  normalized_items jsonb;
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

  -- The core RPC validates at most 20 portions per physical row. A valid round may
  -- contain more (for example 5 guests x 5 portions), so split only the transport
  -- rows while preserving the requested total and the shared round limit.
  if exists (
    select 1 from jsonb_to_recordset(p_items) as x(menu_item_id uuid, quantity integer, note text)
    where x.quantity is null or x.quantity < 1 or x.quantity > 99
  ) then
    normalized_items := p_items;
  else
    select jsonb_agg(jsonb_build_object(
      'menu_item_id', x.menu_item_id,
      'quantity', least(20, x.quantity - (chunk.chunk_no * 20)),
      'note', x.note
    ) order by x.ordinality, chunk.chunk_no)
    into normalized_items
    from jsonb_to_recordset(p_items) with ordinality
      as x(menu_item_id uuid, quantity integer, note text, ordinality bigint)
    cross join lateral generate_series(0, (x.quantity - 1) / 20) as chunk(chunk_no);
  end if;

  return public.place_guest_qr_order(
    p_table_token,
    p_guest_token,
    coalesce(normalized_items, p_items),
    p_idempotency_key
  );
end;
$$;

revoke execute on function public.place_guest_qr_order(uuid, uuid, jsonb, uuid, uuid, uuid) from public;
grant execute on function public.place_guest_qr_order(uuid, uuid, jsonb, uuid, uuid, uuid) to anon, authenticated;
