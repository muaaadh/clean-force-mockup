-- Clean Force: schema, row level security and the functions the website calls.
-- The site talks to this through site/assets/js/store-supabase.js.
-- Dates are Maldives dates (UTC+5). "Today" is public.mv_today().
-- Errors from functions are raised as 'cf:<code>' and mapped to the site's error codes.

-- ---------------------------------------------------------------------------
-- helpers
-- ---------------------------------------------------------------------------
create or replace function public.mv_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Indian/Maldives')::date $$;

create or replace function public.norm_phone(p text) returns text
language sql immutable set search_path = '' as $$ select right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 7) $$;

-- ---------------------------------------------------------------------------
-- catalogue (public read, staff write)
-- ---------------------------------------------------------------------------
create table public.areas (
  id text primary key,
  name text not null,
  sort int not null default 0
);

create table public.services (
  id text primary key,
  name text not null,
  unit text not null default '',
  monthly boolean not null default false,
  active boolean not null default true,
  sort int not null default 0
);

create table public.service_options (
  service_id text not null references public.services (id) on update cascade on delete cascade,
  id text not null,
  name text not null,
  price int not null check (price >= 0),
  sort int not null default 0,
  primary key (service_id, id)
);

create table public.addons (
  id text primary key,
  name text not null,
  price int not null check (price >= 0),
  sort int not null default 0
);

create table public.teams (
  id text primary key,
  name text not null,
  lead text not null default '',
  active boolean not null default true
);

create table public.settings (
  id boolean primary key default true check (id),
  slots text[] not null,
  friday_from text not null,
  book_ahead int not null check (book_ahead between 1 and 120),
  phone text not null,
  bank_name text not null default '',
  bank_account text not null default '',
  bank_holder text not null default ''
);

-- admin price changes; a missing row means the list price in service_options
create table public.price_overrides (
  service_id text not null,
  option_id text not null,
  price int not null check (price > 0),
  primary key (service_id, option_id),
  foreign key (service_id, option_id) references public.service_options (service_id, id) on update cascade on delete cascade
);

-- ---------------------------------------------------------------------------
-- people and jobs
-- ---------------------------------------------------------------------------
create table public.staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  role text not null default 'manager' check (role in ('owner', 'manager', 'lead')),
  created_at timestamptz not null default now()
);

