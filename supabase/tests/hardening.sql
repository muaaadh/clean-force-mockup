-- The security review of 26 Nov 2026 (migration 20261126140000_security_hardening.sql). Rolls back.
\set ON_ERROR_STOP 1
\set QUIET 1
begin;
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000005e1', 'hard.staff@example.org', now()),
  ('00000000-0000-0000-0000-0000000005e2', 'squatter@example.org', now()),
  ('00000000-0000-0000-0000-0000000005e3', 'busy@example.org', now());
insert into public.staff (user_id, name) values ('00000000-0000-0000-0000-0000000005e1', 'Hard');
insert into public.customers (id, name, email, phone, area, address, user_id) values
  ('CH1', 'Ibrahim Waheed', 'squatter@example.org', '7300001', 'male', 'Squat', '00000000-0000-0000-0000-0000000005e2'),
  ('CH2', 'Mariyam Real', null, '7300002', 'male', 'Real home', null),
  ('CH3', 'Busy Bee', 'busy@example.org', '7300003', 'male', 'Hive', '00000000-0000-0000-0000-0000000005e3');
-- free times a customer may book (not closed, not full, not too early on a Friday)
-- one free time a day for a 5 hour job: jobs reserve their duration plus a 1 hour gap, so two on one day could clash
create temp table free as select row_number() over (order by dd) as n, dd, s from (
  select distinct on (dd) dd::date as dd, s from generate_series(public.mv_today() + 2, public.mv_today() + 28, interval '1 day') dd,
    unnest((select slots from public.settings)) s where public.slot_problem(dd::date, s, null, 300) = '' order by dd, s) x order by dd limit 20;
grant select on free to anon, authenticated;
create temp table one as select b.id, c.phone from public.bookings b join public.customers c on c.id = b.customer_id where c.phone <> '7999999' limit 1;
grant select on one to anon, authenticated;
create function pg_temp.f(i int) returns date language sql as $$ select dd from free where n = i $$;
create function pg_temp.fs(i int) returns text language sql as $$ select s from free where n = i $$;
grant execute on function pg_temp.f(int), pg_temp.fs(int) to anon, authenticated;

do $$ declare v text; n int; begin
  -- random six digit booking numbers, never the same twice
  select count(distinct x), count(*) filter (where x !~ '^CF-[1-9][0-9]{5}$') into n, v from (select public.new_booking_id() x from generate_series(1, 300)) s;
  if n < 299 or v::int <> 0 then raise exception 'FAIL random booking numbers: % distinct, % malformed', n, v; end if;
  -- client feedback 27 Nov: two hour windows from 9 am (Fridays from 2 pm), Businesses by sq ft
  if (select slots from public.settings) <> array['09:00', '11:00', '14:00', '16:00', '19:00'] or (select friday_from from public.settings) <> '24:00' then raise exception 'FAIL windows (closed on Fridays)'; end if;
  if (select name || ':' || price from public.service_options where service_id = 'office' and id = 'r5') <> 'Over 2,000 sq ft:0' or (select name from public.services where id = 'office') <> 'Business cleaning' then raise exception 'FAIL businesses'; end if;
  if (select allowed_mime_types from storage.buckets where id = 'slips') is distinct from array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif', 'application/pdf'] then raise exception 'FAIL slip types'; end if;
  -- 5 wrong claims an hour per email, then 'slow' even with the right proof
  for n in 1..5 loop if public.account_check('hassan.hameed@example.com', 'CF-000000', '7000000') <> 'prove' then raise exception 'FAIL claim %', n; end if; end loop;
  if public.account_check('hassan.hameed@example.com', 'CF-000000', '7000000') <> 'slow' then raise exception 'FAIL claim not limited'; end if;
  if public.account_check('someone.new@example.org', '', '') <> 'new' then raise exception 'FAIL claim limit is per email'; end if;
  -- 10 new accounts an hour per network, 60 in all
  for n in 1..10 loop if public.account_gate('203.0.113.7') <> 'ok' then raise exception 'FAIL gate %', n; end if; end loop;
  if public.account_gate('203.0.113.7') <> 'slow' then raise exception 'FAIL gate per network'; end if;
  for n in 1..49 loop perform public.account_gate('198.51.100.' || n); end loop;
  if public.account_gate('192.0.2.1') <> 'ok' or public.account_gate('192.0.2.2') <> 'slow' then raise exception 'FAIL gate overall'; end if;
end $$;

-- visitors and customers cannot use the limits or the number maker
set local role anon; select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$ begin
  begin perform public.account_gate('x'); raise exception 'FAIL anon gate'; exception when insufficient_privilege then null; end;
  begin perform public.new_booking_id(); raise exception 'FAIL anon numbers'; exception when insufficient_privilege then null; end;
  begin perform private.hit('track:contact', 'x'); raise exception 'FAIL anon hit'; exception when insufficient_privilege then null; end;
end $$;
-- tracking: 10 misses an hour per contact and per booking number
do $$ declare v_id text; v_ph text; n int; begin
  select id, phone into v_id, v_ph from one;
  for n in 1..10 loop if public.track_booking('CF-' || (100000 + n), '7999999') is not null then raise exception 'FAIL miss'; end if; end loop;
  begin perform public.track_booking(v_id, '7999999'); raise exception 'FAIL track not limited per contact'; exception when others then if sqlerrm <> 'cf:slow' then raise; end if; end;
  if public.track_booking(v_id, v_ph) is null then raise exception 'FAIL the owner can still track'; end if;
  for n in 1..10 loop perform public.track_booking(v_id, (7000000 + n)::text); end loop;
  begin perform public.track_booking(v_id, v_ph); raise exception 'FAIL track not limited per booking'; exception when others then if sqlerrm <> 'cf:slow' then raise; end if; end;
  if public.track_booking('', '7000001') is not null or public.track_booking(v_id, '') is not null then raise exception 'FAIL empty track'; end if;
