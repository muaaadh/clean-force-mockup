-- Client request of 3 Dec 2026 (urgent): no more booking clashes.
-- Every job reserves its duration (service_options.minutes, saved on the booking as bookings.minutes) and then a gap
-- (settings.gap_minutes, 1 hour) before the same crew can start again.
-- A start time is free for a job when fewer jobs than active crews overlap that stretch: requests waiting for approval count too.
-- Several jobs at once only when there are crews for them. The website asks the database again before it accepts a
-- booking or a move (one at a time per day). Staff may still book over a clash; the admin warns them.
-- Durations and the gap are changed in the admin (Prices), through set_durations().

-- ---------- durations ----------
alter table public.service_options add column if not exists minutes int not null default 180 check (minutes between 15 and 720);
update public.service_options so set minutes = v.m from (values
  ('home', '1br', 180), ('home', '2br', 240), ('home', '3br', 300), ('deep', '1br', 180), ('deep', '2br', 240), ('deep', '3br', 300),
  ('move', '1br', 180), ('move', '2br', 240), ('move', '3br', 300), ('monthly', '1br', 180), ('monthly', '2br', 240), ('monthly', '3br', 300),
  ('sofa', '3s', 90), ('sofa', '4s', 120), ('sofa', '5s', 120), ('sofa', '6s', 150), ('sofa', '7s', 180), ('sofa', '8s', 210),
  ('mattress', 'm1', 60), ('mattress', 'm2', 60), ('mattress', 'm3', 90), ('mattress', 'm4', 90), ('mattress', 'g1', 60), ('mattress', 'g2', 90), ('mattress', 'g3', 120),
  ('bath', 'b1', 60), ('bath', 'bk', 90), ('bath', 'b2k', 180),
  ('office', 'r1', 120), ('office', 'r2', 180), ('office', 'r3', 240), ('office', 'r4', 300), ('office', 'r5', 360),
  ('ac', 'a1', 90), ('ac', 'a2', 60), ('ac', 'a3', 60), ('ac', 'a4', 60), ('ac', 'a5', 60), ('ac', 'a6', 180), ('ac', 'a7', 240)
) v (service_id, id, m) where so.service_id = v.service_id and so.id = v.id;

alter table public.settings add column if not exists gap_minutes int not null default 60 check (gap_minutes between 0 and 240);

alter table public.bookings add column if not exists minutes int check (minutes between 15 and 720);
update public.bookings b set minutes = so.minutes from public.service_options so
  where so.service_id = b.service and so.id = b.option and b.minutes is null;

-- a booking takes the duration of its size when it is made, and again when staff change the size (unless they set minutes)
create or replace function public.bookings_minutes() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.minutes is null
     or tg_op = 'UPDATE' and (new.service, new.option) is distinct from (old.service, old.option) and new.minutes is not distinct from old.minutes then
    new.minutes := coalesce((select so.minutes from public.service_options so where so.service_id = new.service and so.id = new.option), 180);
  end if;
  return new;
end $$;
revoke all on function public.bookings_minutes() from public, anon, authenticated;
create trigger bookings_minutes before insert or update on public.bookings for each row execute function public.bookings_minutes();

-- open pages refresh their free times when a job's minutes, a duration or the gap change
drop trigger schedule_changed on public.bookings;
create trigger schedule_changed after insert or delete or update of date, slot, status, price, method, slip_path, minutes on public.bookings
for each statement execute function public.schedule_changed();
create trigger schedule_changed after update of minutes on public.service_options for each statement execute function public.schedule_changed();
create trigger schedule_changed after update of gap_minutes on public.settings for each statement execute function public.schedule_changed();

-- ---------- the rule ----------
create or replace function public.hhmm(p text) returns int
language sql immutable set search_path = '' as $$ select split_part(p, ':', 1)::int * 60 + coalesce(nullif(split_part(p, ':', 2), ''), '0')::int $$;