create sequence public.customer_seq start 100;
create table public.customers (
  id text primary key default 'C' || nextval('public.customer_seq'),
  name text not null check (length(btrim(name)) > 0),
  phone text not null unique check (phone ~ '^[3-9][0-9]{6}$'),
  area text not null default 'hulhumale' references public.areas (id),
  address text not null default '',
  business boolean not null default false,
  since date not null default public.mv_today(),
  notes text not null default '',
  user_id uuid unique references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
alter sequence public.customer_seq owned by public.customers.id;

create sequence public.booking_seq start 1001;
create table public.bookings (
  id text primary key default 'CF-' || nextval('public.booking_seq'),
  customer_id text not null references public.customers (id) on update cascade,
  service text not null,
  option text not null,
  addons text[] not null default '{}',
  price int not null check (price >= 0),
  date date not null,
  slot text not null check (slot ~ '^[0-2][0-9]:[0-5][0-9]$'),
  area text not null references public.areas (id),
  address text not null,
  status text not null default 'booked' check (status in ('booked', 'confirmed', 'onway', 'cleaning', 'done', 'cancelled')),
  team text references public.teams (id),
  method text not null default 'cash' check (method in ('cash', 'transfer')),
  source text not null default 'web' check (source in ('web', 'phone', 'whatsapp', 'walkin')),
  created date not null default public.mv_today(),
  notes text not null default '',
  slip_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (service, option) references public.service_options (service_id, id) on update cascade
);
alter sequence public.booking_seq owned by public.bookings.id;
create index bookings_date_slot on public.bookings (date, slot) where status <> 'cancelled';
create index bookings_customer on public.bookings (customer_id);

create table public.payments (
  id bigint generated always as identity primary key,
  booking_id text not null references public.bookings (id) on update cascade on delete cascade,
  amt int not null check (amt > 0),
  paid_on date not null default public.mv_today(),
  method text not null check (method in ('cash', 'transfer')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index payments_booking on public.payments (booking_id);
create index payments_paid_on on public.payments (paid_on);

-- a cancelled job has no team; keep updated_at current
create or replace function public.bookings_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if new.status = 'cancelled' then new.team := null; end if;
  return new;
end $$;
create trigger bookings_touch before insert or update on public.bookings
for each row execute function public.bookings_touch();

-- never record more than the job is worth
create or replace function public.payments_guard() returns trigger
language plpgsql set search_path = '' as $$
declare v_price int; v_paid int;
begin
  select price into v_price from public.bookings where id = new.booking_id;
  select coalesce(sum(amt), 0) into v_paid from public.payments where booking_id = new.booking_id and id is distinct from new.id;
  if v_paid + new.amt > v_price then raise exception 'cf:invalid' using detail = 'payment is more than what is left to pay'; end if;
  return new;
end $$;
create trigger payments_guard before insert or update on public.payments
for each row execute function public.payments_guard();

-- ---------------------------------------------------------------------------
-- who is who
-- ---------------------------------------------------------------------------
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff where user_id = auth.uid())
$$;

-- ---------------------------------------------------------------------------
-- row level security
-- ---------------------------------------------------------------------------
alter table public.areas enable row level security;
alter table public.services enable row level security;
alter table public.service_options enable row level security;
alter table public.addons enable row level security;
alter table public.teams enable row level security;
alter table public.settings enable row level security;
alter table public.price_overrides enable row level security;
alter table public.staff enable row level security;
alter table public.customers enable row level security;
alter table public.bookings enable row level security;
alter table public.payments enable row level security;

do $$
declare t text;
begin
  foreach t in array array['areas', 'services', 'service_options', 'addons', 'teams', 'settings', 'price_overrides'] loop
    execute format('create policy "anyone reads" on public.%I for select to anon, authenticated using (true)', t);
    execute format('create policy "staff writes" on public.%I for all to authenticated using (public.is_staff()) with check (public.is_staff())', t);
  end loop;
end $$;

create policy "staff and self read" on public.staff for select to authenticated
  using (user_id = auth.uid() or public.is_staff());

create policy "staff or own row" on public.customers for select to authenticated
  using (public.is_staff() or user_id = auth.uid());
create policy "staff writes" on public.customers for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy "staff or own bookings" on public.bookings for select to authenticated
  using (public.is_staff() or customer_id in (select id from public.customers where user_id = auth.uid()));
create policy "staff writes" on public.bookings for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy "staff or own payments" on public.payments for select to authenticated
  using (public.is_staff() or booking_id in (
    select b.id from public.bookings b join public.customers c on c.id = b.customer_id where c.user_id = auth.uid()));
create policy "staff writes" on public.payments for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- Supabase grants every table to anon and authenticated by default; start from nothing and grant what is needed.
revoke all on public.customers, public.bookings, public.payments, public.staff,
  public.areas, public.services, public.service_options, public.addons, public.teams, public.settings, public.price_overrides
  from anon, authenticated;
revoke all on sequence public.customer_seq, public.booking_seq from anon, authenticated;
grant select, insert, update, delete on public.customers, public.bookings to authenticated;
-- payments are added only through add_payment(), which caps them at what is left to pay; staff may delete a mistake
grant select, delete on public.payments to authenticated;
grant select on public.staff to authenticated;
grant select on public.areas, public.services, public.service_options, public.addons, public.teams, public.settings, public.price_overrides to anon, authenticated;
grant insert, update, delete on public.areas, public.services, public.service_options, public.addons, public.teams, public.settings, public.price_overrides to authenticated;
grant usage on sequence public.customer_seq, public.booking_seq to authenticated;

-- ---------------------------------------------------------------------------
-- JSON shapes the site expects (same as the demo driver)
-- ---------------------------------------------------------------------------
create or replace function public.booking_json(p_id text) returns json
language sql stable set search_path = '' as $$
  select json_build_object(
    'id', b.id, 'customerId', b.customer_id, 'service', b.service, 'option', b.option, 'addons', b.addons,
    'price', b.price, 'date', to_char(b.date, 'YYYY-MM-DD'), 'slot', b.slot, 'area', b.area, 'address', b.address,
    'status', b.status, 'team', coalesce(b.team, ''), 'method', b.method,
    'payments', coalesce((select json_agg(json_build_object('amt', p.amt, 'date', to_char(p.paid_on, 'YYYY-MM-DD'), 'method', p.method) order by p.paid_on, p.id)
                          from public.payments p where p.booking_id = b.id), '[]'::json),
    'source', b.source, 'created', to_char(b.created, 'YYYY-MM-DD'), 'notes', b.notes, 'slip', b.slip_path is not null)
  from public.bookings b where b.id = p_id
$$;

create or replace function public.customer_json(p_id text) returns json
language sql stable set search_path = '' as $$
  select json_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'area', c.area, 'address', c.address,
    'business', c.business, 'since', to_char(c.since, 'YYYY-MM-DD'), 'notes', c.notes)
  from public.customers c where c.id = p_id
$$;

-- Friday morning and capacity (one job per active team). Empty string = fine.
create or replace function public.slot_problem(p_date date, p_slot text, p_exclude text default null) returns text
language plpgsql stable set search_path = '' as $$
declare s public.settings; v_taken int; v_cap int;
begin
  select * into s from public.settings;
  if extract(dow from p_date) = 5 and p_slot < s.friday_from then return 'friday'; end if;
  select count(*) into v_taken from public.bookings
    where date = p_date and slot = p_slot and status <> 'cancelled' and id is distinct from p_exclude;
  select count(*) into v_cap from public.teams where active;
  if v_taken >= v_cap then return 'full'; end if;
  return '';
end $$;

-- ---------------------------------------------------------------------------
-- public functions (website, no sign in)
-- ---------------------------------------------------------------------------
create or replace function public.create_booking(
  p_phone text, p_name text, p_area text, p_address text, p_service text, p_option text,
  p_addons text[] default '{}', p_date date default null, p_slot text default null,
  p_method text default 'cash', p_notes text default '', p_slip_path text default null,
  p_by_staff boolean default false, p_price int default null, p_team text default null,
  p_source text default null, p_business boolean default false
) returns json
language plpgsql security definer set search_path = '' as $$
declare
  s public.settings;
  v_staff boolean := coalesce(p_by_staff, false) and public.is_staff();
  v_phone text := public.norm_phone(p_phone);
  v_addons text[] := coalesce(p_addons, '{}');
  v_price int; v_why text; v_cid text; v_id text;
begin
  select * into s from public.settings;
  if v_phone !~ '^[3-9][0-9]{6}$' or btrim(coalesce(p_name, '')) = '' or btrim(coalesce(p_address, '')) = ''
     or p_date is null or p_slot is null or not (p_slot = any (s.slots))
     or not exists (select 1 from public.areas where id = p_area)
     or not exists (select 1 from public.service_options where service_id = p_service and id = p_option)
     or exists (select 1 from unnest(v_addons) x(id) where x.id not in (select id from public.addons))
     or (p_slip_path is not null and p_slip_path !~ '^pending/[A-Za-z0-9._-]+$')
     or (v_staff and p_source is not null and p_source not in ('web', 'phone', 'whatsapp', 'walkin'))
     or (v_staff and nullif(p_team, '') is not null and not exists (select 1 from public.teams where id = p_team))
  then raise exception 'cf:invalid'; end if;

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

  -- a website booking never changes an existing customer's name or address, it only fills blanks;
  -- staff taking a booking by phone may update them
  insert into public.customers as c (name, phone, area, address, business)
  values (btrim(p_name), v_phone, p_area, btrim(p_address), coalesce(p_business, false))
  on conflict (phone) do update set
    name = case when v_staff or btrim(c.name) = '' then excluded.name else c.name end,
    area = case when v_staff or btrim(c.address) = '' then excluded.area else c.area end,
    address = case when v_staff or btrim(c.address) = '' then excluded.address else c.address end
  returning c.id into v_cid;

  insert into public.bookings (customer_id, service, option, addons, price, date, slot, area, address,
                               status, team, method, source, notes, slip_path)
  values (v_cid, p_service, p_option, v_addons, v_price, p_date, p_slot, p_area, btrim(p_address),
          case when v_staff and nullif(p_team, '') is not null then 'confirmed' else 'booked' end,
          case when v_staff then nullif(p_team, '') end,
          case when p_method = 'transfer' then 'transfer' else 'cash' end,
          case when v_staff then coalesce(nullif(p_source, ''), 'phone') else 'web' end,
          coalesce(p_notes, ''), p_slip_path)
  returning id into v_id;
  return public.booking_json(v_id);
end $$;

-- how many jobs sit in each slot, for the booking calendar (no names, no addresses)
create or replace function public.slot_counts(p_from date, p_to date)
returns table (date date, slot text, n int)
language sql stable security definer set search_path = '' as $$
  select b.date, b.slot, count(*)::int from public.bookings b
  where b.status <> 'cancelled' and b.date between p_from and least(p_to, p_from + 120)
  group by b.date, b.slot
$$;

-- booking number + phone shows that one booking
create or replace function public.track_booking(p_id text, p_phone text) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('booking', public.booking_json(b.id), 'customer', json_build_object('name', c.name))
  from public.bookings b join public.customers c on c.id = b.customer_id
  where b.id = upper(btrim(p_id)) and c.phone = public.norm_phone(p_phone)
$$;

-- ---------------------------------------------------------------------------
-- customer functions (signed in with a phone code)
-- ---------------------------------------------------------------------------
-- links the signed-in phone to its customer row the first time, then returns it (or null)
create or replace function public.my_customer() returns json
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_phone text := public.norm_phone(auth.jwt() ->> 'phone'); v_id text;
begin
  if v_uid is null then return null; end if;
  select id into v_id from public.customers where user_id = v_uid;
  if v_id is null and v_phone ~ '^[3-9][0-9]{6}$' then
    update public.customers set user_id = v_uid where phone = v_phone and user_id is null returning id into v_id;
  end if;
  return case when v_id is null then null else public.customer_json(v_id) end;
end $$;

create or replace function public.my_customer_id() returns text
language sql stable security definer set search_path = '' as $$
  select id from public.customers where user_id = auth.uid()
$$;

create or replace function public.update_my_details(p_name text default null, p_area text default null, p_address text default null) returns json
language plpgsql security definer set search_path = '' as $$
declare v_id text := public.my_customer_id();
begin
  if v_id is null then raise exception 'cf:no_customer'; end if;
  if p_area is not null and p_area <> '' and not exists (select 1 from public.areas where id = p_area) then raise exception 'cf:invalid'; end if;
  update public.customers set
    name = coalesce(nullif(btrim(p_name), ''), name),
    area = coalesce(nullif(p_area, ''), area),
    address = coalesce(nullif(btrim(p_address), ''), address)
  where id = v_id;
  return public.customer_json(v_id);
end $$;

create or replace function public.cancel_my_booking(p_id text) returns json
language plpgsql security definer set search_path = '' as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = p_id for update;
  if not found or b.customer_id is distinct from public.my_customer_id() then raise exception 'cf:not_found'; end if;
  if not (b.date > public.mv_today() and b.status in ('booked', 'confirmed')) then raise exception 'cf:not_changeable'; end if;
  update public.bookings set status = 'cancelled', team = null,
    notes = case when notes = '' then '' else notes || ' ' end || 'Cancelled by customer online.'
  where id = p_id;
  return public.booking_json(p_id);
end $$;

create or replace function public.move_my_booking(p_id text, p_date date, p_slot text) returns json
language plpgsql security definer set search_path = '' as $$
declare b public.bookings; s public.settings; v_why text;
begin
  select * into s from public.settings;
  select * into b from public.bookings where id = p_id for update;
  if not found or b.customer_id is distinct from public.my_customer_id() then raise exception 'cf:not_found'; end if;
  if not (b.date > public.mv_today() and b.status in ('booked', 'confirmed')) then raise exception 'cf:not_changeable'; end if;
  if p_date is null or p_date <= public.mv_today() then raise exception 'cf:past'; end if;
  if p_slot is null or not (p_slot = any (s.slots)) then raise exception 'cf:invalid'; end if;
  perform pg_advisory_xact_lock(hashtext('slot:' || p_date || ' ' || p_slot));
  v_why := public.slot_problem(p_date, p_slot, p_id);
  if v_why <> '' then raise exception 'cf:%', v_why; end if;
  if b.date <> p_date or b.slot <> p_slot then
    update public.bookings set date = p_date, slot = p_slot, status = 'booked' where id = p_id;
  end if;
  return public.booking_json(p_id);
end $$;

-- ---------------------------------------------------------------------------
-- staff functions
-- ---------------------------------------------------------------------------
-- records up to what is left to pay; also remembers how the customer paid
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
  return public.booking_json(b.id);
end $$;

-- replaces all price changes at once: {"home": {"1br": 500}, ...}
create or replace function public.set_prices(p_map jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'cf:not_found'; end if;
  delete from public.price_overrides where true;
  insert into public.price_overrides (service_id, option_id, price)
  select s.key, o.key, round((o.value #>> '{}')::numeric)::int
  from jsonb_each(coalesce(p_map, '{}'::jsonb)) s, jsonb_each(s.value) o
  where jsonb_typeof(o.value) = 'number' and (o.value #>> '{}')::numeric > 0
    and exists (select 1 from public.service_options so where so.service_id = s.key and so.id = o.key);
end $$;

-- ---------------------------------------------------------------------------
-- who may call what
-- ---------------------------------------------------------------------------
revoke all on function public.booking_json(text), public.customer_json(text), public.slot_problem(date, text, text),
  public.bookings_touch(), public.payments_guard() from public, anon, authenticated;

revoke all on function public.create_booking(text, text, text, text, text, text, text[], date, text, text, text, text, boolean, int, text, text, boolean),
  public.slot_counts(date, date), public.track_booking(text, text),
  public.my_customer(), public.my_customer_id(), public.update_my_details(text, text, text),
  public.cancel_my_booking(text), public.move_my_booking(text, date, text),
  public.add_payment(text, int, text), public.set_prices(jsonb) from public, anon, authenticated;

grant execute on function public.mv_today(), public.norm_phone(text), public.is_staff() to anon, authenticated;
grant execute on function public.create_booking(text, text, text, text, text, text, text[], date, text, text, text, text, boolean, int, text, text, boolean),
  public.slot_counts(date, date), public.track_booking(text, text) to anon, authenticated;
grant execute on function public.my_customer(), public.my_customer_id(), public.update_my_details(text, text, text),
  public.cancel_my_booking(text), public.move_my_booking(text, date, text),
  public.add_payment(text, int, text), public.set_prices(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- live updates for the admin
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.bookings, public.payments, public.customers, public.price_overrides;

-- ---------------------------------------------------------------------------
-- transfer slips: anyone can upload into pending/, only staff can read
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('slips', 'slips', false) on conflict (id) do nothing;
create policy "slips: upload to pending" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'slips' and (storage.foldername(name))[1] = 'pending');
create policy "slips: staff read" on storage.objects for select to authenticated
  using (bucket_id = 'slips' and public.is_staff());

-- ---------------------------------------------------------------------------
-- catalogue: same as site/assets/js/data.js. Prices are placeholders until the client confirms.
-- ---------------------------------------------------------------------------
insert into public.settings (slots, friday_from, book_ahead, phone, bank_name, bank_account, bank_holder)
values ('{08:00,10:30,13:30,16:00}', '13:30', 30, '7800016', 'Bank of Maldives', '7730000123456', 'Clean Force Pvt Ltd');

insert into public.areas (id, name, sort) values
  ('male', 'Malé', 1), ('hulhumale', 'Hulhumalé', 2), ('hulhumale2', 'Hulhumalé Phase 2', 3), ('vilimale', 'Vilimalé', 4);

insert into public.services (id, name, unit, monthly, sort) values
  ('home', 'Home cleaning', 'Flat size', false, 1),
  ('deep', 'Deep cleaning', 'Flat size', false, 2),
  ('move', 'Move in / move out', 'Flat size', false, 3),
  ('sofa', 'Sofa cleaning', 'Seats', false, 4),
  ('bath', 'Bathroom and kitchen', 'Rooms', false, 5),
  ('monthly', 'Monthly plan', 'Flat size', true, 6),
  ('office', 'Office cleaning', 'Office size', false, 7);

insert into public.service_options (service_id, id, name, price, sort) values
  ('home', '1br', '1 bedroom', 450, 1), ('home', '2br', '2 bedrooms', 650, 2), ('home', '3br', '3 bedrooms', 850, 3),
  ('deep', '1br', '1 bedroom', 700, 1), ('deep', '2br', '2 bedrooms', 1100, 2), ('deep', '3br', '3 bedrooms', 1400, 3),
  ('move', '1br', '1 bedroom', 900, 1), ('move', '2br', '2 bedrooms', 1300, 2), ('move', '3br', '3 bedrooms', 1700, 3),
  ('sofa', '3s', '3 seats', 450, 1), ('sofa', '5s', '5 seats', 700, 2), ('sofa', '7s', '7 seats', 950, 3),
  ('bath', 'b1', '1 bathroom', 300, 1), ('bath', 'bk', 'Kitchen', 400, 2), ('bath', 'b2k', '2 bathrooms + kitchen', 900, 3),
  ('monthly', '1br', '1 bedroom', 1600, 1), ('monthly', '2br', '2 bedrooms', 2300, 2), ('monthly', '3br', '3 bedrooms', 3000, 3),
  ('office', 'o1', 'Up to 2 rooms', 600, 1), ('office', 'o3', '3 to 4 rooms', 1100, 2), ('office', 'o5', '5 rooms or more', 1600, 3);

insert into public.addons (id, name, price, sort) values
  ('fridge', 'Inside fridge', 100, 1), ('windows', 'Windows, inside', 150, 2), ('balcony', 'Balcony', 100, 3), ('ac', 'AC filter wash', 150, 4);

insert into public.teams (id, name, lead) values
  ('A', 'Team A', 'Hassan'), ('B', 'Team B', 'Rifaz'), ('C', 'Team C', 'Shiyam'), ('D', 'Team D', 'Nashid');