end $$;

-- a customer: 3 requests waiting, 6 bookings a day
reset role; set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000005e3","email":"busy@example.org"}', true);
do $$ declare j json; n int; begin
  begin perform public.account_gate('x'); raise exception 'FAIL customer gate'; exception when insufficient_privilege then null; end;
  for n in 1..3 loop
    j := public.create_booking(p_phone => '7300003', p_name => 'Busy Bee', p_area => 'male', p_address => 'Hive', p_service => 'deep', p_option => '1br', p_date => pg_temp.f(n), p_slot => pg_temp.fs(n));
    if j->>'id' !~ '^CF-[1-9][0-9]{5}$' then raise exception 'FAIL number %', j->>'id'; end if;
  end loop;
  begin perform public.create_booking(p_phone => '7300003', p_name => 'Busy Bee', p_area => 'male', p_address => 'Hive', p_service => 'deep', p_option => '1br', p_date => pg_temp.f(4), p_slot => pg_temp.fs(4));
    raise exception 'FAIL fourth waiting request'; exception when others then if sqlerrm <> 'cf:too_many' then raise; end if; end;
  for n in 1..3 loop
    perform public.cancel_my_booking((select x->>'id' from json_array_elements(public.my_bookings()) x where x->>'status' = 'booked' limit 1));
    perform public.create_booking(p_phone => '7300003', p_name => 'Busy Bee', p_area => 'male', p_address => 'Hive', p_service => 'deep', p_option => '1br', p_date => pg_temp.f(4 + n), p_slot => pg_temp.fs(4 + n));
  end loop;
  perform public.cancel_my_booking((select x->>'id' from json_array_elements(public.my_bookings()) x where x->>'status' = 'booked' limit 1));
  begin perform public.create_booking(p_phone => '7300003', p_name => 'Busy Bee', p_area => 'male', p_address => 'Hive', p_service => 'deep', p_option => '1br', p_date => pg_temp.f(9), p_slot => pg_temp.fs(9));
    raise exception 'FAIL seventh booking in a day'; exception when others then if sqlerrm <> 'cf:too_many' then raise; end if; end;
end $$;

-- staff: booking by phone skips a self-made account that typed someone's phone and name
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000005e1","email":"hard.staff@example.org"}', true);
do $$ declare j json; begin
  j := public.create_booking(p_phone => '7300001', p_name => 'Ibrahim Waheed', p_area => 'male', p_address => 'Real home 1', p_service => 'deep', p_option => '1br', p_date => pg_temp.f(11), p_slot => pg_temp.fs(11), p_by_staff => true);
  if j->>'customerId' = 'CH1' then raise exception 'FAIL a phone booking went to a self-made account'; end if;
  j := public.create_booking(p_phone => '7300001', p_name => 'Ibrahim Waheed', p_area => 'male', p_address => 'Real home 1', p_service => 'deep', p_option => '1br', p_date => pg_temp.f(12), p_slot => pg_temp.fs(12), p_by_staff => true, p_email => 'ibrahim@real.example.org');
  if j->>'customerId' = 'CH1' then raise exception 'FAIL a phone + name booking went to a self-made account'; end if;
  j := public.create_booking(p_phone => '7300001', p_name => 'Anyone', p_area => 'male', p_address => 'Squat', p_service => 'deep', p_option => '1br', p_date => pg_temp.f(13), p_slot => pg_temp.fs(13), p_by_staff => true, p_email => 'squatter@example.org');
  if j->>'customerId' <> 'CH1' then raise exception 'FAIL staff still book an account by its email'; end if;
  j := public.create_booking(p_phone => '7300002', p_name => 'Mariyam Real', p_area => 'male', p_address => 'Real home', p_service => 'deep', p_option => '1br', p_date => pg_temp.f(14), p_slot => pg_temp.fs(14), p_by_staff => true);
  if j->>'customerId' <> 'CH2' then raise exception 'FAIL staff still find a customer by phone'; end if;
  -- dining chairs: one entry per chair, priced by the database; mattress and rugs priced from the list
  j := public.create_booking(p_phone => '7300002', p_name => 'Mariyam Real', p_area => 'male', p_address => 'Real home', p_service => 'sofa', p_option => '3s', p_addons => array['chair', 'chair', 'chair'], p_date => pg_temp.f(15), p_slot => pg_temp.fs(15), p_by_staff => true);
  if (j->>'price')::int <> (select price from public.service_options where service_id = 'sofa' and id = '3s') + 300 then raise exception 'FAIL three chairs cost %', j->>'price'; end if;
  perform set_config('cf.chairs', j->>'id', true);
  j := public.create_booking(p_phone => '7300002', p_name => 'Mariyam Real', p_area => 'male', p_address => 'Real home', p_service => 'mattress', p_option => 'm3', p_date => pg_temp.f(16), p_slot => pg_temp.fs(16), p_by_staff => true);
  if (j->>'price')::int <> 800 then raise exception 'FAIL queen mattress %', j->>'price'; end if;
  raise notice 'ok  hardening: random numbers, track and claim limits, account gate, 3 waiting / 6 a day, phone matching skips self-made accounts, slip types';
end $$;
reset role;
do $$ begin
  if (public.booking_notice(current_setting('cf.chairs'))->'addons')::text <> '["3 x Dining chair"]' then
    raise exception 'FAIL email extras %', public.booking_notice(current_setting('cf.chairs'))->'addons'; end if;
end $$;
rollback;
