-- Expose the active table's ordered items to the QR guest only after the
-- browser proves it is bound to the current dining session.
create or replace function public.get_guest_order_status(
  p_table_token uuid,
  p_guest_token uuid,
  p_expected_session_id uuid,
  p_expected_session_nonce uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  table_row public.restaurant_tables;
  session_row public.dining_sessions;
  item_rows jsonb;
begin
  select * into table_row
  from public.restaurant_tables
  where qr_token = p_table_token;

  if table_row.id is null then
    return jsonb_build_object('state', 'invalid', 'items', '[]'::jsonb);
  end if;

  select * into session_row
  from public.dining_sessions
  where table_id = table_row.id and closed_at is null
  order by opened_at desc
  limit 1;

  if session_row.id is null
    or p_expected_session_id is null
    or p_expected_session_nonce is null
    or session_row.id <> p_expected_session_id
    or session_row.session_nonce <> p_expected_session_nonce then
    return jsonb_build_object('state', 'stale_session', 'items', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', item.id,
    'name_vi', coalesce(nullif(btrim(item.custom_name), ''), menu.name),
    'name_de', coalesce(nullif(btrim(item.custom_name_de), ''), nullif(btrim(menu.name_de), ''), nullif(btrim(item.custom_name), ''), menu.name),
    'quantity', item.quantity,
    'note', item.note,
    'unit_price', item.unit_price,
    'status', item.status::text,
    'submitted_at', coalesce(item.submitted_at, batch.submitted_at, item.updated_at)
  ) order by coalesce(item.submitted_at, batch.submitted_at, item.updated_at) desc, item.id), '[]'::jsonb)
  into item_rows
  from public.orders order_row
  join public.order_items item on item.order_id = order_row.id
  left join public.menu_items menu on menu.id = item.menu_item_id
  left join public.order_submission_batches batch on batch.id = item.submission_batch_id
  where order_row.session_id = session_row.id
    and coalesce(item.custom_item_type, '') <> 'BUFFET';

  return jsonb_build_object(
    'state', 'open',
    'session_id', session_row.id,
    'server_time', now(),
    'items', item_rows
  );
end;
$$;

revoke execute on function public.get_guest_order_status(uuid, uuid, uuid, uuid) from public;
grant execute on function public.get_guest_order_status(uuid, uuid, uuid, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
