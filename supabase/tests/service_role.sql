-- What the Edge Functions do as service_role: `account` checks an email and adds a customer, `notify` reads a booking.
\set ON_ERROR_STOP 1
begin;
set local role service_role;
do $$ declare v_id text; begin
  if public.account_check('brand.new@example.org', '', '') <> 'new' then raise exception 'FAIL account_check'; end if;
  insert into public.customers (name, email, phone, area, address) values ('Service Role', 'brand.new@example.org', '7000123', 'male', 'x') returning id into v_id;
  if v_id !~ '^C\d+$' then raise exception 'FAIL customer id %', v_id; end if;
  if public.booking_notice('CF-1001') is null then raise exception 'FAIL booking_notice'; end if;
  raise notice 'ok  service_role can do what the Edge Functions need';
end $$;
rollback;
