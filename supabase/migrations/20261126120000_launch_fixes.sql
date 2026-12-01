-- Clean Force: fixes before launch (bug review of 26 Nov 2026).

-- ---------- newer Supabase projects give service_role nothing by default ----------
-- The Edge Functions use service_role: `account` adds customers (customer_seq, and the checks and defaults on the table),
-- `notify` reads booking_notice(). Older projects had these grants already.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- ---------- crew and staff notes are for staff only ----------
-- Customers could read bookings.team, bookings.notes and customers.notes of their own rows straight from the tables. They now
-- get their bookings from my_bookings() and their details from my_customer(), without those fields.
create or replace function public.booking_json(p_id text) returns json
language sql stable set search_path = '' as $$
  select json_build_object(
    'id', b.id, 'customerId', b.customer_id, 'service', b.service, 'option', b.option, 'addons', b.addons,
    'price', b.price, 'date', to_char(b.date, 'YYYY-MM-DD'), 'slot', b.slot, 'area', b.area, 'address', b.address,
    'status', b.status, 'team', case when public.is_staff() then coalesce(b.team, '') else '' end, 'method', b.method,
    'payments', coalesce((select json_agg(json_build_object('amt', p.amt, 'date', to_char(p.paid_on, 'YYYY-MM-DD'), 'method', p.method) order by p.paid_on, p.id)
                          from public.payments p where p.booking_id = b.id), '[]'::json),
    'source', b.source, 'created', to_char(b.created, 'YYYY-MM-DD'), 'notes', case when public.is_staff() then b.notes else '' end, 'slip', b.slip_path is not null)
  from public.bookings b where b.id = p_id
$$;

create or replace function public.customer_json(p_id text) returns json
language sql stable set search_path = '' as $$
  select json_build_object('id', c.id, 'name', c.name, 'email', coalesce(c.email, ''), 'phone', c.phone, 'area', c.area,
    'address', c.address, 'business', c.business, 'contact', c.contact, 'since', to_char(c.since, 'YYYY-MM-DD'),
    'notes', case when public.is_staff() then c.notes else '' end)
  from public.customers c where c.id = p_id
$$;

create function public.my_bookings() returns json
language sql stable security definer set search_path = '' as $$
  select coalesce(json_agg(public.booking_json(b.id) order by b.date, b.slot, b.id), '[]'::json)
  from public.bookings b where b.customer_id = public.my_customer_id()
$$;
revoke all on function public.my_bookings() from public, anon, authenticated;
grant execute on function public.my_bookings() to authenticated, service_role;

-- "staff writes" (for all) already lets staff read
drop policy "staff or own row" on public.customers;
drop policy "staff or own bookings" on public.bookings;
drop policy "staff or own payments" on public.payments;

-- customers no longer hear bookings and payments over Realtime, so the tick covers everything a customer can see change
drop trigger schedule_changed on public.bookings;
create trigger schedule_changed after insert or delete or update of date, slot, status, price, method, slip_path on public.bookings
for each statement execute function public.schedule_changed();
create trigger schedule_changed after insert or delete or update on public.payments
for each statement execute function public.schedule_changed();

-- ---------- moving a visit ----------
-- A paid visit stays confirmed (confirmed means paid), the crew is freed because it may be busy at the new time, and the
-- new day is inside the booking window like any other online booking.
create or replace function public.move_my_booking(p_id text, p_date date, p_slot text) returns json
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; s public.settings; v_why text;
begin
  select * into s from public.settings;
  select * into b from public.bookings where id = p_id for update;
  if not found or b.customer_id is distinct from public.my_customer_id() then raise exception 'cf:not_found'; end if;
  if not (b.date > public.mv_today() and b.status in ('booked', 'confirmed')) then raise exception 'cf:not_changeable'; end if;
  if b.date = p_date and b.slot = p_slot then return public.booking_json(p_id); end if;
  if p_date is null or p_date <= public.mv_today() or p_date > public.mv_today() + s.book_ahead then raise exception 'cf:past'; end if;
  if p_slot is null or not (p_slot = any (s.slots)) then raise exception 'cf:invalid'; end if;
  perform pg_advisory_xact_lock(hashtext('slot:' || p_date || ' ' || p_slot));
  v_why := public.slot_problem(p_date, p_slot, p_id);
  if v_why <> '' then raise exception 'cf:%', v_why; end if;
  update public.bookings set date = p_date, slot = p_slot, team = null where id = p_id;
  return public.booking_json(p_id);
