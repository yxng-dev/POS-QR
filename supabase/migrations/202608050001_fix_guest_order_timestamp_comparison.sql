-- `current_time` is a PostgreSQL keyword that evaluates to timetz. The guest
-- order function used the same identifier for a timestamptz variable, causing
-- `timetz >= timestamptz` whenever a guest submitted an order.
do $$
declare
  function_definition text;
  updated_definition text;
begin
  select pg_get_functiondef('public.place_guest_qr_order(uuid,uuid,jsonb,uuid)'::regprocedure)
    into function_definition;

  updated_definition := regexp_replace(
    function_definition,
    '\mcurrent_time\M',
    'v_now',
    'gi'
  );

  if updated_definition = function_definition then
    raise exception 'Guest order timestamp variable was not found';
  end if;

  execute updated_definition;
end;
$$;

notify pgrst, 'reload schema';
