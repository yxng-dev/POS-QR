create table public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  is_secret boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.staff(id)
);

alter table public.app_settings enable row level security;
create policy "staff reads public settings" on public.app_settings for select to authenticated
using (not is_secret or public.is_admin());
create policy "admins manage settings" on public.app_settings for all to authenticated
using (public.is_admin()) with check (public.is_admin());

insert into public.app_settings (key, value) values
  ('store_profile', '{"name":"Humami","subtitle":"Sushi Bar","address":"","phone":"","currency":"EUR","locale":"vi","timezone":"Europe/Berlin"}'),
  ('receipt', '{"footer_vi":"Cảm ơn quý khách!","footer_de":"Vielen Dank!","show_logo":true,"paper_width_mm":80}'),
  ('kitchen_categories', '{"items":[{"id":"KITCHEN","label_vi":"Bếp nóng","label_de":"Küche","printer_dest":"KITCHEN","sort_order":0},{"id":"BAR","label_vi":"Sushi · Bar","label_de":"Sushi · Bar","printer_dest":"BAR","sort_order":1}]}')
on conflict (key) do nothing;

create or replace function public.update_app_setting(p_key text, p_value jsonb)
returns public.app_settings
language plpgsql security definer set search_path = ''
as $$
declare result public.app_settings;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  insert into public.app_settings (key, value, updated_at, updated_by)
  values (p_key, p_value, now(), auth.uid())
  on conflict (key) do update
  set value = excluded.value, updated_at = now(), updated_by = auth.uid()
  returning * into result;
  return result;
end;
$$;
