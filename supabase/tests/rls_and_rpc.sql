-- RLS and function tests. Run on a throwaway local Postgres after stubs.sql, the migrations and seed.sql:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_and_rpc.sql      (supabase/tests/run.sh does all of it)
-- Every block rolls back. A failed check raises 'FAIL: ...' and stops the run.
-- Signed-in users are simulated with request.jwt.claims, like PostgREST sets them.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = notice;

-- test people (auth.users is the stub from stubs.sql)
insert into auth.users (id, phone, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-00000000c100', null, 'aishath@example.com', now()),        -- demo customer C100 (Aishath Shifa)
  ('00000000-0000-0000-0000-00000000c101', null, 'hassan.hameed@example.com', now()),  -- customer C101
  ('00000000-0000-0000-0000-0000000000aa', null, 'nobody@example.org', now()),         -- signed in, not a customer
  ('00000000-0000-0000-0000-0000000000bb', null, 'aminath.nashid@example.com', null),  -- C102's email, NOT confirmed
  ('00000000-0000-0000-0000-0000000000cc', null, 'New.Person@Example.org', now()),     -- first sign in, registers
  ('00000000-0000-0000-0000-0000000000dd', null, 'ahmed.areef@example.com', now()),    -- C103's email, signs up
  ('00000000-0000-0000-0000-00000000057a', null, 'office@example.com', now());
insert into public.staff (user_id, name, role) values ('00000000-0000-0000-0000-00000000057a', 'Office', 'owner');

-- these tests book as guests for emails that have logins; the guard against that is tested in books.sql
alter table public.bookings disable trigger bookings_guest_guard;
update public.bookings set created_at = now() - interval '2 days'; -- the seed's bookings are not "made today" (6 a day cap, hardening.sql)
update public.teams set active = true; -- written for four crews and the first price list
update public.service_options set price = case id when '1br' then 450 when '2br' then 650 else 850 end where service_id = 'home'; update public.service_options set price = 450 where service_id = 'sofa' and id = '3s';
grant execute on function public.slot_counts(date, date) to anon, authenticated; -- still used here to count

create schema t;
grant usage on schema t to anon, authenticated, service_role;
-- next date on or after d that is not a Friday
create function t.not_friday(d date) returns date language sql as $$ select case when extract(dow from d) = 5 then d + 1 else d end $$;
create function t.next_friday(d date) returns date language sql as $$ select d + ((5 - extract(dow from d)::int + 7) % 7) $$;
-- a website booking with only what matters to the test
create function t.web(p_date date, p_slot text, p_email text default 'guest@example.org', p_phone text default '9100001',
  p_name text default 'Guest', p_address text default 'M. Somewhere', p_contact text default null) returns json
language sql as $$
  select public.create_booking(p_phone => p_phone, p_name => p_name, p_area => 'male', p_address => p_address,
    p_service => 'home', p_option => '1br', p_date => p_date, p_slot => p_slot, p_email => p_email, p_contact => p_contact)
$$;
grant execute on all functions in schema t to anon, authenticated, service_role;
create function t.expect_code(sql text, code text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'FAIL: expected cf:% from %', code, sql;
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  if sqlerrm <> 'cf:' || code then raise exception 'FAIL: expected cf:% got "%" from %', code, sqlerrm, sql; end if;
end $$;
create function t.expect_denied(sql text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'FAIL: expected permission denied from %', sql;
exception when insufficient_privilege then null;
end $$;
grant execute on function t.expect_code(text, text), t.expect_denied(text) to anon, authenticated, service_role;

-- ===================================================================== anon
begin;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
declare n int;
begin
  perform t.expect_denied('select 1 from public.customers limit 1');
  perform t.expect_denied('select 1 from public.bookings limit 1');
  perform t.expect_denied('select 1 from public.payments limit 1');
  perform t.expect_denied('select 1 from public.staff limit 1');
  perform t.expect_denied('select public.my_customer()');
  perform t.expect_denied($q$select public.set_prices('{}')$q$);
  perform t.expect_denied($q$select public.register_me('A', '7000001')$q$);
  perform t.expect_denied($q$select public.attach_my_slip('CF-1001', 'pending/x.jpg')$q$);
  perform t.expect_denied($q$select public.set_block(current_date, '', true, 'x')$q$);
  perform t.expect_denied($q$select public.booking_notice('CF-1001')$q$);
  perform t.expect_denied('select public.slot_problem(current_date, ''09:00'')');
  perform t.expect_denied('select public.link_me()');
  perform t.expect_denied('select 1 from private.app_settings');
  select count(*) into n from public.service_options; if n <> 43 then raise exception 'FAIL: anon sees % service options', n; end if;
  select count(*) into n from public.settings; if n <> 1 then raise exception 'FAIL: anon settings'; end if;
  -- closed days are public, but only date, slot and note
  select count(*) into n from (select date, slot, note from public.blocks) x; if n <> 2 then raise exception 'FAIL: anon sees % blocks', n; end if;
  perform t.expect_denied('select created_at from public.blocks');
  perform t.expect_denied($q$insert into public.blocks (date, slot, note) values (current_date + 5, '', 'x')$q$);
  perform t.expect_denied('delete from public.blocks');
  raise notice 'ok  anon: no customer, booking, payment or staff rows; catalogue and closed days readable, blocks not writable';
end $$;
rollback;

begin;
-- many crews while this block piles bookings on one day; the rule itself is tested below with the usual four
insert into public.teams (id, name) select 'TX' || g, 'Extra ' || g from generate_series(1, 12) g;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
declare d date := t.not_friday(public.mv_today() + 16); d2 date := t.not_friday(public.mv_today() + 20); j json; n int; v_new text; v_id text;
begin
  -- staff-only arguments are ignored for anon: price comes from the list, no team, source web; the EMAIL finds the customer
  j := public.create_booking('+960 777-1234', 'Aishath Shifa', 'hulhumale2', 'Hiya Tower 7, Flat 12-04', 'home', '2br',
         array['fridge'], d, '09:00', 'transfer', 'Ring twice', null, true, 1, 'A', 'walkin', false, ' Aishath@Example.COM ');
  if (j->>'price')::int <> 750 then raise exception 'FAIL: price %', j->>'price'; end if;
  if j->>'status' <> 'booked' or j->>'source' <> 'web' or j->>'team' <> '' or j->>'method' <> 'transfer' then raise exception 'FAIL: booking fields %', j; end if;
  if j->>'customerId' <> 'C100' then raise exception 'FAIL: email not matched to C100: %', j->>'customerId'; end if;
  if j->>'date' <> to_char(d, 'YYYY-MM-DD') or json_array_length(j->'payments') <> 0 or (j->>'slip')::boolean then raise exception 'FAIL: shape %', j; end if;
  if (j->>'id') !~ '^CF-[1-9][0-9]{5}$' then raise exception 'FAIL: id % (random six digits)', j->>'id'; end if;

  -- a website booking with a known email attaches to that customer and never overwrites their details
  j := t.web(d, '14:00', 'aishath@example.com', '9876543', 'Someone Else', 'M. Other Place', 'Ali');
  if j->>'customerId' <> 'C100' then raise exception 'FAIL: known email made a new customer %', j; end if;
  perform set_config('role', 'postgres', true);
  if (select name || '|' || phone || '|' || area || '|' || address || '|' || contact from public.customers where id = 'C100')
     <> 'Aishath Shifa|7771234|hulhumale2|Hiya Tower 7, Flat 12-04|Ali' then
    raise exception 'FAIL: web booking overwrote C100: %', (select row(name, phone, area, address, contact) from public.customers where id = 'C100'); end if;
  -- (contact was blank, so it was filled) and a blank address is filled too
  update public.customers set address = '' where id = 'C101';
  perform set_config('role', 'anon', true);
  perform public.create_booking(p_phone => '7459789', p_name => 'Not Hassan', p_area => 'vilimale', p_address => 'Vilimalé, Saima 3F',
    p_service => 'home', p_option => '1br', p_date => d, p_slot => '14:00', p_email => 'hassan.hameed@example.com');
  perform set_config('role', 'postgres', true);
  if (select name || '|' || area || '|' || address from public.customers where id = 'C101') <> 'Hassan Hameed|vilimale|Vilimalé, Saima 3F' then
    raise exception 'FAIL: blank address not filled: %', (select row(name, area, address) from public.customers where id = 'C101'); end if;
  perform set_config('role', 'anon', true);

  -- signed out, the email is required and must look like one
  perform t.expect_code(format($q$select t.web(%L, '16:00', null)$q$, d), 'invalid');
  perform t.expect_code(format($q$select t.web(%L, '16:00', '')$q$, d), 'invalid');
  perform t.expect_code(format($q$select t.web(%L, '16:00', 'not-an-email')$q$, d), 'invalid');
  perform t.expect_code(format($q$select t.web(%L, '16:00', 'a@b')$q$, d), 'invalid');

  -- a new email makes a new customer, even with a phone someone else has (phones are not unique)
  j := public.create_booking(p_phone => '7771234', p_name => 'New Person', p_area => 'male', p_address => 'M. Test',
    p_service => 'sofa', p_option => '3s', p_date => d, p_slot => '09:00', p_email => 'New.Person@Example.org', p_contact => '');
  v_new := j->>'customerId';
  if v_new !~ '^C1[0-9]{2}$' or v_new = 'C100' or (j->>'price')::int <> 450 then raise exception 'FAIL: new customer booking %', j; end if;
  perform set_config('role', 'postgres', true);
  if (select email || '|' || phone from public.customers where id = v_new) <> 'new.person@example.org|7771234' then raise exception 'FAIL: new customer row'; end if;
  select count(*) into n from public.customers where phone = '7771234'; if n <> 2 then raise exception 'FAIL: % customers share 7771234', n; end if;
  perform set_config('role', 'anon', true);
  j := t.web(d, '16:00', 'new.person@example.org');
  if j->>'customerId' <> v_new then raise exception 'FAIL: second booking by the new email went to %', j->>'customerId'; end if;

  -- an admin price change is what the website charges
  perform set_config('role', 'postgres', true);
  insert into public.price_overrides values ('home', '2br', 700);
  perform set_config('role', 'anon', true);
  j := public.create_booking(p_phone => '7771234', p_name => 'Aishath Shifa', p_area => 'hulhumale2', p_address => 'Hiya Tower 7',
    p_service => 'home', p_option => '2br', p_date => d, p_slot => '14:00', p_email => 'aishath@example.com');
  if (j->>'price')::int <> 700 then raise exception 'FAIL: override price %', j->>'price'; end if;

  -- a slip must be an upload of the person booking (a visitor has none) and sit under pending/
  perform t.expect_code(format($q$select public.create_booking(p_phone => '7771234', p_name => 'A', p_area => 'male', p_address => 'x', p_service => 'home', p_option => '1br', p_date => %L, p_slot => '16:00', p_method => 'transfer', p_slip_path => 'pending/abc-123.jpg', p_email => 'aishath@example.com')$q$, d), 'invalid');
  j := public.create_booking(p_phone => '7771234', p_name => 'A', p_area => 'male', p_address => 'x', p_service => 'home', p_option => '1br',
    p_date => d, p_slot => '16:00', p_method => 'transfer', p_email => 'aishath@example.com');
  perform t.expect_code(format($q$select public.create_booking('7771234','A','male','x','home','1br','{}',%L,'16:00','transfer','','other/x.jpg', p_email => 'aishath@example.com')$q$, d), 'invalid');

  perform t.expect_code(format($q$select t.web(%L, '09:00')$q$, t.next_friday(public.mv_today() + 2)), 'friday');
  perform t.expect_code(format($q$select t.web(%L, '09:00')$q$, public.mv_today()), 'past');
  perform t.expect_code(format($q$select t.web(%L, '09:00')$q$, public.mv_today() + 31), 'past');
  perform t.expect_code(format($q$select t.web(%L, '09:00', 'g@example.org', '12345')$q$, d), 'invalid');
  perform t.expect_code(format($q$select public.create_booking('7771234','A','male','x','home','9br','{}',%L,'09:00', p_email => 'g@example.org')$q$, d), 'invalid');
  perform t.expect_code(format($q$select t.web(%L, '08:00')$q$, d), 'invalid'); -- not one of the windows (no 8 am start)
  perform t.expect_code(format($q$select public.create_booking('7771234','A','male','x','home','1br','{sauna}',%L,'09:00', p_email => 'g@example.org')$q$, d), 'invalid');

  -- durations and the 1 hour gap (20261203140000_durations.sql): a job keeps a crew from its start until its time and the gap
  -- have passed; a start time is free only while a crew is free for that whole stretch. Four crews, an empty day d2
  perform set_config('role', 'postgres', true);
  update public.teams set active = false where id like 'TX%';
  update public.bookings set status = 'cancelled' where date = d2; delete from public.blocks where date = d2;
  if (select minutes from public.service_options where service_id = 'home' and id = '1br') <> 180
     or (select minutes from public.service_options where service_id = 'home' and id = '3br') <> 300 or (select gap_minutes from public.settings) <> 60 then
    raise exception 'FAIL: durations 1 room 3 h, 3 rooms 5 h, gap 1 h'; end if;
  perform set_config('role', 'anon', true);
  for n in 1..3 loop
    perform t.web(d2, '11:00', 'guest' || n || '@example.org', '91000' || lpad(n::text, 2, '0'), 'Guest ' || n);
  end loop;
  -- a request waiting for approval counts: the fourth crew is the last one
  j := t.web(d2, '11:00', 'guest4@example.org', '9100004', 'Guest 4'); v_id := j->>'id';
  if j->>'status' <> 'booked' or (j->>'minutes')::int <> 180 then raise exception 'FAIL: booking minutes %', j; end if;
  perform t.expect_code(format($q$select t.web(%L, '11:00', 'late@example.org')$q$, d2), 'full');
  -- 11:00 + 3 h + 1 h gap = 15:00: 14:00 is blocked, 16:00 is free
  perform t.expect_code(format($q$select t.web(%L, '14:00', 'late@example.org')$q$, d2), 'full');
  -- before them: 09:00 takes a job of up to 1 hour (it ends 10:00, its gap ends 11:00), nothing longer
  perform t.expect_code(format($q$select public.create_booking(p_phone => '9100009', p_name => 'G', p_area => 'male', p_address => 'x', p_service => 'sofa', p_option => '3s', p_date => %L, p_slot => '09:00', p_email => 'late@example.org')$q$, d2), 'full');
  select array_agg(x.slot || '=' || x.fit order by x.slot) into v_new from public.slot_full(d2, d2) x;
  if v_new::text <> '{09:00=60,11:00=0,14:00=0}' then raise exception 'FAIL: slot_full says %', v_new; end if;
  j := public.create_booking(p_phone => '9100009', p_name => 'G', p_area => 'male', p_address => 'x', p_service => 'mattress', p_option => 'm1', p_date => d2, p_slot => '09:00', p_email => 'late@example.org');
  j := t.web(d2, '16:00', 'late@example.org');
  -- the 16:00 job (to 20:00 with its gap) blocks 19:00 for one crew only
  perform t.web(d2, '19:00', 'late2@example.org');
  -- a cancelled job frees its crew straight away
  perform set_config('role', 'postgres', true);
  update public.bookings set status = 'cancelled' where id = v_id;
  perform set_config('role', 'anon', true);
  perform t.web(d2, '11:00', 'again@example.org');
  perform t.expect_code(format($q$select t.web(%L, '11:00', 'late@example.org')$q$, d2), 'full');
  -- with one crew, two jobs never meet: a 2 room clean at 09:00 (4 h, to 14:00 with the gap) leaves 14:00 and nothing before
  perform set_config('role', 'postgres', true);
  update public.teams set active = (id = (select min(id) from public.teams where id not like 'TX%'));
  update public.bookings set status = 'cancelled' where date = d2;
  if public.slot_problem(d2, '09:00', null, 240) <> '' then raise exception 'FAIL: empty day full'; end if;
  insert into public.bookings (customer_id, service, option, price, date, slot, area, address, status, source)
    values ('C100', 'home', '2br', 750, d2, '09:00', 'male', 'x', 'booked', 'web');
  if public.slot_problem(d2, '11:00', null, 60) <> 'full' or public.slot_problem(d2, '14:00', null, 300) <> ''
     or public.slot_problem(d2, '11:00') <> 'full' then raise exception 'FAIL: one crew overlap'; end if;
  -- and a later job reaches back: a 5 hour job at 11:00 would meet one at 16:00? 11:00 + 5 h + 1 h = 17:00, so yes
  update public.bookings set status = 'cancelled' where date = d2;
  insert into public.bookings (customer_id, service, option, price, date, slot, area, address, status, source)
    values ('C100', 'home', '1br', 550, d2, '16:00', 'male', 'x', 'booked', 'web');
  if public.slot_problem(d2, '11:00', null, 300) <> 'full' or public.slot_problem(d2, '11:00', null, 240) <> '' then raise exception 'FAIL: later job not seen'; end if;
  update public.teams set active = true;
  perform set_config('role', 'anon', true);
  raise notice 'ok  anon booking: email finds the customer (fills blanks only), email required, new email = new customer, list price, Friday/past/invalid/full rejected, durations + 1 hour gap + crews decide free times';
end $$;
rollback;

-- closed days and slots
begin;
do $$
declare d date := t.not_friday(public.mv_today() + 17); d2 date := t.not_friday(t.not_friday(public.mv_today() + 17) + 1); fri date := t.next_friday(public.mv_today() + 2); n int;
begin
  insert into public.blocks (date, slot, note) values (d, '', 'Holiday'), (d2, '14:00', 'Training'), (fri, '', 'Closed');
  if public.slot_problem(d, '09:00') <> 'closed' or public.slot_problem(d, '16:00') <> 'closed' then raise exception 'FAIL: closed day'; end if;
  if public.slot_problem(d2, '14:00') <> 'closed' or public.slot_problem(d2, '09:00') <> '' then raise exception 'FAIL: closed slot'; end if;
  if public.slot_problem(fri, '09:00') <> 'friday' or public.slot_problem(fri, '19:00') <> 'friday' then raise exception 'FAIL: closed on Fridays, and friday comes before closed'; end if;
  -- closed comes before full
  for n in 1..4 loop
    insert into public.bookings (customer_id, service, option, price, date, slot, area, address, status)
    values ('C10' || n, 'home', '1br', 450, d2, '16:00', 'male', 'x', 'confirmed');
  end loop;
  if public.slot_problem(d2, '16:00') <> 'full' then raise exception 'FAIL: full'; end if;
  insert into public.blocks (date, slot) values (d2, '16:00');
  if public.slot_problem(d2, '16:00') <> 'closed' then raise exception 'FAIL: closed before full'; end if;
  perform set_config('t.d', d::text, true); perform set_config('t.d2', d2::text, true);
end $$;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
declare d date := current_setting('t.d')::date; d2 date := current_setting('t.d2')::date;
begin
  perform t.expect_code(format($q$select t.web(%L, '09:00')$q$, d), 'closed');
  perform t.expect_code(format($q$select t.web(%L, '14:00')$q$, d2), 'closed');
  perform t.web(d2, '11:00');
  raise notice 'ok  blocks: slot_problem says closed for a closed day or slot (after friday, before full), website bookings refused';
end $$;
rollback;

begin;
-- the demo customer's next visit, looked up before dropping to anon
select set_config('t.demo_up', (select id from public.bookings where customer_id = 'C100' and date > public.mv_today() order by date limit 1), true);
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
declare j json; v_id text := current_setting('t.demo_up');
begin
  j := public.track_booking(lower(v_id), '+960 7771234');
  if j is null or j->'booking'->>'customerId' <> 'C100' or j->'customer'->>'name' <> 'Aishath Shifa' then raise exception 'FAIL: track with right phone %', j; end if;
  j := public.track_booking(v_id, ' AISHATH@example.com');
  if j is null or j->'booking'->>'id' <> v_id then raise exception 'FAIL: track with right email %', j; end if;
  if public.track_booking(v_id, '7459789') is not null then raise exception 'FAIL: track with wrong phone shows a booking'; end if;
  if public.track_booking(v_id, 'hassan.hameed@example.com') is not null then raise exception 'FAIL: track with wrong email shows a booking'; end if;
  if public.track_booking(v_id, '') is not null or public.track_booking(v_id, null) is not null then raise exception 'FAIL: track with no contact'; end if;
  if public.track_booking(v_id, '1234') is not null then raise exception 'FAIL: track with a short number'; end if;
  if public.track_booking('CF-9999', '7771234') is not null then raise exception 'FAIL: track unknown id'; end if;
  if public.track_booking(v_id, '7771234')->'booking'->>'notes' <> '' or public.track_booking(v_id, '7771234')->'booking'->>'team' <> '' then raise exception 'FAIL: tracking shows staff notes or the crew'; end if;
  perform t.expect_denied($q$insert into storage.objects (bucket_id, name) values ('slips', 'pending/slip-1.jpg')$q$);
  if (select count(*) from storage.objects) <> 0 then raise exception 'FAIL: anon can list slips'; end if;
  raise notice 'ok  tracking needs the matching phone or email and shows no notes or crew; slips need a login';
end $$;
rollback;

-- ===================================================================== customer
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000c100","email":"aishath@example.com"}', true);
do $$
declare j json; n int; v_up text; v_done text; v_other text; d date; c int;
begin
  -- first sign in: the confirmed email links the login to C100
  j := public.my_customer();
  if j is null or j->>'id' <> 'C100' or j->>'email' <> 'aishath@example.com' or j->>'contact' <> '' then raise exception 'FAIL: my_customer %', j; end if;
  perform set_config('role', 'postgres', true);
  if (select user_id from public.customers where id = 'C100') <> '00000000-0000-0000-0000-00000000c100' then raise exception 'FAIL: not linked'; end if;
  update public.customers set notes = 'staff only' where id = 'C100';
  update public.bookings set notes = 'staff only', team = 'A' where customer_id = 'C100';
  select count(*) into c from public.bookings where customer_id = 'C100';
  perform set_config('role', 'authenticated', true);
  -- the tables stay closed: crew and staff notes live there
  select (select count(*) from public.customers) + (select count(*) from public.bookings) + (select count(*) from public.payments) into n;
  if n <> 0 then raise exception 'FAIL: customer reads % rows straight from the tables', n; end if;
  j := public.my_bookings();
  if json_array_length(j) <> c or c < 5 then raise exception 'FAIL: my_bookings gives % of %', json_array_length(j), c; end if;
  if exists (select 1 from json_array_elements(j) x where x->>'customerId' <> 'C100' or x->>'team' <> '' or x->>'notes' <> '') then raise exception 'FAIL: my_bookings shows other bookings, crew or notes'; end if;
  if (select sum(json_array_length(x->'payments')) from json_array_elements(j) x) < 4 then raise exception 'FAIL: my_bookings without payments'; end if;
  if public.my_customer()->>'notes' <> '' then raise exception 'FAIL: customer reads staff notes'; end if;
  if public.is_staff() then raise exception 'FAIL: customer is staff'; end if;

  j := public.update_my_details('Aishath S.', 'hulhumale', '');
  if j->>'name' <> 'Aishath S.' or j->>'area' <> 'hulhumale' or j->>'address' <> 'Hiya Tower 7, Flat 12-04' or j->>'phone' <> '7771234' then raise exception 'FAIL: update_my_details %', j; end if;
  j := public.update_my_details(p_phone => '+960 765-4321', p_contact => ' Ali ');
  if j->>'phone' <> '7654321' or j->>'contact' <> 'Ali' or j->>'name' <> 'Aishath S.' then raise exception 'FAIL: update_my_details phone/contact %', j; end if;
  j := public.update_my_details(p_contact => '');
  if j->>'contact' <> '' or j->>'phone' <> '7654321' then raise exception 'FAIL: clear contact %', j; end if;
  perform t.expect_code($q$select public.update_my_details(p_phone => '12345')$q$, 'invalid');
end $$;
-- (register_me for someone who already is a customer just returns them)
do $$
declare j json;
begin
  j := public.register_me('Other Name', '7000001');
  if j->>'id' <> 'C100' or j->>'name' = 'Other Name' then raise exception 'FAIL: register_me for an existing customer %', j; end if;
end $$;
do $$
declare j json; n int; v_up text; v_done text; v_other text; d date := t.not_friday(public.mv_today() + 20); c int;
begin
  perform set_config('role', 'postgres', true);
  select id into v_up from public.bookings where customer_id = 'C100' and date > public.mv_today() and status = 'confirmed' order by date limit 1;
  select id into v_done from public.bookings where customer_id = 'C100' and status = 'done' limit 1;
  perform set_config('role', 'authenticated', true);
  -- direct writes are blocked
  update public.bookings set price = 1 where id = v_up; get diagnostics c = row_count;
  if c <> 0 then raise exception 'FAIL: customer updated a booking directly'; end if;
  perform t.expect_denied(format($q$insert into public.payments (booking_id, amt, method) values (%L, 1, 'cash')$q$, v_done));

  -- signed in, a booking goes to my own row whatever email is typed (and none is needed)
  j := t.web(d, '14:00', 'someone.else@example.org', '9999999', 'Somebody');
  if j->>'customerId' <> 'C100' then raise exception 'FAIL: signed-in booking went to %', j->>'customerId'; end if;
  j := t.web(d, '14:00', null);
  if j->>'customerId' <> 'C100' then raise exception 'FAIL: signed-in booking without email went to %', j->>'customerId'; end if;
  j := t.web(d, '14:00', 'garbage');
  if j->>'customerId' <> 'C100' then raise exception 'FAIL: signed-in booking with a bad email'; end if;
  perform set_config('role', 'postgres', true);
  if exists (select 1 from public.customers where email = 'someone.else@example.org') then raise exception 'FAIL: signed-in booking made a customer'; end if;
  if (select email || '|' || name from public.customers where id = 'C100') <> 'aishath@example.com|Aishath S.' then raise exception 'FAIL: signed-in booking changed C100'; end if;
  perform set_config('role', 'authenticated', true);

  -- a slip for my own booking: upload to pending/, then attach
  insert into storage.objects (bucket_id, name, owner) values ('slips', 'pending/0b6f-slip.png', auth.uid());
  j := public.attach_my_slip(lower(v_up), 'pending/0b6f-slip.png');
  perform set_config('role', 'postgres', true);
  if not (j->>'slip')::boolean or (select notes from public.bookings where id = v_up) not like '%Slip uploaded online ' || to_char(public.mv_today(), 'FMDD Mon') || '.' then raise exception 'FAIL: attach_my_slip %', j; end if;
  perform set_config('role', 'authenticated', true);
  perform t.expect_code(format($q$select public.attach_my_slip(%L, 'other/x.png')$q$, v_up), 'invalid');
  perform t.expect_code(format($q$select public.attach_my_slip(%L, 'pending/not-uploaded.png')$q$, v_up), 'invalid');
  perform t.expect_code($q$select public.attach_my_slip('CF-9999', 'pending/0b6f-slip.png')$q$, 'not_found');
  -- someone else's upload, or a slip already on a booking, cannot be used
  perform set_config('role', 'postgres', true);
  insert into storage.objects (bucket_id, name, owner) values ('slips', 'pending/0b6f-theirs.png', '00000000-0000-0000-0000-00000000c101');
  perform set_config('role', 'authenticated', true);
  perform t.expect_code(format($q$select public.attach_my_slip(%L, 'pending/0b6f-theirs.png')$q$, v_up), 'invalid');
  perform t.expect_code(format($q$select public.create_booking(p_phone => '7771234', p_name => 'A', p_area => 'male', p_address => 'x', p_service => 'home', p_option => '1br', p_date => %L, p_slot => '16:00', p_method => 'transfer', p_slip_path => 'pending/0b6f-theirs.png')$q$, d), 'invalid');
  perform t.expect_code(format($q$select public.create_booking(p_phone => '7771234', p_name => 'A', p_area => 'male', p_address => 'x', p_service => 'home', p_option => '1br', p_date => %L, p_slot => '16:00', p_method => 'transfer', p_slip_path => 'pending/0b6f-slip.png')$q$, d), 'invalid');
  insert into storage.objects (bucket_id, name, owner) values ('slips', 'pending/0b6f-new.png', auth.uid());
  -- three requests are waiting (the t.web ones above): a fourth goes through the office, until one is cancelled
  perform t.expect_code(format($q$select public.create_booking(p_phone => '7771234', p_name => 'A', p_area => 'male', p_address => 'x', p_service => 'home', p_option => '1br', p_date => %L, p_slot => '16:00', p_method => 'transfer', p_slip_path => 'pending/0b6f-new.png')$q$, d), 'too_many');
  perform public.cancel_my_booking((select x->>'id' from json_array_elements(public.my_bookings()) x where x->>'status' = 'booked' limit 1));
  j := public.create_booking(p_phone => '7771234', p_name => 'A', p_area => 'male', p_address => 'x', p_service => 'home', p_option => '1br', p_date => d, p_slot => '16:00', p_method => 'transfer', p_slip_path => 'pending/0b6f-new.png');
  if not (j->>'slip')::boolean then raise exception 'FAIL: booking with my own slip %', j; end if;

  -- move to a free weekday slot, then cancel
  j := public.move_my_booking(v_up, d, '09:00');
  if j->>'date' <> to_char(d, 'YYYY-MM-DD') or j->>'slot' <> '09:00' or j->>'status' <> 'confirmed' then raise exception 'FAIL: a paid visit must stay confirmed when it moves %', j; end if;
  perform set_config('role', 'postgres', true);
  if (select team from public.bookings where id = v_up) is not null then raise exception 'FAIL: move kept a crew that may be busy'; end if;
  perform set_config('role', 'authenticated', true);
  perform t.expect_code(format('select public.move_my_booking(%L, %L, %L)', v_up, t.not_friday(public.mv_today() + 200), '14:00'), 'past');
  perform t.expect_code(format('select public.move_my_booking(%L, %L, %L)', v_up, t.next_friday(public.mv_today() + 2), '09:00'), 'friday');
  perform t.expect_code(format('select public.move_my_booking(%L, %L, %L)', v_up, public.mv_today(), '14:00'), 'past');
  perform set_config('role', 'postgres', true);
  insert into public.blocks (date, slot) values (d + 1, '');
  perform set_config('role', 'authenticated', true);
  perform t.expect_code(format('select public.move_my_booking(%L, %L, %L)', v_up, d + 1, '14:00'), 'closed');
  perform t.expect_code(format($q$select public.set_block(%L, '', true, 'mine')$q$, d), 'not_found');
  j := public.cancel_my_booking(v_up);
  perform set_config('role', 'postgres', true);
  if j->>'status' <> 'cancelled' or j->>'team' <> '' or (select notes from public.bookings where id = v_up) not like '%Cancelled by customer online.' then raise exception 'FAIL: cancel %', j; end if;
  perform set_config('role', 'authenticated', true);
  perform t.expect_code(format('select public.cancel_my_booking(%L)', v_up), 'not_changeable');
  perform t.expect_code(format('select public.cancel_my_booking(%L)', v_done), 'not_changeable');
  perform t.expect_code(format('select public.move_my_booking(%L, %L, %L)', v_done, d, '14:00'), 'not_changeable');

  perform set_config('role', 'postgres', true);
  select id into v_other from public.bookings where customer_id <> 'C100' and date > public.mv_today() and status in ('booked', 'confirmed') limit 1;
  insert into storage.objects (bucket_id, name) values ('slips', 'pending/other.png');
  perform set_config('role', 'authenticated', true);
  perform t.expect_code(format('select public.cancel_my_booking(%L)', v_other), 'not_found');
  perform t.expect_code(format('select public.move_my_booking(%L, %L, %L)', v_other, d, '14:00'), 'not_found');
  perform t.expect_code(format($q$select public.attach_my_slip(%L, 'pending/other.png')$q$, v_other), 'not_found');
  perform t.expect_code($q$select public.set_prices('{}')$q$, 'not_found');
  perform t.expect_code($q$select public.add_payment('CF-1001', 10, 'cash')$q$, 'not_found');
  perform t.expect_denied('select public.booking_notice(''CF-1001'')');
  raise notice 'ok  customer: email links on first sign in, own rows only, details (phone, contact), own bookings whatever email, slips on own bookings, move/cancel, closed refused';
end $$;
rollback;

begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000c100","email":"aishath@example.com"}', true);
do $$
declare v_up text; d date; n int;
begin
  -- capacity on move counts other jobs, not the one being moved
  perform public.my_customer();
  d := t.not_friday(public.mv_today() + 22);
  perform set_config('role', 'postgres', true);
  select id into v_up from public.bookings where customer_id = 'C100' and date > public.mv_today() and status in ('booked', 'confirmed') order by date limit 1;
  for n in 1..4 loop
    insert into public.bookings (customer_id, service, option, price, date, slot, area, address, status)
    values ('C10' || n, 'home', '1br', 450, d, '14:00', 'male', 'x', 'confirmed');
  end loop;
  perform set_config('role', 'authenticated', true);
  perform t.expect_code(format('select public.move_my_booking(%L, %L, %L)', v_up, d, '14:00'), 'full');
  -- the 14:00 jobs keep their crews until 18:00 (3 hours and the 1 hour gap)
  perform t.expect_code(format('select public.move_my_booking(%L, %L, %L)', v_up, d, '16:00'), 'full');
  perform public.move_my_booking(v_up, d, '19:00');
  perform public.move_my_booking(v_up, d, '19:00');  -- same slot again is fine
  raise notice 'ok  customer move respects capacity and ignores itself';
end $$;
rollback;

-- signed in, not a customer
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000aa","email":"nobody@example.org"}', true);
do $$
declare n int;
begin
  if public.my_customer() is not null then raise exception 'FAIL: unknown email got a customer'; end if;
  select count(*) into n from public.bookings; if n <> 0 then raise exception 'FAIL: stranger sees % bookings', n; end if;
  perform t.expect_code($q$select public.update_my_details('X')$q$, 'no_customer');
  perform t.expect_code($q$select public.attach_my_slip('CF-1001', 'pending/x.png')$q$, 'not_found');
  -- a claim that is not the account's own email links nothing
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000aa","email":"aishath@example.com"}', true);
  if public.my_customer() is not null then raise exception 'FAIL: jwt email that is not the user email linked'; end if;
  raise notice 'ok  signed in with no customer: sees nothing; a mismatched email claim links nothing';
end $$;
rollback;

-- an email that is not confirmed yet never links
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000bb","email":"aminath.nashid@example.com"}', true);
do $$
begin
  if public.my_customer() is not null then raise exception 'FAIL: unconfirmed email linked'; end if;
  perform t.expect_code($q$select public.register_me('Aminath', '7000002')$q$, 'no_customer');
  perform set_config('role', 'postgres', true);
  if (select user_id from public.customers where id = 'C102') is not null then raise exception 'FAIL: C102 linked'; end if;
  raise notice 'ok  unconfirmed email: no link, cannot register';
end $$;
rollback;

-- first sign in of a new email: register_me
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000cc","email":"New.Person@Example.org"}', true);
do $$
declare j json; v_id text; n int;
begin
  if public.my_customer() is not null then raise exception 'FAIL: new email has a customer'; end if;
  perform t.expect_code($q$select public.register_me(' ', '7000003')$q$, 'invalid');
  perform t.expect_code($q$select public.register_me('New Person', '12345')$q$, 'invalid');
  perform t.expect_code($q$select public.register_me('New Person', '7000003', 'atlantis')$q$, 'invalid');
  j := public.register_me('New Person', '+960 912 3456', 'male', 'M. New Place', true, 'Mariyam');
  v_id := j->>'id';
  if j->>'email' <> 'new.person@example.org' or j->>'phone' <> '9123456' or j->>'area' <> 'male' or not (j->>'business')::boolean or j->>'contact' <> 'Mariyam' then
    raise exception 'FAIL: register_me %', j; end if;
  if public.my_customer()->>'id' <> v_id then raise exception 'FAIL: my_customer after register'; end if;
  if public.register_me('Again', '7000004')->>'id' <> v_id then raise exception 'FAIL: register twice'; end if;
  perform set_config('role', 'postgres', true);
  select count(*) into n from public.customers where user_id = '00000000-0000-0000-0000-0000000000cc'; if n <> 1 then raise exception 'FAIL: % customers for one login', n; end if;
  perform set_config('role', 'authenticated', true);
  select count(*) into n from public.customers; if n <> 0 then raise exception 'FAIL: reads % customers from the table', n; end if;
  j := public.register_me('Defaults', '7000005');
  if j->>'name' <> 'New Person' then raise exception 'FAIL: register_me changed details'; end if;
  raise notice 'ok  register_me: validates, creates the customer with the login email, links it, never twice';
end $$;
rollback;

begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000dd","email":"ahmed.areef@example.com"}', true);
do $$
declare j json;
begin
  -- an email that already has an (unlinked) customer: register_me links and returns it as it is
  j := public.register_me('Somebody Else', '7000006', 'male', 'M. x');
  if j->>'id' <> 'C103' or j->>'name' <> 'Ahmed Areef' or j->>'phone' <> '9833415' then raise exception 'FAIL: register_me existing email %', j; end if;
  perform set_config('role', 'postgres', true);
  if (select user_id from public.customers where id = 'C103') <> '00000000-0000-0000-0000-0000000000dd' then raise exception 'FAIL: C103 not linked'; end if;
  raise notice 'ok  register_me on an email that already books with us links that customer, unchanged';
end $$;
rollback;

-- ===================================================================== staff
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000057a","email":"office@example.com"}', true);
do $$
declare n int; j json; v_b text; v_due int; d date := t.not_friday(public.mv_today() + 12);
begin
  if not public.is_staff() then raise exception 'FAIL: staff not staff'; end if;
  select count(*) into n from public.customers; if n < 62 then raise exception 'FAIL: staff sees % customers', n; end if;
  select count(*) into n from public.bookings; if n < 300 then raise exception 'FAIL: staff sees % bookings', n; end if;
  select count(*) into n from public.payments; if n < 240 then raise exception 'FAIL: staff sees % payments', n; end if;

  -- record payments: clamps to what is left, remembers the method
  select b.id, b.price - coalesce((select sum(amt) from public.payments p where p.booking_id = b.id), 0)
    into v_b, v_due from public.bookings b
    where b.status = 'booked' and b.price > coalesce((select sum(amt) from public.payments p where p.booking_id = b.id), 0) limit 1;
  j := public.add_payment(v_b, 100, 'transfer');
  if (j->'payments'->-1->>'amt')::int <> 100 or j->>'method' <> 'transfer' or j->>'status' <> 'booked' then raise exception 'FAIL: add_payment %', j; end if;
  j := public.add_payment(v_b, 999999, 'cash');
  if j->>'status' <> 'confirmed' then raise exception 'FAIL: paid in full must confirm the request %', j; end if;
  if (select sum(amt) from public.payments where booking_id = v_b) <> (j->>'price')::int then raise exception 'FAIL: add_payment did not clamp'; end if;
  perform t.expect_code(format('select public.add_payment(%L, 10, %L)', v_b, 'cash'), 'invalid');
  -- payments only go in through add_payment
  perform t.expect_denied(format($q$insert into public.payments (booking_id, amt, method) values (%L, 1, 'cash')$q$, v_b));
  -- and the table itself refuses an overpayment
  perform set_config('role', 'postgres', true);
  begin insert into public.payments (booking_id, amt, method) values (v_b, 1, 'cash'); raise exception 'FAIL: overpay allowed';
  exception when others then if sqlerrm <> 'cf:invalid' then raise; end if; end;
  perform set_config('role', 'authenticated', true);

  -- staff edits a booking; cancelling clears the team
  update public.bookings set status = 'cancelled' where id = (select id from public.bookings where status = 'confirmed' and team is not null limit 1) returning id into v_b;
  if (select team from public.bookings where id = v_b) is not null then raise exception 'FAIL: cancelled booking kept its team'; end if;

  -- phone / walk-in booking: today allowed, own price, team means confirmed, no email needed
  j := public.create_booking('7999999', 'Walk In', 'male', 'M. Shop', 'office', 'o1', '{}', public.mv_today(), '09:00', 'cash', '', null, true, 0, 'B', 'walkin', true);
  if j->>'status' <> 'confirmed' or j->>'team' <> 'B' or (j->>'price')::int <> 0 or j->>'source' <> 'walkin' then raise exception 'FAIL: staff booking %', j; end if;
  if (select business::text || '|' || coalesce(email, '-') from public.customers where id = j->>'customerId') <> 'true|-' then raise exception 'FAIL: business flag / email'; end if;
  -- by phone (no email): finds the customer and may update the saved details
  j := public.create_booking('7771234', 'Aishath Shifa Ali', 'hulhumale', 'Lot 10500, Nirolhu Magu', 'home', '1br', '{}', public.mv_today() + 2, '14:00', 'cash', '', null, true, null, null, 'phone');
  if j->>'customerId' <> 'C100' or (select name || '|' || area || '|' || address from public.customers where id = 'C100') <> 'Aishath Shifa Ali|hulhumale|Lot 10500, Nirolhu Magu' then
    raise exception 'FAIL: staff booking by phone did not update C100'; end if;
  -- by email first: the email wins over the phone, and the phone is updated
  j := public.create_booking(p_phone => '7771234', p_name => 'Aminath Nashid', p_area => 'male', p_address => 'M. New Flat', p_service => 'home', p_option => '1br',
    p_date => public.mv_today() + 2, p_slot => '14:00', p_by_staff => true, p_email => 'AMINATH.NASHID@example.com', p_contact => 'Hawwa');
  if j->>'customerId' <> 'C102' or (select phone || '|' || address || '|' || contact from public.customers where id = 'C102') <> '7771234|M. New Flat|Hawwa' then
    raise exception 'FAIL: staff booking by email %', (select row(phone, address, contact) from public.customers where id = 'C102'); end if;
  -- a new email on a known customer found by phone is filled in
  j := public.create_booking(p_phone => '7459789', p_name => 'Hassan Hameed', p_area => 'male', p_address => 'M. x', p_service => 'home', p_option => '1br',
    p_date => public.mv_today() + 2, p_slot => '16:00', p_by_staff => true, p_email => 'new.hassan@example.org');
  if j->>'customerId' <> 'C101' then raise exception 'FAIL: staff booking by phone with a new email went to %', j->>'customerId'; end if;
  if (select email from public.customers where id = 'C101') <> 'hassan.hameed@example.com' then raise exception 'FAIL: staff booking replaced an email'; end if;
  -- a different person on the same phone gets their own row; the first one is not renamed
  j := public.create_booking(p_phone => '7459789', p_name => 'Ali Hameed', p_area => 'male', p_address => 'M. y', p_service => 'home', p_option => '1br',
    p_date => public.mv_today() + 2, p_slot => '16:00', p_by_staff => true, p_email => 'ali.hameed@example.org');
  if j->>'customerId' = 'C101' or (select name from public.customers where id = 'C101') <> 'Hassan Hameed' or (select email from public.customers where id = j->>'customerId') <> 'ali.hameed@example.org' then
    raise exception 'FAIL: a shared phone renamed C101 %', j; end if;
  -- no email typed: the name picks the right person on a shared phone
  j := public.create_booking('7459789', 'ali hameed', 'male', 'M. y', 'home', '1br', '{}', public.mv_today() + 3, '16:00', 'cash', '', null, true);
  if j->>'customerId' = 'C101' then raise exception 'FAIL: shared phone without email went to C101'; end if;
  perform t.expect_code($q$select public.create_booking(p_phone => '7999998', p_name => 'X', p_area => 'male', p_address => 'x', p_service => 'home', p_option => '1br', p_date => public.mv_today() + 2, p_slot => '09:00', p_by_staff => true, p_email => 'bad@')$q$, 'invalid');
  j := public.create_booking('7999998', 'Caller', 'male', 'M. x', 'home', '1br', '{}', public.mv_today() + 2, '09:00', 'cash', '', null, true, null, '', 'phone');
  if j->>'status' <> 'booked' or (j->>'price')::int <> 450 then raise exception 'FAIL: staff booking without team %', j; end if;

  -- closed days: staff can still book, and open or close days and slots
  j := public.set_block(d, '', true, ' Eid ');
  if not exists (select 1 from json_array_elements(j) x where x->>'date' = to_char(d, 'YYYY-MM-DD') and x->>'slot' = '' and x->>'note' = 'Eid') then raise exception 'FAIL: set_block close %', j; end if;
  perform set_config('role', 'postgres', true);
  if public.slot_problem(d, '11:00') <> 'closed' then raise exception 'FAIL: set_block day not closed'; end if;
  perform set_config('role', 'authenticated', true);
  j := public.create_booking('7999997', 'Staff Booked', 'male', 'M. x', 'home', '1br', '{}', d, '11:00', 'cash', '', null, true);
  if j->>'customerId' is null then raise exception 'FAIL: staff booking on a closed day'; end if;
  j := public.set_block(d, '', true, 'Eid holiday');   -- closing again replaces the note
  if json_array_length(j) <> (select count(*) from public.blocks) or (select note from public.blocks where date = d and slot = '') <> 'Eid holiday' then raise exception 'FAIL: set_block twice'; end if;
  perform public.set_block(d, '16:00', true, '');
  j := public.set_block(d, '', false, '');
  if exists (select 1 from public.blocks where date = d and slot = '') or not exists (select 1 from public.blocks where date = d and slot = '16:00') then raise exception 'FAIL: reopen day'; end if;
  perform t.expect_code(format($q$select public.set_block(%L, '08:00', true, '')$q$, d), 'invalid'); -- not a window
  perform t.expect_code($q$select public.set_block(null, '', true, '')$q$, 'invalid');
  perform t.expect_denied($q$insert into public.blocks (date, slot) values (current_date + 50, '')$q$);

  -- prices: replace all at once, ignore junk
  perform public.set_prices('{"home":{"1br":500,"2br":0,"zz":9},"deep":{"3br":1500.4},"nope":{"x":1}}');
  select count(*) into n from public.price_overrides; if n <> 3 or (select price from public.price_overrides where service_id = 'home' and option_id = '2br') <> 0 then raise exception 'FAIL: set_prices kept % rows, or lost the 0 (ask for a price)', n; end if;
  if (select price from public.price_overrides where service_id = 'deep') <> 1500 then raise exception 'FAIL: rounding'; end if;
  perform public.set_prices(null);
  select count(*) into n from public.price_overrides; if n <> 0 then raise exception 'FAIL: reset prices'; end if;

  -- catalogue edits and customer edits: phones may repeat, emails may not, emails are lowercase
  update public.teams set lead = 'Hassan M' where id = 'A';
  insert into public.customers (name, phone, area) values ('Added By Staff', '7123123', 'male');
  insert into public.customers (name, phone, email) values ('Same Phone', '7459789', 'same.phone@example.org');
  begin insert into public.customers (name, phone, email) values ('Dup', '7000007', 'aishath@example.com'); raise exception 'FAIL: duplicate email';
  exception when unique_violation then null; end;
  begin insert into public.customers (name, phone, email) values ('Caps', '7000008', 'Caps@Example.org'); raise exception 'FAIL: uppercase email';
  exception when check_violation then null; end;
  begin insert into public.customers (name, phone, email) values ('Bad', '7000009', 'not-an-email'); raise exception 'FAIL: bad email';
  exception when check_violation then null; end;
  insert into storage.objects (bucket_id, name) values ('slips', 'pending/s.jpg');
  select count(*) into n from storage.objects; if n <> 1 then raise exception 'FAIL: staff cannot read slips'; end if;
  raise notice 'ok  staff: sees everything, payments via add_payment, books by email then phone (may update), closes and reopens days and slots, prices, emails unique';
end $$;
rollback;

begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000c101","email":"hassan.hameed@example.com"}', true);
do $$
declare n int;
begin
  update public.teams set lead = 'x' where id = 'A'; get diagnostics n = row_count; if n <> 0 then raise exception 'FAIL: customer edited a team'; end if;
  perform t.expect_denied($q$insert into public.price_overrides values ('home', '1br', 1)$q$);
  if public.my_customer()->>'id' <> 'C101' then raise exception 'FAIL: C101 link'; end if;
  if exists (select 1 from json_array_elements(public.my_bookings()) x where x->>'customerId' <> 'C101') then raise exception 'FAIL: C101 sees other bookings'; end if;
  select count(*) into n from public.customers; if n <> 0 then raise exception 'FAIL: C101 reads % customers', n; end if;
  raise notice 'ok  a second customer is linked to their own row only and cannot edit the catalogue';
end $$;
rollback;

-- ===================================================================== email notices
begin;
do $$
declare d date := t.not_friday(public.mv_today() + 16); v_id text; c net.calls;
begin
  -- no settings: bookings go through and nothing is sent
  perform set_config('role', 'anon', true);
  v_id := t.web(d, '09:00')->>'id';
  perform set_config('role', 'postgres', true);
  if (select count(*) from net.calls) <> 0 then raise exception 'FAIL: sent without settings'; end if;
  insert into private.app_settings values ('notify_url', 'https://ref.supabase.co/functions/v1/notify');
  perform set_config('role', 'anon', true);
  perform t.web(d, '09:00');
  perform set_config('role', 'postgres', true);
  if (select count(*) from net.calls) <> 0 then raise exception 'FAIL: sent without a secret'; end if;

  -- with both: created, then confirmed / cancelled / done, nothing for other changes
  insert into private.app_settings values ('notify_secret', 's3cret');
  perform set_config('role', 'anon', true);
  v_id := t.web(d, '09:00')->>'id';
  perform set_config('role', 'postgres', true);
  select * into c from net.calls order by id desc limit 1;
  if c.url <> 'https://ref.supabase.co/functions/v1/notify' or c.body <> jsonb_build_object('booking_id', v_id, 'event', 'created')
     or c.headers->>'x-notify-secret' <> 's3cret' then raise exception 'FAIL: created call %', row_to_json(c); end if;
  -- staff change the status directly (as authenticated, through RLS)
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000057a","email":"office@example.com"}', true);
  update public.bookings set status = 'confirmed', team = 'A' where id = v_id;
  update public.bookings set notes = 'gate code 12' where id = v_id;
  update public.bookings set status = 'confirmed' where id = v_id;
  update public.bookings set status = 'onway' where id = v_id;
  update public.bookings set status = 'done' where id = v_id;
  update public.bookings set status = 'cancelled' where id = v_id;
  perform set_config('role', 'postgres', true);
  if (select string_agg(body->>'event', ',' order by id) from net.calls) <> 'created,confirmed,done,cancelled' then
    raise exception 'FAIL: events %', (select string_agg(body->>'event', ',' order by id) from net.calls); end if;

  -- what the function reads: only the service role may
  perform set_config('role', 'service_role', true);
  if (public.booking_notice(v_id)->'customer'->>'email') <> 'guest@example.org' or (public.booking_notice(v_id)->>'service') <> 'Home cleaning'
     or (public.booking_notice(v_id)->>'due')::int <> 0 or (public.booking_notice(v_id)->>'price')::int <> 450 or (public.booking_notice(v_id)->'office'->>'phone') <> '7800016' then
    raise exception 'FAIL: booking_notice %', public.booking_notice(v_id); end if;
  perform t.expect_denied('select * from private.app_settings');
  perform set_config('role', 'postgres', true);

  -- a broken endpoint never fails the booking; a session can switch notices off
  update private.app_settings set value = 'https://fail.invalid/notify' where key = 'notify_url';
  perform set_config('role', 'anon', true);
  perform t.web(d, '14:00');
  perform set_config('role', 'postgres', true);
  update private.app_settings set value = 'https://ref.supabase.co/functions/v1/notify' where key = 'notify_url';
  perform set_config('cf.skip_notify', 'on', true);
  perform set_config('role', 'anon', true);
  perform t.web(d, '14:00');
  perform set_config('role', 'postgres', true);
  if (select count(*) from net.calls) <> 4 then raise exception 'FAIL: % calls after the failing and the skipped booking', (select count(*) from net.calls); end if;
  raise notice 'ok  notices: created/confirmed/cancelled/done only, need both settings, never fail a booking, booking_notice for the service role only';
end $$;
rollback;

\echo rls_and_rpc.sql: all checks passed