end $$;

-- ---------- payments ----------
-- paying a new request in full confirms it, whichever screen recorded the payment
create or replace function public.add_payment(p_booking text, p_amt int, p_method text default null) returns json
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; v_due int; v_amt int;
begin
  if not public.is_staff() then raise exception 'cf:not_found'; end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'cf:not_found'; end if;
  v_due := case when b.status = 'cancelled' then 0
                else greatest(0, b.price - coalesce((select sum(amt) from public.payments where booking_id = b.id), 0)) end;
  v_amt := least(v_due, greatest(0, coalesce(p_amt, 0)));
  if v_amt = 0 then raise exception 'cf:invalid'; end if;
  insert into public.payments (booking_id, amt, method)
  values (b.id, v_amt, case when p_method = 'transfer' then 'transfer' else 'cash' end);
  if p_method in ('cash', 'transfer') then update public.bookings set method = p_method where id = b.id; end if;
  if v_amt = v_due and b.status = 'booked' then update public.bookings set status = 'confirmed' where id = b.id; end if;
  return public.booking_json(b.id);
end $$;

-- ---------- prices: 0 means "Ask for a price", also for a service that has a list price ----------
alter table public.price_overrides drop constraint price_overrides_price_check;
alter table public.price_overrides add constraint price_overrides_price_check check (price >= 0);
create or replace function public.set_prices(p_map jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'cf:not_found'; end if;
  delete from public.price_overrides where true;
  insert into public.price_overrides (service_id, option_id, price)
  select s.key, o.key, round((o.value #>> '{}')::numeric)::int
  from jsonb_each(coalesce(p_map, '{}'::jsonb)) s, jsonb_each(s.value) o
  where jsonb_typeof(o.value) = 'number' and (o.value #>> '{}')::numeric >= 0
    and exists (select 1 from public.service_options so where so.service_id = s.key and so.id = o.key);
end $$;

-- ---------- staff bookings: two people may share a phone ----------
-- Staff: the customer with that email, else the one with that phone. When the phone's customer has a different email and
-- a different name it is another person, so a new customer is made instead of renaming the first one.
create or replace function public.create_booking(
  p_phone text, p_name text, p_area text, p_address text, p_service text, p_option text,
  p_addons text[] default '{}', p_date date default null, p_slot text default null,
  p_method text default 'cash', p_notes text default '', p_slip_path text default null,
  p_by_staff boolean default false, p_price int default null, p_team text default null,
  p_source text default null, p_business boolean default false,
  p_email text default null, p_contact text default null
) returns json
language plpgsql security definer set search_path = '' as $$
declare
  s public.settings;
  v_staff boolean := coalesce(p_by_staff, false) and public.is_staff();
  v_phone text := public.norm_phone(p_phone);
  v_name text := btrim(coalesce(p_name, ''));
  v_address text := btrim(coalesce(p_address, ''));
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_contact text := btrim(coalesce(p_contact, ''));
  v_addons text[] := coalesce(p_addons, '{}');
  v_me text; v_price int; v_why text; v_cid text; v_id text; c public.customers;
begin
  select * into s from public.settings;
  if v_phone !~ '^[3-9][0-9]{6}$' or v_name = '' or v_address = ''
     or p_date is null or p_slot is null or not (p_slot = any (s.slots))
     or not exists (select 1 from public.areas where id = p_area)
     or not exists (select 1 from public.service_options where service_id = p_service and id = p_option)
     or exists (select 1 from unnest(v_addons) x(id) where x.id not in (select id from public.addons))
     or (p_slip_path is not null and p_slip_path !~ '^pending/[A-Za-z0-9._-]+$')
     or (v_staff and p_source is not null and p_source not in ('web', 'phone', 'whatsapp', 'walkin'))
     or (v_staff and nullif(p_team, '') is not null and not exists (select 1 from public.teams where id = p_team))
  then raise exception 'cf:invalid'; end if;

  if not v_staff then v_me := public.link_me(); end if;
  if v_email is not null and not public.valid_email(v_email) then
    -- a signed-in customer's booking goes to their own row anyway, so a bad email there is just ignored
    if v_staff or v_me is null then raise exception 'cf:invalid'; end if;
    v_email := null;
  end if;
  if not v_staff and v_me is null and v_email is null then raise exception 'cf:invalid'; end if;

  -- one booking at a time per slot, so two people can't take the last place together
  perform pg_advisory_xact_lock(hashtext('slot:' || p_date || ' ' || p_slot));
  if not v_staff then
    if p_date <= public.mv_today() or p_date > public.mv_today() + s.book_ahead then raise exception 'cf:past'; end if;
    v_why := public.slot_problem(p_date, p_slot);
    if v_why <> '' then raise exception 'cf:%', v_why; end if;
  end if;

  if v_staff and p_price is not null then
    v_price := greatest(0, p_price);
  else
    select coalesce(po.price, so.price) into v_price
      from public.service_options so
      left join public.price_overrides po on po.service_id = so.service_id and po.option_id = so.id
      where so.service_id = p_service and so.id = p_option;
    v_price := v_price + coalesce((select sum(a.price) from unnest(v_addons) x(id) join public.addons a on a.id = x.id), 0);
  end if;

  -- and one new customer per email
  if v_email is not null then perform pg_advisory_xact_lock(hashtext('email:' || v_email)); end if;
  if v_staff then
    select * into c from public.customers where email = v_email;
    if c.id is null then
      select * into c from public.customers x where x.phone = v_phone
        and (v_email is null or x.email is null or lower(btrim(x.name)) = lower(v_name))
        order by (lower(btrim(x.name)) = lower(v_name)) desc, length(x.id), x.id limit 1;
    end if;
  elsif v_me is not null then
    select * into c from public.customers where id = v_me;
  else
    select * into c from public.customers where email = v_email;
  end if;

  if c.id is null then
    insert into public.customers (name, email, phone, area, address, business, contact)
    values (v_name, v_email, v_phone, p_area, v_address, coalesce(p_business, false), v_contact)
    returning id into v_cid;
  else
    update public.customers x set
      name = case when v_staff or btrim(x.name) = '' then v_name else x.name end,
      phone = case when v_staff then v_phone else x.phone end,
      contact = case when v_contact <> '' and (v_staff or x.contact = '') then v_contact else x.contact end,
      area = case when v_staff or btrim(x.address) = '' then p_area else x.area end,
      address = case when v_staff or btrim(x.address) = '' then v_address else x.address end,
      email = case when x.email is null and v_email is not null
                    and not exists (select 1 from public.customers o where o.email = v_email) then v_email else x.email end
    where x.id = c.id;
    v_cid := c.id;
  end if;

  insert into public.bookings (customer_id, service, option, addons, price, date, slot, area, address,
                               status, team, method, source, notes, slip_path)
  values (v_cid, p_service, p_option, v_addons, v_price, p_date, p_slot, p_area, v_address,
          case when v_staff and nullif(p_team, '') is not null then 'confirmed' else 'booked' end,
          case when v_staff then nullif(p_team, '') end,
          case when p_method = 'transfer' then 'transfer' else 'cash' end,
          case when v_staff then coalesce(nullif(p_source, ''), 'phone') else 'web' end,
          coalesce(p_notes, ''), p_slip_path)
  returning id into v_id;
  return public.booking_json(v_id);
end $$;

-- ---------- transfer slips ----------
-- booking needs a login, so uploading a slip does too; 10 MB is plenty for a photo or a PDF
drop policy "slips: upload to pending" on storage.objects;
create policy "slips: upload to pending" on storage.objects for insert to authenticated
  with check (bucket_id = 'slips' and (storage.foldername(name))[1] = 'pending');
update storage.buckets set file_size_limit = 10485760 where id = 'slips';

-- ---------- never show the made-up bank account ----------
-- The website and the emails leave bank details out until the real account number is here:
--   update public.settings set bank_name = '...', bank_account = '...', bank_holder = '...';
update public.settings set bank_account = '' where bank_account = '7730000123456';
