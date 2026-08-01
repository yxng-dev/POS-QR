alter table public.invoices
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references public.staff(id),
  add column if not exists void_reason text;

create index if not exists invoices_voided_at_idx on public.invoices(voided_at);

create or replace function public.void_invoice(p_invoice_id uuid, p_reason text)
returns public.invoices
language plpgsql security definer set search_path = ''
as $$
declare result public.invoices;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Void reason is required'; end if;

  update public.invoices
  set voided_at = now(), voided_by = auth.uid(), void_reason = btrim(p_reason)
  where id = p_invoice_id and voided_at is null
  returning * into result;

  if result.id is null then raise exception 'Invoice not found or already voided'; end if;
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
  if not public.has_role(array['admin', 'kitchen']::public.staff_role[]) then
    raise exception 'Kitchen access required';
  end if;
  if p_next_status not in ('cooking', 'ready', 'served', 'cancelled') then
    raise exception 'Invalid kitchen status';
  end if;

  select * into current_item from public.order_items where id = p_order_item_id for update;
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
      updated_at = now(), updated_by = auth.uid()
  where id = p_order_item_id returning * into result;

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
  if not public.has_role(array['admin', 'kitchen']::public.staff_role[]) then
    raise exception 'Kitchen access required';
  end if;
  update public.orders
  set priority = greatest(0, least(coalesce(p_priority, 0), 9)), updated_at = now()
  where id = p_order_id and status not in ('paid', 'cancelled', 'served');
end;
$$;

revoke execute on function public.void_invoice(uuid, text) from public;
grant execute on function public.void_invoice(uuid, text) to authenticated;
