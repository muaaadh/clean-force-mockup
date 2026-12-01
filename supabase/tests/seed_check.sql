-- After the migrations and seed.sql: the demo data is complete and was not doubled.
\set ON_ERROR_STOP 1
do $$
declare n int;
begin
  select count(*) into n from public.customers; if n <> 62 then raise exception 'FAIL: % customers', n; end if;
  select count(*) into n from public.customers where email is null; if n <> 0 then raise exception 'FAIL: % customers without email', n; end if;
  select count(*) into n from public.customers where business and contact = ''; if n <> 0 then raise exception 'FAIL: % businesses without contact', n; end if;
  if (select email from public.customers where id = 'C100') <> 'aishath@example.com' then raise exception 'FAIL: C100 email'; end if;
  select count(*) into n from public.bookings; if n <> 318 then raise exception 'FAIL: % bookings', n; end if;
  select count(*) into n from public.payments; if n <> 298 then raise exception 'FAIL: % payments', n; end if;
  select count(*) into n from public.blocks; if n <> 2 then raise exception 'FAIL: % blocks', n; end if;
  if (select count(*) from public.customers where email not like '%@example.com') <> 0 then raise exception 'FAIL: a demo email outside example.com'; end if;
  if nextval('public.customer_seq') <> 162 or nextval('public.booking_seq') <> 1319 then raise exception 'FAIL: sequences'; end if;
  perform setval('public.customer_seq', 162, false); perform setval('public.booking_seq', 1319, false);
  if (select count(*) from net.calls) <> 0 then raise exception 'FAIL: the seed sent notices'; end if;
  raise notice 'ok  seed: 62 customers with emails, 318 bookings, 298 payments, 2 blocks, nothing sent';
end $$;
