\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000f001', 'books.staff@example.org', now()), ('00000000-0000-0000-0000-00000000f002', 'aishath@example.com', now()) on conflict do nothing;
insert into public.staff (user_id, name) values ('00000000-0000-0000-0000-00000000f001', 'Books');
do $$ begin
  if public.account_check('nobody@example.org', '', '') <> 'new' then raise exception 'FAIL new'; end if;
  if public.account_check('hassan.hameed@example.com', '', '') not in ('prove', 'exists') then raise exception 'FAIL prove'; end if;
  if public.account_check('AISHATH@example.com', '', '') <> 'exists' then raise exception 'FAIL exists'; end if;
  if (select public.account_check(c.email, b.id, c.phone) from public.customers c join public.bookings b on b.customer_id = c.id
      where c.user_id is null and not exists (select 1 from auth.users u where u.email = c.email) limit 1) <> 'owner' then raise exception 'FAIL owner'; end if;
end $$;
-- a guest cannot book onto an email that has a login
set local role anon; select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$ begin
  perform public.create_booking(p_phone => '7771234', p_name => 'X', p_area => 'male', p_address => 'x', p_service => 'home', p_option => '1br', p_date => public.mv_today() + 14, p_slot => '14:00', p_email => 'aishath@example.com');
  raise exception 'FAIL guest booked onto an account';
exception when others then if sqlerrm not like 'cf:sign_in%' then raise; end if; end $$;
do $$ declare n int; begin
  begin select count(*) into n from public.teams; raise exception 'FAIL anon reads crews'; exception when insufficient_privilege then null; end;
  begin perform * from public.slot_counts(public.mv_today(), public.mv_today()); raise exception 'FAIL anon counts jobs'; exception when insufficient_privilege then null; end;
  perform * from public.slot_full(public.mv_today(), public.mv_today() + 30); perform * from public.schedule_tick;
  begin update public.schedule_tick set at = now(); raise exception 'FAIL anon writes tick'; exception when insufficient_privilege then null; end;
  begin select count(*) into n from public.expenses; raise exception 'FAIL anon reads expenses'; exception when insufficient_privilege then null; end;
  begin select count(*) into n from public.documents; raise exception 'FAIL anon reads documents'; exception when insufficient_privilege then null; end;
  begin perform public.account_check('a@b.co', '', ''); raise exception 'FAIL anon runs account_check'; exception when insufficient_privilege then null; end;
end $$;
reset role;
-- the seed gives C100 many open requests, all made "now": clear them so the 3 waiting / 6 a day caps do not apply here (hardening.sql tests those)
update public.bookings set status = 'cancelled', created_at = now() - interval '2 days' where customer_id = 'C100' and status = 'booked';
update public.bookings set created_at = now() - interval '2 days' where customer_id = 'C100';
-- free times for a 3 hour job (durations and the 1 hour gap decide what is free; 20261203140000_durations.sql)
create temp table bfree as select row_number() over (order by dd, s) as n, dd::date as d, s from generate_series(public.mv_today() + 2, public.mv_today() + 28, interval '1 day') dd,
  unnest((select slots from public.settings)) s where public.slot_problem(dd::date, s, null, 180) = '';
grant select on bfree to authenticated;
set local role authenticated; select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000f002","email":"aishath@example.com"}', true);
do $$ declare j json; v_d date; v_s text; v_d2 date; v_s2 text; begin
  select d, s into v_d, v_s from bfree order by n limit 1;
  select d, s into v_d2, v_s2 from bfree where d <> v_d order by n limit 1;
  j := public.create_booking(p_phone => '7771234', p_name => 'X', p_area => 'male', p_address => 'x', p_service => 'deep', p_option => '1br', p_date => v_d, p_slot => v_s, p_email => 'aishath@example.com');
  if j->>'customerId' <> 'C100' then raise exception 'FAIL own booking'; end if;
  begin perform public.create_booking(p_phone => '7771234', p_name => 'X', p_area => 'male', p_address => 'x', p_service => 'home', p_option => '1br', p_date => v_d2, p_slot => v_s2, p_email => 'aishath@example.com'); raise exception 'FAIL booked an unpriced clean'; exception when others then if sqlerrm not like 'cf:invalid%' then raise; end if; end;
  begin perform public.create_booking(p_phone => '7771234', p_name => 'X', p_area => 'male', p_address => 'x', p_service => 'office', p_option => 'o3', p_date => v_d2, p_slot => v_s2, p_email => 'aishath@example.com'); raise exception 'FAIL booked an old size'; exception when others then if sqlerrm not like 'cf:invalid%' then raise; end if; end;
end $$;
do $$ begin
  if (select count(*) from public.expenses) + (select count(*) from public.documents) <> 0 then raise exception 'FAIL customer reads the books'; end if;
  begin insert into public.expenses (category, amt) values ('Other', 5); raise exception 'FAIL customer adds expense'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000f001","email":"books.staff@example.org"}', true);
do $$ declare v_b text; n int; begin
  if (select count(*) from public.teams where active) <> 1 then raise exception 'FAIL one crew'; end if;
  insert into public.teams (id, name, members) values ('T2', 'Crew 2', 'Ali'); update public.teams set active = false where id = 'T2';
  select id into v_b from public.bookings b where status = 'booked' and not exists (select 1 from public.payments where booking_id = b.id) limit 1;
  update public.bookings set status = 'confirmed' where id = v_b;
  select price - (select coalesce(sum(amt), 0) from public.payments where booking_id = v_b) into n from public.bookings where id = v_b;
  if n <> 0 then raise exception 'FAIL confirmed is not paid: %', n; end if;
  update public.bookings set status = 'onway' where id = v_b;
  if (select count(*) from public.payments where booking_id = v_b) <> 1 then raise exception 'FAIL paid twice'; end if;
end $$;
do $$ declare v text; begin
  if (select count(*) from public.expenses) < 20 then raise exception 'FAIL staff expenses'; end if;
  insert into public.expenses (category, amt) values ('Other', 5);
  insert into public.documents (id, kind, name, items, status) values ('hack', 'quote', 'A', '[{"d":"x","q":1,"p":5}]', 'draft') returning id into v;
  if v !~ '^Q-\d+$' then raise exception 'FAIL number %', v; end if;
  begin insert into public.documents (kind, name, items, status) values ('invoice', 'A', '[{"d":"x"}]', 'draft'); raise exception 'FAIL status'; exception when check_violation then null; end;
  begin insert into public.documents (kind, booking_id, name, items, status) select 'invoice', booking_id, 'A', items, 'unpaid' from public.documents where booking_id is not null limit 1; raise exception 'FAIL second invoice'; exception when unique_violation then null; end;
  raise notice 'ok  quotes, invoices, expenses, password accounts';
end $$;
rollback;
