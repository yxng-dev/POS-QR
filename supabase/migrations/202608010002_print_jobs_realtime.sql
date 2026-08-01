alter table public.print_jobs
  add column if not exists html text,
  add column if not exists device_name text,
  add column if not exists paper_width_mm integer check (paper_width_mm in (58, 80));

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'print_jobs'
  ) then
    alter publication supabase_realtime add table public.print_jobs;
  end if;
end $$;
