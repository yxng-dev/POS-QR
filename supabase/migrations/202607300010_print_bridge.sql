create type public.print_job_status as enum ('queued', 'processing', 'done', 'failed');
create type public.print_job_type as enum ('kitchen', 'provisional', 'receipt', 'reprint');

create table public.printers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  station text not null default 'KITCHEN',
  device_name text not null,
  paper_width_mm integer not null default 80 check (paper_width_mm in (58, 80)),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.print_jobs (
  id uuid primary key default gen_random_uuid(),
  job_type public.print_job_type not null,
  station text not null,
  printer_id uuid references public.printers(id),
  order_id uuid references public.orders(id),
  invoice_id uuid references public.invoices(id),
  payload jsonb not null,
  status public.print_job_status not null default 'queued',
  attempts integer not null default 0,
  error_message text,
  bridge_id text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create index print_jobs_queue_idx on public.print_jobs(status, created_at);
alter table public.printers enable row level security;
alter table public.print_jobs enable row level security;

create policy "staff reads printers" on public.printers for select to authenticated using (public.is_staff());
create policy "admins manage printers" on public.printers for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "staff reads print jobs" on public.print_jobs for select to authenticated using (public.is_staff());
create policy "staff creates print jobs" on public.print_jobs for insert to authenticated with check (public.is_staff());
create policy "admins manage print jobs" on public.print_jobs for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.queue_invoice_print(p_invoice_id uuid, p_reprint boolean default false)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare invoice_row public.invoices; job_id uuid;
begin
  if not public.has_staff_role(array['admin', 'cashier', 'waiter']::public.staff_role[]) then
    raise exception 'POS access required';
  end if;
  select * into invoice_row from public.invoices where id = p_invoice_id;
  if invoice_row.id is null then raise exception 'Invoice not found'; end if;

  insert into public.print_jobs (job_type, station, invoice_id, order_id, payload)
  select
    case when p_reprint then 'reprint'::public.print_job_type else 'receipt'::public.print_job_type end,
    'CASHIER', invoice_row.id, invoice_row.order_id,
    jsonb_build_object(
      'invoice_number', invoice_row.invoice_number,
      'paid_at', invoice_row.paid_at,
      'table', t.number,
      'subtotal', invoice_row.subtotal,
      'discount_amount', invoice_row.discount_amount,
      'total', invoice_row.total,
      'payment_method', invoice_row.payment_method,
      'cash_given', invoice_row.cash_given,
      'change_due', invoice_row.change_due,
      'items', (
        select jsonb_agg(jsonb_build_object(
          'name', ii.item_name, 'quantity', ii.quantity,
          'unit_price', ii.unit_price, 'line_total', ii.line_total, 'note', ii.note
        ) order by ii.id)
        from public.invoice_items ii where ii.invoice_id = invoice_row.id
      )
    )
  from public.restaurant_tables t where t.id = invoice_row.table_id
  returning id into job_id;
  return job_id;
end;
$$;

create or replace function public.queue_kitchen_items()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare menu_row public.menu_items; order_row public.orders; table_number text;
begin
  if new.status = 'pending' and old.status = 'confirmed' then
    select * into menu_row from public.menu_items where id = new.menu_item_id;
    select * into order_row from public.orders where id = new.order_id;
    select number into table_number from public.restaurant_tables where id = order_row.table_id;
    insert into public.print_jobs (job_type, station, order_id, payload)
    values ('kitchen', coalesce(menu_row.kitchen_category, 'KITCHEN'), new.order_id,
      jsonb_build_object(
        'order_number', order_row.order_number, 'table', table_number,
        'submitted_at', new.submitted_at, 'item_name', menu_row.name,
        'quantity', new.quantity, 'note', new.note,
        'station', coalesce(menu_row.kitchen_category, 'KITCHEN')
      )
    );
  end if;
  return new;
end;
$$;

create trigger queue_kitchen_item_print
after update of status on public.order_items
for each row execute function public.queue_kitchen_items();

create or replace function public.queue_receipt_after_checkout()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform public.queue_invoice_print(new.id, false);
  return new;
end;
$$;

create trigger queue_receipt_print
after insert on public.invoices
for each row execute function public.queue_receipt_after_checkout();
