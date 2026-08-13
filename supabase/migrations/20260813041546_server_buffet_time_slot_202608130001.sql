-- Keep the POS buffet preview on the same clock and timezone as the
-- authoritative open_buffet_table_order RPC.
create or replace function public.get_current_buffet_time_slot()
returns table (
  id uuid,
  name_vi text,
  name_de text,
  start_time time,
  end_time time,
  sort_order integer,
  is_active boolean,
  restaurant_timezone text,
  restaurant_time time
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  timezone_name text := 'Europe/Berlin';
  current_restaurant_time time;
begin
  if not public.has_staff_role(array['admin', 'waiter', 'cashier']::public.staff_role[]) then
    raise exception 'POS access required';
  end if;

  select nullif(btrim(setting.value->>'timezone'), '')
  into timezone_name
  from public.app_settings setting
  where setting.key = 'store_profile';
  timezone_name := coalesce(timezone_name, 'Europe/Berlin');

  begin
    current_restaurant_time := (now() at time zone timezone_name)::time;
  exception when others then
    timezone_name := 'Europe/Berlin';
    current_restaurant_time := (now() at time zone timezone_name)::time;
  end;

  return query
  select
    slot.id,
    slot.name_vi,
    slot.name_de,
    slot.start_time,
    slot.end_time,
    slot.sort_order,
    slot.is_active,
    timezone_name,
    current_restaurant_time
  from public.buffet_time_slots slot
  where slot.is_active and (
    (slot.start_time < slot.end_time
      and current_restaurant_time >= slot.start_time
      and current_restaurant_time < slot.end_time)
    or
    (slot.start_time > slot.end_time
      and (current_restaurant_time >= slot.start_time
        or current_restaurant_time < slot.end_time))
  )
  order by slot.sort_order, slot.start_time
  limit 1;
end;
$$;

revoke execute on function public.get_current_buffet_time_slot() from public;
grant execute on function public.get_current_buffet_time_slot() to authenticated;
