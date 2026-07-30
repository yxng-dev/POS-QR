create extension if not exists "pgcrypto";
create extension if not exists "btree_gist";

create type public.table_status as enum ('available', 'occupied');
create type public.order_status as enum ('pending', 'confirmed', 'cooking', 'ready', 'served', 'paid', 'cancelled');
create type public.staff_role as enum ('admin', 'kitchen', 'waiter', 'cashier');
create type public.payment_method as enum ('cash', 'card', 'bank_transfer');

create table public.restaurant_tables (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  qr_token uuid not null unique default gen_random_uuid(),
  status public.table_status not null default 'available',
  created_at timestamptz not null default now()
);

create table public.dining_sessions (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references public.restaurant_tables(id),
  customer_token uuid not null,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  constraint one_open_session_per_table exclude using gist (table_id with =) where (closed_at is null)
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id) on delete restrict,
  name text not null,
  price integer not null check (price >= 0),
  description text,
  image_url text,
  is_available boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.dining_sessions(id),
  table_id uuid not null references public.restaurant_tables(id),
  customer_token uuid not null,
  status public.order_status not null default 'pending',
  created_at timestamptz not null default now()
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id uuid not null references public.menu_items(id),
  quantity integer not null check (quantity > 0),
  note text check (char_length(note) <= 300),
  unit_price integer not null check (unit_price >= 0),
  status public.order_status not null default 'pending'
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  method public.payment_method not null,
  amount integer not null check (amount >= 0),
  paid_at timestamptz not null default now()
);

create table public.staff (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  role public.staff_role not null,
  created_at timestamptz not null default now()
);

create index orders_table_id_idx on public.orders(table_id);
create index orders_session_id_idx on public.orders(session_id);
create index order_items_order_id_idx on public.order_items(order_id);

alter table public.restaurant_tables enable row level security;
alter table public.dining_sessions enable row level security;
alter table public.categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.staff enable row level security;

create function public.is_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff where id = auth.uid());
$$;

create policy "public reads categories" on public.categories for select to anon, authenticated using (true);
create policy "public reads available menu" on public.menu_items for select to anon, authenticated using (is_available or public.is_staff());
create policy "public finds table by token" on public.restaurant_tables for select to anon, authenticated using (true);
create policy "customer opens session" on public.dining_sessions for insert to authenticated with check (customer_token = auth.uid());
create policy "customer reads own session" on public.dining_sessions for select to authenticated using (customer_token = auth.uid() or public.is_staff());
create policy "customer inserts own order" on public.orders for insert to authenticated with check (
  customer_token = auth.uid()
  and exists (select 1 from public.dining_sessions s where s.id = session_id and s.customer_token = orders.customer_token and s.closed_at is null)
);
create policy "customer reads own order" on public.orders for select to authenticated using (customer_token = auth.uid() or public.is_staff());
create policy "customer inserts own items" on public.order_items for insert to authenticated with check (
  exists (select 1 from public.orders o where o.id = order_id and o.customer_token = auth.uid())
);
create policy "customer reads own items" on public.order_items for select to authenticated using (
  exists (select 1 from public.orders o where o.id = order_id and (o.customer_token = auth.uid() or public.is_staff()))
);

create policy "staff manages tables" on public.restaurant_tables for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy "staff manages sessions" on public.dining_sessions for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy "staff manages categories" on public.categories for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy "staff manages menu" on public.menu_items for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy "staff manages orders" on public.orders for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy "staff manages order items" on public.order_items for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy "staff manages payments" on public.payments for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy "staff reads own profile" on public.staff for select to authenticated using (id = auth.uid() or public.is_staff());

insert into storage.buckets (id, name, public) values ('menu-images', 'menu-images', true) on conflict (id) do nothing;
create policy "public reads menu images" on storage.objects for select using (bucket_id = 'menu-images');
create policy "staff uploads menu images" on storage.objects for insert to authenticated with check (bucket_id = 'menu-images' and public.is_staff());
create policy "staff updates menu images" on storage.objects for update to authenticated using (bucket_id = 'menu-images' and public.is_staff());
create policy "staff deletes menu images" on storage.objects for delete to authenticated using (bucket_id = 'menu-images' and public.is_staff());

alter publication supabase_realtime add table public.orders;
alter publication supabase_realtime add table public.order_items;
