create or replace function public.guard_guest_session_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare current_status public.table_status;
begin
  if not public.is_staff() then
    select status into current_status from public.restaurant_tables where id = new.table_id for update;
    if current_status in ('paying', 'cleaning') then
      raise exception 'This table is no longer accepting orders';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_guest_session_insert on public.dining_sessions;
create trigger guard_guest_session_insert before insert on public.dining_sessions
for each row execute function public.guard_guest_session_insert();

create or replace function public.get_guest_qr_state(p_table_token uuid, p_guest_token uuid)
returns jsonb language plpgsql security definer stable set search_path = '' as $$
declare
  table_row public.restaurant_tables;
  session_row public.dining_sessions;
  order_row public.orders;
begin
  select * into table_row from public.restaurant_tables where qr_token = p_table_token;
  if table_row.id is null then return jsonb_build_object('state', 'invalid'); end if;
  if p_guest_token is not null then
    select * into order_row from public.orders
    where table_id = table_row.id and customer_token = p_guest_token
    order by created_at desc limit 1;
    if order_row.id is not null then
      select * into session_row from public.dining_sessions where id = order_row.session_id;
      if order_row.status = 'paid' or session_row.closed_at is not null then
        return jsonb_build_object('state', 'paid', 'table_status', table_row.status);
      end if;
      if session_row.status = 'payment_pending' or table_row.status = 'paying' then
        return jsonb_build_object('state', 'payment_pending', 'table_status', table_row.status);
      end if;
      return jsonb_build_object('state', 'open', 'table_status', table_row.status);
    end if;
  end if;
  if table_row.status in ('paying', 'cleaning') then
    return jsonb_build_object('state', table_row.status, 'table_status', table_row.status);
  end if;
  return jsonb_build_object('state', 'available', 'table_status', table_row.status);
end;
$$;

revoke execute on function public.get_guest_qr_state(uuid, uuid) from public;
grant execute on function public.get_guest_qr_state(uuid, uuid) to anon, authenticated;
