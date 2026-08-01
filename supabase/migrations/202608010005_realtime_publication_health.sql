-- Keep operational tables in the realtime publication even when the original
-- schema was installed manually instead of through the migration history.
do $$
declare table_name text;
begin
  foreach table_name in array array[
    'restaurant_tables', 'dining_sessions', 'orders', 'order_items',
    'order_submission_batches', 'print_jobs'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end $$;

