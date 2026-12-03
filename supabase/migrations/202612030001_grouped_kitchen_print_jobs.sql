-- Group kitchen/bar print jobs by station per submission.
--
-- Previously the queue_kitchen_item_print row trigger created ONE print job
-- per order item, so a single submission printed as many separate tickets.
-- The trigger is now statement-level: every submit path
-- (submit_pos_order_safe -> submit_pos_order, guest/tablet order RPCs)
-- transitions all items of one submission batch in a single UPDATE
-- statement, so the trigger sees the whole batch at once and creates ONE
-- job per (order, station, submission batch) whose payload carries an
-- `items` array, mirroring the receipt payload shape of queue_invoice_print.
--
-- Idempotency: the grouped job key is
--   'kitchen-group:' || order_id || ':' || station || ':' || batch|'staff'
-- If a later statement transitions more items of the same batch while the
-- grouped job is still queued, the items are appended to that job. If the
-- job was already picked up or printed, a fresh job with a unique key is
-- created instead, so a ticket is never silently dropped.

drop trigger if exists queue_kitchen_item_print on public.order_items;

create or replace function public.queue_kitchen_items()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  grp record;
  job_id uuid;
  job_key text;
  job_payload jsonb;
begin
  for grp in
    select s.order_id, s.station_name, s.submission_batch_id,
      s.order_number, s.table_number, min(s.submitted_at) as submitted_at,
      jsonb_agg(jsonb_build_object(
        'name', s.item_name,
        'name_de', s.item_name_de,
        'quantity', s.quantity,
        'note', s.note) order by s.item_name, s.item_id) as items
    from (
      select n.id as item_id, n.order_id, n.submission_batch_id, n.submitted_at,
        n.quantity, n.note,
        coalesce(n.custom_name, mi.name) as item_name,
        coalesce(n.custom_name_de, mi.name_de, n.custom_name, mi.name) as item_name_de,
        coalesce(n.custom_kitchen_category, mi.kitchen_category,
          case when coalesce(n.custom_item_type, mi.item_type) = 'DRINK' then 'BAR' else 'KITCHEN' end) as station_name,
        o.order_number as order_number, t.number as table_number
      from transition_new n
      join transition_old ot on ot.id = n.id
      left join public.menu_items mi on mi.id = n.menu_item_id
      join public.orders o on o.id = n.order_id
      left join public.restaurant_tables t on t.id = o.table_id
      where ot.status = 'confirmed' and n.status = 'pending'
    ) s
    group by s.order_id, s.station_name, s.submission_batch_id, s.order_number, s.table_number
  loop
    job_key := 'kitchen-group:' || grp.order_id || ':' || grp.station_name || ':'
      || coalesce(grp.submission_batch_id::text, 'staff');
    job_payload := jsonb_build_object(
      'order_number', grp.order_number, 'table', grp.table_number,
      'submitted_at', grp.submitted_at, 'station', grp.station_name,
      'items', grp.items);

    insert into public.print_jobs (job_type, station, order_id, payload, idempotency_key)
    values ('kitchen', grp.station_name, grp.order_id, job_payload, job_key)
    on conflict (idempotency_key) where idempotency_key is not null
    do update set payload = jsonb_set(print_jobs.payload, '{items}',
      coalesce(print_jobs.payload -> 'items', '[]'::jsonb) || (excluded.payload -> 'items'))
    where print_jobs.status = 'queued'
    returning id into job_id;

    if job_id is null then
      -- The grouped job for this batch already left the queue (processing or
      -- printed): create a separate job for these items rather than losing
      -- or resurrecting the ticket.
      insert into public.print_jobs (job_type, station, order_id, payload, idempotency_key)
      values ('kitchen', grp.station_name, grp.order_id, job_payload,
        job_key || ':' || gen_random_uuid());
    end if;
  end loop;
  return null;
end;
$$;

-- Note: no UPDATE OF status column list — Postgres forbids transition
-- tables on column-list triggers. The function body filters to genuine
-- confirmed -> pending transitions, so other updates are ignored.
create trigger queue_kitchen_item_print
after update on public.order_items
referencing old table as transition_old new table as transition_new
for each statement execute function public.queue_kitchen_items();
