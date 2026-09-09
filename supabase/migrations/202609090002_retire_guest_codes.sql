-- Apply after the tablet web deployment. Old POS bundles still select these
-- columns; retaining them during rollout prevents a floor-map 400 error.
begin;
alter table public.dining_sessions
  drop column guest_access_code,
  drop column guest_access_failures,
  drop column guest_access_retry_at;
commit;
notify pgrst, 'reload schema';
