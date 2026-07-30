drop policy if exists "staff manages tables" on public.restaurant_tables;
drop policy if exists "staff manages sessions" on public.dining_sessions;
drop policy if exists "staff manages categories" on public.categories;
drop policy if exists "staff manages menu" on public.menu_items;
drop policy if exists "staff manages orders" on public.orders;
drop policy if exists "staff manages order items" on public.order_items;
drop policy if exists "staff manages payments" on public.payments;
drop policy if exists "staff reads invoices" on public.invoices;
drop policy if exists "staff reads invoice items" on public.invoice_items;

create function public.has_staff_role(allowed public.staff_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff
    where id = auth.uid() and role = any(allowed)
  );
$$;

create policy "staff reads tables" on public.restaurant_tables for select to authenticated
using (public.is_staff());
create policy "admins manage tables" on public.restaurant_tables for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "staff reads sessions" on public.dining_sessions for select to authenticated
using (public.is_staff());
create policy "admins manage sessions" on public.dining_sessions for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "admins manage categories" on public.categories for all to authenticated
using (public.is_admin()) with check (public.is_admin());
create policy "admins manage menu" on public.menu_items for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "staff reads orders" on public.orders for select to authenticated
using (public.is_staff());
create policy "admins manage orders" on public.orders for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "staff reads order items" on public.order_items for select to authenticated
using (public.is_staff());
create policy "admins manage order items" on public.order_items for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "cashiers read payments" on public.payments for select to authenticated
using (public.has_staff_role(array['admin', 'cashier']::public.staff_role[]));
create policy "admins manage payments" on public.payments for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "cashiers read invoices" on public.invoices for select to authenticated
using (public.has_staff_role(array['admin', 'cashier']::public.staff_role[]));
create policy "cashiers read invoice items" on public.invoice_items for select to authenticated
using (public.has_staff_role(array['admin', 'cashier']::public.staff_role[]));