-- how long a job starting at p_slot can be (in minutes, 720 = no limit), so that, with its gap, it never meets a moment when
-- every active crew is already busy. Busy = from a job's start until its minutes and the gap have passed. Cancelled jobs do not count.
-- The first full moment at or after the start can only be the start itself or the start of another job.
create or replace function public.slot_fit(p_date date, p_slot text, p_exclude text default null) returns int
language sql stable set search_path = '' as $$
  with g as (select gap_minutes as gap from public.settings),
  iv as (select public.hhmm(b.slot) as a, public.hhmm(b.slot) + coalesce(b.minutes, 180) + (select gap from g) as e
         from public.bookings b where b.date = p_date and b.status <> 'cancelled' and b.id is distinct from p_exclude),
  pts as (select public.hhmm(p_slot) as t union select iv.a from iv where iv.a > public.hhmm(p_slot)),
  hit as (select min(pts.t) as t from pts where (select count(*) from iv where iv.a <= pts.t and pts.t < iv.e) >= (select count(*) from public.teams where active))
  select case when hit.t is null then 720 else greatest(0, hit.t - public.hhmm(p_slot) - (select gap from g)) end::int from hit
$$;

drop function public.slot_problem(date, text, text);
create function public.slot_problem(p_date date, p_slot text, p_exclude text default null, p_minutes int default null) returns text
language plpgsql stable set search_path = '' as $$
declare s public.settings;
begin
  select * into s from public.settings;
  if extract(dow from p_date) = 5 and p_slot < s.friday_from then return 'friday'; end if;
  if exists (select 1 from public.blocks where date = p_date and (slot = '' or slot = p_slot)) then return 'closed'; end if;
  if coalesce(p_minutes, 180) > public.slot_fit(p_date, p_slot, p_exclude) then return 'full'; end if;
  return '';
end $$;
revoke all on function public.hhmm(text), public.slot_fit(date, text, text), public.slot_problem(date, text, text, int) from public, anon, authenticated;

-- the public learns, for each start time on a day with jobs, only how long a job could be (never how many crews or jobs there are).
-- Times not listed take any job. p_exclude: the caller's own booking, when they move it
drop function public.slot_full(date, date, text);
create function public.slot_full(p_from date, p_to date, p_exclude text default null)
returns table (date date, slot text, fit int)
language sql stable security definer set search_path = '' as $$
  select x.date, x.slot, x.fit from (
    select d.date, s.slot, public.slot_fit(d.date, s.slot,
             case when p_exclude is not null and exists (select 1 from public.bookings o where o.id = p_exclude and o.customer_id = public.my_customer_id()) then p_exclude end) as fit
    from (select distinct b.date from public.bookings b where b.status <> 'cancelled' and b.date between p_from and least(p_to, p_from + 120)) d,
      unnest((select slots from public.settings)) as s(slot)) x
  where x.fit < 720
$$;
revoke all on function public.slot_full(date, date, text) from public;
grant execute on function public.slot_full(date, date, text) to anon, authenticated, service_role;

-- ---------- booking and moving check again, one at a time per day ----------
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
     or (p_slip_path is not null and (p_slip_path !~ '^pending/[A-Za-z0-9._-]+$'
         or not exists (select 1 from storage.objects o where o.bucket_id = 'slips' and o.name = p_slip_path and (v_staff or o.owner = auth.uid()))
         or exists (select 1 from public.bookings x where x.slip_path = p_slip_path)))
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

  -- a customer can have 3 requests waiting and make 6 bookings a day; more go through the office
  if not v_staff and v_me is not null then
    perform pg_advisory_xact_lock(hashtext('cust:' || v_me));
    if (select count(*) from public.bookings where customer_id = v_me and status = 'booked' and date >= public.mv_today()) >= 3
       or (select count(*) from public.bookings where customer_id = v_me and source = 'web' and created_at > now() - interval '1 day') >= 6
    then raise exception 'cf:too_many'; end if;
  end if;

  -- one booking at a time per day, so two people can't take the last free crew together (availability is checked again here)
  perform pg_advisory_xact_lock(hashtext('day:' || p_date));
  if not v_staff then
    if p_date <= public.mv_today() or p_date > public.mv_today() + s.book_ahead then raise exception 'cf:past'; end if;
    v_why := public.slot_problem(p_date, p_slot, null, (select so.minutes from public.service_options so where so.service_id = p_service and so.id = p_option));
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
      -- by phone only among customers without their own login: a login's phone was typed by whoever made it
      select * into c from public.customers x where x.phone = v_phone and x.user_id is null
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
  perform pg_advisory_xact_lock(hashtext('day:' || p_date));
  v_why := public.slot_problem(p_date, p_slot, p_id, b.minutes);
  if v_why <> '' then raise exception 'cf:%', v_why; end if;
  update public.bookings set date = p_date, slot = p_slot, team = null where id = p_id;
  return public.booking_json(p_id);
