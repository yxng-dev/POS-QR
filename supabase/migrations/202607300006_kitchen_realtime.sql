alter table public.orders
  add column if not exists submitted_at timestamptz,
  add column if not exists priority integer not null default 0,
  add column if not exists fired_at timestamptz,
  add column if not exists ready_at timestamptz,
  add column if not exists served_at timestamptz;

alter table public.order_items
  add column if not exists submitted_at timestamptz,
  add column if not exists started_at timestamptz,
  add column if not exists ready_at timestamptz,
  add column if not exists served_at timestamptz,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists updated_by uuid references public.staff(id);

create or replace function public.submit_pos_order(p_order_id uuid)
returns public.orders
language plpgsql security definer set search_path = ''
as $$
declare
  result public.orders;
begin
  if not public.is_staff() then raise exception 'Staff access required'; end if;
  if not exists (
    select 1 from public.order_items
    where order_id = p_order_id and status = 'confirmed'
  ) then raise exception 'No new items to submit'; end if;

  update public.order_items
  set status = 'pending',
      submitted_at = coalesce(submitted_at, now()),
      updated_at = now(),
      updated_by = auth.uid()
  where order_id = p_order_id and status = 'confirmed';

  update public.orders
  set status = 'pending',
      submitted_at = coalesce(submitted_at, now()),
      updated_at = now()
  where id = p_order_id and status not in ('paid', 'cancelled')
  returning * into result;

  if result.id is null then raise exception 'Active order not found'; end if;
  return result;
end;
$$;

create or replace function public.advance_kitchen_item(
  p_order_item_id uuid,
  p_next_status public.order_status
)
returns public.order_items
language plpgsql security definer set search_path = ''
as $$
declare
  current_item public.order_items;
  result public.order_items;
  parent_status public.order_status;
begin
  if not public.is_staff() then raise exception 'Staff access required'; end if;
  if p_next_status not in ('cooking', 'ready', 'served', 'cancelled') then
    raise exception 'Invalid kitchen status';
  end if;

  select * into current_item from public.order_items
  where id = p_order_item_id for update;
  if current_item.id is null then raise exception 'Order item not found'; end if;

  if not (
    (current_item.status = 'pending' and p_next_status in ('cooking', 'cancelled')) or
    (current_item.status = 'cooking' and p_next_status in ('ready', 'cancelled')) or
    (current_item.status = 'ready' and p_next_status in ('served', 'cancelled'))
  ) then raise exception 'Invalid status transition';
  end if;

  update public.order_items
  set status = p_next_status,
      started_at = case when p_next_status = 'cooking' then coalesce(started_at, now()) else started_at end,
      ready_at = case when p_next_status = 'ready' then coalesce(ready_at, now()) else ready_at end,
      served_at = case when p_next_status = 'served' then coalesce(served_at, now()) else served_at end,
      updated_at = now(),
      updated_by = auth.uid()
  where id = p_order_item_id
  returning * into result;

  select case
    when count(*) filter (where status not in ('served', 'cancelled')) = 0 then 'served'::public.order_status
    when count(*) filter (where status = 'ready') > 0
      and count(*) filter (where status in ('pending', 'cooking', 'confirmed')) = 0 then 'ready'::public.order_status
    when count(*) filter (where status = 'cooking') > 0 then 'cooking'::public.order_status
    else 'pending'::public.order_status
  end into parent_status
  from public.order_items where order_id = current_item.order_id;

  update public.orders
  set status = parent_status,
      fired_at = case when parent_status = 'cooking' then coalesce(fired_at, now()) else fired_at end,
      ready_at = case when parent_status = 'ready' then coalesce(ready_at, now()) else ready_at end,
      served_at = case when parent_status = 'served' then coalesce(served_at, now()) else served_at end,
      updated_at = now()
  where id = current_item.order_id;

  return result;
end;
$$;

create or replace function public.set_order_priority(p_order_id uuid, p_priority integer)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_staff() then raise exception 'Staff access required'; end if;
  update public.orders
  set priority = greatest(0, least(coalesce(p_priority, 0), 9)), updated_at = now()
  where id = p_order_id and status not in ('paid', 'cancelled', 'served');
end;
$$;
