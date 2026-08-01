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
  end loop;
end $$;

drop function if exists public.capture_audit_log() cascade;
drop table if exists public.audit_logs cascade;
