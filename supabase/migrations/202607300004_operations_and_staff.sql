create function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff
    where id = auth.uid() and role = 'admin'
  );
$$;

create policy "admins insert staff" on public.staff for insert to authenticated
with check (public.is_admin());
create policy "admins update staff" on public.staff for update to authenticated
using (public.is_admin()) with check (public.is_admin());
create policy "admins delete staff" on public.staff for delete to authenticated
using (public.is_admin());

create table public.staff_invites (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  name text not null,
  role public.staff_role not null,
  token uuid not null unique default gen_random_uuid(),
  created_by uuid not null references public.staff(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  claimed_at timestamptz
);

alter table public.staff_invites enable row level security;
create policy "admins manage invites" on public.staff_invites for all to authenticated
using (public.is_admin()) with check (public.is_admin());
create policy "users read matching invite" on public.staff_invites for select to authenticated
using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

create function public.claim_staff_invite(p_token uuid)
returns public.staff
language plpgsql security definer set search_path = ''
as $$
declare
  invite public.staff_invites;
  profile public.staff;
begin
  select * into invite from public.staff_invites
  where token = p_token
    and claimed_at is null
    and expires_at > now()
    and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  for update;

  if invite.id is null then raise exception 'Invite is invalid or expired'; end if;

  insert into public.staff (id, name, role)
  values (auth.uid(), invite.name, invite.role)
  on conflict (id) do update set name = excluded.name, role = excluded.role
  returning * into profile;

  update public.staff_invites set claimed_at = now() where id = invite.id;
  return profile;
end;
$$;

create function public.transfer_order_to_table(p_order_id uuid, p_target_table_id uuid)
returns public.orders
language plpgsql security definer set search_path = ''
as $$
declare
  source_order public.orders;
  target_session public.dining_sessions;
  result public.orders;
begin
  if not public.is_staff() then raise exception 'Staff access required'; end if;

  select * into source_order from public.orders where id = p_order_id for update;
  if source_order.id is null then raise exception 'Order not found'; end if;
  if source_order.table_id = p_target_table_id then return source_order; end if;

  select * into target_session from public.dining_sessions
  where table_id = p_target_table_id and closed_at is null
  order by opened_at desc limit 1 for update;

  if target_session.id is null then
    insert into public.dining_sessions (table_id, customer_token)
    values (p_target_table_id, source_order.customer_token)
    returning * into target_session;
  end if;

  update public.orders
  set table_id = p_target_table_id, session_id = target_session.id
  where id = p_order_id returning * into result;

  update public.restaurant_tables set status = 'occupied' where id = p_target_table_id;
  update public.restaurant_tables t set status = 'available'
  where t.id = source_order.table_id
    and not exists (
      select 1 from public.orders o
      where o.table_id = t.id and o.status not in ('paid', 'cancelled', 'served')
    );
  return result;
end;
$$;

create function public.split_order_item_to_table(
  p_order_item_id uuid,
  p_quantity integer,
  p_target_table_id uuid
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  source_item public.order_items;
  source_order public.orders;
  target_session public.dining_sessions;
  target_order public.orders;
begin
  if not public.is_staff() then raise exception 'Staff access required'; end if;
  if p_quantity < 1 then raise exception 'Quantity must be positive'; end if;

  select * into source_item from public.order_items where id = p_order_item_id for update;
  if source_item.id is null or p_quantity > source_item.quantity then raise exception 'Invalid quantity'; end if;
  select * into source_order from public.orders where id = source_item.order_id for update;
  if source_order.table_id = p_target_table_id then raise exception 'Choose another table'; end if;

  select * into target_session from public.dining_sessions
  where table_id = p_target_table_id and closed_at is null
  order by opened_at desc limit 1 for update;

  if target_session.id is null then
    insert into public.dining_sessions (table_id, customer_token)
    values (p_target_table_id, source_order.customer_token)
    returning * into target_session;
  end if;

  select * into target_order from public.orders
  where table_id = p_target_table_id and status in ('pending', 'confirmed', 'cooking')
  order by created_at desc limit 1 for update;

  if target_order.id is null then
    insert into public.orders (session_id, table_id, customer_token, status)
    values (target_session.id, p_target_table_id, source_order.customer_token, source_order.status)
    returning * into target_order;
  end if;

  if p_quantity = source_item.quantity then
    update public.order_items set order_id = target_order.id where id = source_item.id;
  else
    update public.order_items set quantity = quantity - p_quantity where id = source_item.id;
    insert into public.order_items (order_id, menu_item_id, quantity, note, unit_price, status)
    values (target_order.id, source_item.menu_item_id, p_quantity, source_item.note, source_item.unit_price, source_item.status);
  end if;

  update public.restaurant_tables set status = 'occupied' where id = p_target_table_id;
  return target_order.id;
end;
$$;
