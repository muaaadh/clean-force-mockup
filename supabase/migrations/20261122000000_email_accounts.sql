-- Clean Force: customers sign in by EMAIL code, closed days/slots, slips from the portal, email notices.
-- Applies on top of 20261119000000_init.sql, on an empty database or one that already holds the demo seed.
-- Mirrors the local driver in site/assets/js/store.js (findOrCreateCustomer, slotProblem, track, register ...).
-- Errors from functions are raised as 'cf:<code>' like the init migration.

-- ---------------------------------------------------------------------------
-- customers: email (unique, lowercase) and a contact person; phone is no longer unique
-- ---------------------------------------------------------------------------
create or replace function public.valid_email(p text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$', false)
$$;

alter table public.customers add column if not exists email text;
alter table public.customers add column if not exists contact text not null default '';
-- existing rows keep a null email until someone fills it (staff, a booking with that email, or the demo seed)
alter table public.customers add constraint customers_email_key unique (email);
alter table public.customers add constraint customers_email_check
  check (email is null or (email = lower(btrim(email)) and public.valid_email(email)));
-- two people may share a phone (a family, an office line); look-ups by phone stay fast
alter table public.customers drop constraint if exists customers_phone_key;
create index if not exists customers_phone on public.customers (phone);

create or replace function public.customer_json(p_id text) returns json
language sql stable set search_path = '' as $$
  select json_build_object('id', c.id, 'name', c.name, 'email', coalesce(c.email, ''), 'phone', c.phone, 'area', c.area,
    'address', c.address, 'business', c.business, 'contact', c.contact, 'since', to_char(c.since, 'YYYY-MM-DD'), 'notes', c.notes)
  from public.customers c where c.id = p_id
$$;

-- ---------------------------------------------------------------------------
-- blocks: the office closes a whole day (slot '') or one slot
-- ---------------------------------------------------------------------------
create table public.blocks (
  date date not null,
  slot text not null default '' check (slot = '' or slot ~ '^[0-2][0-9]:[0-5][0-9]$'),
  note text not null default '',
  created_at timestamptz not null default now(),
  primary key (date, slot)
);
alter table public.blocks enable row level security;
create policy "anyone reads" on public.blocks for select to anon, authenticated using (true);
-- writes go through set_block() only
revoke all on public.blocks from anon, authenticated;
grant select (date, slot, note) on public.blocks to anon, authenticated;
alter publication supabase_realtime add table public.blocks;

-- same order as CF.slotProblem: friday, closed, full. Empty string = fine.
create or replace function public.slot_problem(p_date date, p_slot text, p_exclude text default null) returns text
language plpgsql stable set search_path = '' as $$
declare s public.settings; v_taken int; v_cap int;
begin
  select * into s from public.settings;
  if extract(dow from p_date) = 5 and p_slot < s.friday_from then return 'friday'; end if;
  if exists (select 1 from public.blocks where date = p_date and (slot = '' or slot = p_slot)) then return 'closed'; end if;
  select count(*) into v_taken from public.bookings
    where date = p_date and slot = p_slot and status <> 'cancelled' and id is distinct from p_exclude;
  select count(*) into v_cap from public.teams where active;
  if v_taken >= v_cap then return 'full'; end if;
  return '';
end $$;

-- staff close (p_closed) or reopen a day or a slot; returns every block like CF.api.setBlock
create or replace function public.set_block(p_date date, p_slot text default '', p_closed boolean default true, p_note text default '') returns json
language plpgsql security definer set search_path = '' as $$
declare s public.settings; v_slot text := coalesce(p_slot, '');
begin
  if not public.is_staff() then raise exception 'cf:not_found'; end if;
  select * into s from public.settings;
  if p_date is null or not (v_slot = '' or v_slot = any (s.slots)) then raise exception 'cf:invalid'; end if;
  delete from public.blocks where date = p_date and slot = v_slot;
  if coalesce(p_closed, false) then
    insert into public.blocks (date, slot, note) values (p_date, v_slot, btrim(coalesce(p_note, '')));
  end if;
  return (select coalesce(json_agg(json_build_object('date', to_char(x.date, 'YYYY-MM-DD'), 'slot', x.slot, 'note', x.note) order by x.date, x.slot), '[]'::json)
          from public.blocks x);
end $$;

-- ---------------------------------------------------------------------------
-- who is signed in: a CONFIRMED email login links to the customer with that email
-- ---------------------------------------------------------------------------
-- the signed-in user's email, lowercased, only once Supabase Auth has confirmed it (else null)
create or replace function public.my_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u
  where u.id = auth.uid() and u.email_confirmed_at is not null
    and lower(u.email) = lower(btrim(coalesce(auth.jwt() ->> 'email', '')))
$$;

-- the signed-in customer's id; links the login to the customer with the same email the first time
create or replace function public.link_me() returns text
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_email text; v_id text;
begin
  if v_uid is null then return null; end if;
  select id into v_id from public.customers where user_id = v_uid;
  if v_id is null then
    v_email := public.my_email();
    if v_email is not null then
      update public.customers set user_id = v_uid where email = v_email and user_id is null returning id into v_id;
    end if;
  end if;
  return v_id;
end $$;

create or replace function public.my_customer() returns json
language plpgsql security definer set search_path = '' as $$
declare v_id text := public.link_me();
begin
  return case when v_id is null then null else public.customer_json(v_id) end;
end $$;

-- the first sign in of a new email: the customer says who they are (CF.api.register)
create or replace function public.register_me(
  p_name text, p_phone text, p_area text default null, p_address text default null,
  p_business boolean default false, p_contact text default null
) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_email text := public.my_email(); v_id text;
  v_phone text := public.norm_phone(p_phone); v_area text := coalesce(nullif(p_area, ''), 'hulhumale');
begin
  if v_uid is null or v_email is null then raise exception 'cf:no_customer'; end if;
  perform pg_advisory_xact_lock(hashtext('email:' || v_email));
  v_id := public.link_me();
  if v_id is not null then return public.customer_json(v_id); end if;  -- already a customer: nothing to ask
  -- the email belongs to a customer linked to some other login (should not happen: auth emails are unique)
  if exists (select 1 from public.customers where email = v_email) then raise exception 'cf:email_taken'; end if;
  if btrim(coalesce(p_name, '')) = '' or v_phone !~ '^[3-9][0-9]{6}$' or not exists (select 1 from public.areas where id = v_area)
  then raise exception 'cf:invalid'; end if;
  insert into public.customers (name, email, phone, area, address, business, contact, user_id)
  values (btrim(p_name), v_email, v_phone, v_area, btrim(coalesce(p_address, '')), coalesce(p_business, false), btrim(coalesce(p_contact, '')), v_uid)
  returning id into v_id;
  return public.customer_json(v_id);
end $$;

-- the portal's "my details": null leaves a field as it is; p_contact '' clears the contact person
drop function public.update_my_details(text, text, text);
create function public.update_my_details(
  p_name text default null, p_area text default null, p_address text default null,
  p_phone text default null, p_contact text default null
) returns json
language plpgsql security definer set search_path = '' as $$
declare v_id text := public.link_me(); v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
begin
  if v_id is null then raise exception 'cf:no_customer'; end if;
  if p_area is not null and p_area <> '' and not exists (select 1 from public.areas where id = p_area) then raise exception 'cf:invalid'; end if;
  if v_phone is not null and public.norm_phone(v_phone) !~ '^[3-9][0-9]{6}$' then raise exception 'cf:invalid'; end if;
  update public.customers set
    name = coalesce(nullif(btrim(p_name), ''), name),
    area = coalesce(nullif(p_area, ''), area),
    address = coalesce(nullif(btrim(p_address), ''), address),
    phone = case when v_phone is null then phone else public.norm_phone(v_phone) end,
    contact = coalesce(btrim(p_contact), contact)
  where id = v_id;
  return public.customer_json(v_id);
end $$;

-- ---------------------------------------------------------------------------
-- bookings
-- ---------------------------------------------------------------------------
-- Which customer a booking belongs to (same as findOrCreateCustomer in store.js):
--   signed-in customer   their own row, whatever email is typed
--   website, signed out  the customer with that email, else a new one; an existing customer's details are never
--                        changed, only blanks are filled (anyone can type an email)
--   staff                the customer with that email, else that phone, else a new one; staff may update details
drop function public.create_booking(text, text, text, text, text, text, text[], date, text, text, text, text, boolean, int, text, text, boolean);
create function public.create_booking(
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
    if c.id is null then select * into c from public.customers where phone = v_phone order by length(id), id limit 1; end if;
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

-- booking number + the phone OR the email it was booked with shows that one booking
drop function public.track_booking(text, text);
create function public.track_booking(p_id text, p_contact text) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('booking', public.booking_json(b.id), 'customer', json_build_object('name', c.name))
  from public.bookings b join public.customers c on c.id = b.customer_id
  where b.id = upper(btrim(p_id))
    and case when strpos(coalesce(p_contact, ''), '@') > 0
             then c.email is not null and c.email = lower(btrim(p_contact))
             else public.norm_phone(p_contact) ~ '^[3-9][0-9]{6}$' and c.phone = public.norm_phone(p_contact) end
$$;

-- a transfer slip for one of my bookings: the portal uploads to slips/pending/<uuid>.<ext>, then calls this
create or replace function public.attach_my_slip(p_id text, p_path text) returns json
language plpgsql security definer set search_path = '' as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = upper(btrim(coalesce(p_id, ''))) for update;
  if not found or b.customer_id is distinct from public.link_me() then raise exception 'cf:not_found'; end if;
  if p_path is null or p_path !~ '^pending/[A-Za-z0-9._-]+$'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'slips' and o.name = p_path)
  then raise exception 'cf:invalid'; end if;
  update public.bookings set slip_path = p_path,
    notes = case when notes = '' then '' else notes || ' ' end || 'Slip uploaded online ' || to_char(public.mv_today(), 'FMDD Mon') || '.'
  where id = b.id;
  return public.booking_json(b.id);
end $$;

-- ---------------------------------------------------------------------------
-- email notices (Resend, through the "notify" Edge Function)
-- ---------------------------------------------------------------------------
-- pg_net sends the HTTP call after the transaction commits. It ships with Supabase; a plain Postgres
-- (supabase/tests) has no pg_net, so it is only created where it exists and the trigger copes without it.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
end $$;

-- settings only the database owner can read (not exposed through the API):
--   notify_url     https://<ref>.supabase.co/functions/v1/notify
--   notify_secret  the same value as the function's NOTIFY_SECRET
create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;
create table if not exists private.app_settings (key text primary key, value text not null);
alter table private.app_settings enable row level security;
revoke all on private.app_settings from public, anon, authenticated, service_role;

-- what the email needs about one booking; only the Edge Function (service role) may call it
create or replace function public.booking_notice(p_id text) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'id', b.id, 'status', b.status, 'date', to_char(b.date, 'YYYY-MM-DD'), 'slot', b.slot,
    'service', sv.name, 'option', so.name,
    'addons', coalesce((select json_agg(a.name order by a.sort) from public.addons a where a.id = any (b.addons)), '[]'::json),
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

-- new booking -> 'created'; status changed to confirmed / cancelled / done -> that event.
-- Never fails the booking: no settings, no pg_net or a failed call only logs a warning.
-- A session can turn it off with: set local cf.skip_notify = 'on'  (seed.sql does, so the demo data sends nothing)
create or replace function private.notify_booking() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_event text; v_url text; v_secret text;
begin
  if tg_op = 'INSERT' then v_event := 'created';
  elsif new.status is distinct from old.status and new.status in ('confirmed', 'cancelled', 'done') then v_event := new.status;
  else return null; end if;
  if coalesce(current_setting('cf.skip_notify', true), '') = 'on' then return null; end if;
  begin
    select value into v_url from private.app_settings where key = 'notify_url';
    select value into v_secret from private.app_settings where key = 'notify_secret';
    if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then return null; end if;
    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('booking_id', new.id, 'event', v_event),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', v_secret),
      timeout_milliseconds := 5000);
  exception when others then
    raise warning 'notify % % not sent: %', new.id, v_event, sqlerrm;
  end;
  return null;
