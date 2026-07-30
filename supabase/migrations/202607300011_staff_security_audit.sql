alter table public.staff
  add column if not exists username text,
  add column if not exists is_active boolean not null default true,
  add column if not exists updated_at timestamptz not null default now();

update public.staff
set username = case
  when id = (select id from public.staff where role = 'admin' order by created_at limit 1) then 'admin'
  else 'user_' || left(id::text, 8)
end
where username is null;

alter table public.staff alter column username set not null;
create unique index if not exists staff_username_unique_idx on public.staff(lower(username));

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.staff
    where id = auth.uid() and is_active
  );
$$;

create or replace function public.has_role(allowed_roles public.staff_role[])
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.staff
    where id = auth.uid() and is_active and role = any(allowed_roles)
  );
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.has_role(array['admin']::public.staff_role[]);
$$;

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.staff(id),
  action text not null,
  entity_type text not null,
  entity_id text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_created_at_idx on public.audit_logs(created_at desc);
create index if not exists audit_logs_entity_idx on public.audit_logs(entity_type, entity_id);
alter table public.audit_logs enable row level security;
create policy "admins read audit logs" on public.audit_logs for select to authenticated using (public.is_admin());

insert into public.app_settings(key, value)
values ('security', '{"idle_timeout_minutes":480}')
on conflict (key) do nothing;

create or replace function public.capture_audit_log()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  row_id text;
begin
  if auth.uid() is null then
    return coalesce(new, old);
  end if;
  row_id := coalesce(
    case when tg_op <> 'DELETE' then to_jsonb(new)->>'id' end,
    case when tg_op <> 'INSERT' then to_jsonb(old)->>'id' end
  );
  insert into public.audit_logs(actor_id, action, entity_type, entity_id, old_data, new_data)
  values (
    auth.uid(), lower(tg_op), tg_table_name, row_id,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'staff', 'menu_items', 'restaurant_tables', 'dining_sessions',
    'orders', 'order_items', 'payments', 'app_settings',
    'printers', 'invoices', 'print_jobs'
  ] loop
    execute format('drop trigger if exists audit_%I on public.%I', table_name, table_name);
    execute format(
      'create trigger audit_%I after insert or update or delete on public.%I for each row execute function public.capture_audit_log()',
      table_name, table_name
    );
  end loop;
end $$;

insert into public.audit_logs(actor_id, action, entity_type, entity_id, new_data)
values (auth.uid(), 'migration', 'schema', '202607300011', '{"description":"staff security and audit log"}');