end $$;

-- ---------- the admin changes durations and the gap ----------
create or replace function public.set_durations(p_map jsonb, p_gap int default null) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb; o text;
begin
  if not public.is_staff() then raise exception 'cf:not_found'; end if;
  for k, v in select * from jsonb_each(coalesce(p_map, '{}'::jsonb)) loop
    for o in select jsonb_object_keys(v) loop
      update public.service_options set minutes = greatest(15, least(720, (v ->> o)::int)) where service_id = k and id = o;
    end loop;
  end loop;
  if p_gap is not null then update public.settings set gap_minutes = greatest(0, least(240, p_gap)); end if;
end $$;
revoke all on function public.set_durations(jsonb, int) from public, anon;
grant execute on function public.set_durations(jsonb, int) to authenticated, service_role;

-- ---------- the duration travels with the booking ----------
create or replace function public.booking_json(p_id text) returns json
language sql stable set search_path = '' as $$
  select json_build_object(
    'id', b.id, 'customerId', b.customer_id, 'service', b.service, 'option', b.option, 'addons', b.addons,
    'price', b.price, 'date', to_char(b.date, 'YYYY-MM-DD'), 'slot', b.slot, 'minutes', b.minutes, 'area', b.area, 'address', b.address,
    'status', b.status, 'team', case when public.is_staff() then coalesce(b.team, '') else '' end, 'method', b.method,
    'payments', coalesce((select json_agg(json_build_object('amt', p.amt, 'date', to_char(p.paid_on, 'YYYY-MM-DD'), 'method', p.method) order by p.paid_on, p.id)
                          from public.payments p where p.booking_id = b.id), '[]'::json),
    'source', b.source, 'created', to_char(b.created, 'YYYY-MM-DD'), 'notes', case when public.is_staff() then b.notes else '' end, 'slip', b.slip_path is not null)
  from public.bookings b where b.id = p_id
$$;

create or replace function public.booking_notice(p_id text) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'id', b.id, 'status', b.status, 'date', to_char(b.date, 'YYYY-MM-DD'), 'slot', b.slot, 'minutes', coalesce(b.minutes, so.minutes),
    'service', sv.name, 'option', so.name,
    'addons', coalesce((select json_agg(case when x.n > 1 then x.n || ' x ' || a.name else a.name end order by a.sort)
                        from (select u.id, count(*) as n from unnest(b.addons) u(id) group by u.id) x
                        join public.addons a on a.id = x.id), '[]'::json),
    'price', b.price, 'paid', v.paid,
    'due', case when b.status = 'cancelled' then 0 else greatest(0, b.price - v.paid) end,
    'method', b.method, 'area', coalesce(ar.name, b.area), 'address', b.address,
    'customer', json_build_object('name', c.name, 'email', c.email, 'contact', c.contact, 'business', c.business),
    'office', json_build_object('phone', s.phone, 'bank_name', s.bank_name, 'bank_account', s.bank_account, 'bank_holder', s.bank_holder))
  from public.bookings b
  join public.customers c on c.id = b.customer_id
  join public.service_options so on so.service_id = b.service and so.id = b.option
  join public.services sv on sv.id = b.service
  left join public.areas ar on ar.id = b.area
  cross join public.settings s
  cross join lateral (select coalesce(sum(p.amt), 0)::int as paid from public.payments p where p.booking_id = b.id) v
  where b.id = p_id
$$;