end $$;
create trigger bookings_notify after insert or update of status on public.bookings
for each row execute function private.notify_booking();

-- ---------------------------------------------------------------------------
-- who may call what
-- ---------------------------------------------------------------------------
revoke all on function public.valid_email(text), public.customer_json(text), public.slot_problem(date, text, text),
  public.my_email(), public.link_me(), public.booking_notice(text) from public, anon, authenticated;
revoke all on function private.notify_booking() from public, anon, authenticated, service_role;
revoke all on function public.create_booking(text, text, text, text, text, text, text[], date, text, text, text, text, boolean, int, text, text, boolean, text, text),
  public.track_booking(text, text), public.my_customer(), public.register_me(text, text, text, text, boolean, text),
  public.update_my_details(text, text, text, text, text), public.attach_my_slip(text, text),
  public.set_block(date, text, boolean, text) from public, anon, authenticated;

grant execute on function public.valid_email(text) to anon, authenticated;
grant execute on function public.create_booking(text, text, text, text, text, text, text[], date, text, text, text, text, boolean, int, text, text, boolean, text, text),
  public.track_booking(text, text) to anon, authenticated;
grant execute on function public.my_customer(), public.register_me(text, text, text, text, boolean, text),
  public.update_my_details(text, text, text, text, text), public.attach_my_slip(text, text),
  public.set_block(date, text, boolean, text) to authenticated;
grant execute on function public.booking_notice(text) to service_role;
