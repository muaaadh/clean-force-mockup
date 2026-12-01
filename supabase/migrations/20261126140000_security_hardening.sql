-- Clean Force: security review before launch (26 Nov 2026).
-- 1. Booking numbers are random (CF-482913), so nobody can walk through them to find someone's bookings.
-- 2. Failed tracking and account-claim tries are limited, and so are new accounts per network and per hour.
-- 3. One customer can have at most 3 requests waiting and make at most 6 bookings a day.
-- 4. Staff phone matching skips customers who made their own account (their phone is whatever they typed).
-- 5. A slip must be the customer's own upload, used once, and a photo or a PDF.

-- ---------- 1. random booking numbers ----------
create or replace function public.new_booking_id() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v text;
begin
  loop -- 900,000 numbers; gen_random_uuid() is a strong random source
    v := 'CF-' || (100000 + ('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))::bit(48)::bigint % 900000)::text;
    exit when not exists (select 1 from public.bookings where id = v);
  end loop;
  return v;
end $$;
revoke all on function public.new_booking_id() from public, anon, authenticated;
grant execute on function public.new_booking_id() to authenticated, service_role;
alter table public.bookings alter column id set default public.new_booking_id();

-- ---------- 2. attempt limits ----------
create table private.hits (kind text not null, key text not null, at timestamptz not null default now());
create index hits_kind_key_at on private.hits (kind, key, at);
create index hits_at on private.hits (at);
revoke all on private.hits from public, anon, authenticated, service_role;

create or replace function private.hit_count(p_kind text, p_key text, p_window interval) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from private.hits where kind = p_kind and key = p_key and at > now() - p_window
$$;
create or replace function private.hit(p_kind text, p_key text) returns void
language sql volatile security definer set search_path = '' as $$
  delete from private.hits where at < now() - interval '2 days';
  insert into private.hits (kind, key) values (p_kind, p_key);
$$;
revoke all on function private.hit_count(text, text, interval), private.hit(text, text) from public, anon, authenticated, service_role;

-- tracking: 10 misses an hour per contact (email or phone) and per booking number
create or replace function public.track_booking(p_id text, p_contact text) returns json
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id text := upper(btrim(coalesce(p_id, '')));
  v_mail boolean := strpos(coalesce(p_contact, ''), '@') > 0;
  v_key text := case when strpos(coalesce(p_contact, ''), '@') > 0 then lower(btrim(p_contact)) else public.norm_phone(p_contact) end;
  r json;
begin
  if v_id = '' or coalesce(v_key, '') = '' or (not v_mail and v_key !~ '^[3-9][0-9]{6}$') then return null; end if;
  if private.hit_count('track:contact', v_key, interval '1 hour') >= 10 or private.hit_count('track:id', v_id, interval '1 hour') >= 10 then
    raise exception 'cf:slow';
  end if;
  select json_build_object('booking', public.booking_json(b.id), 'customer', json_build_object('name', c.name)) into r
  from public.bookings b join public.customers c on c.id = b.customer_id
  where b.id = v_id and case when v_mail then c.email is not null and c.email = v_key else c.phone = v_key end;
  if r is null then perform private.hit('track:contact', v_key); perform private.hit('track:id', v_id); end if;
  return r;
end $$;
revoke all on function public.track_booking(text, text) from public;
grant execute on function public.track_booking(text, text) to anon, authenticated, service_role;

-- claiming an email that has bookings: 5 wrong booking number + phone tries an hour per email
create or replace function public.account_check(p_email text, p_booking text, p_phone text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); v text;
begin
  if private.hit_count('claim', v_email, interval '1 hour') >= 5 then return 'slow'; end if;
  v := case
    when exists (select 1 from auth.users u where lower(u.email) = v_email) then 'exists'
    when not exists (select 1 from public.customers c where c.email = v_email) then 'new'
    when exists (select 1 from public.customers c join public.bookings b on b.customer_id = c.id
                 where c.email = v_email and c.user_id is null and b.id = upper(btrim(coalesce(p_booking, '')))
                   and c.phone = public.norm_phone(p_phone)) then 'owner'
    else 'prove' end;
  if v = 'prove' and btrim(coalesce(p_booking, '')) <> '' then perform private.hit('claim', v_email); end if;
  return v;
end $$;
revoke all on function public.account_check(text, text, text) from public, anon, authenticated;
grant execute on function public.account_check(text, text, text) to service_role;

-- new accounts (the `account` Edge Function asks before it makes one): 10 an hour per network, 60 an hour in all
create or replace function public.account_gate(p_ip text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v_ip text := left(coalesce(nullif(btrim(p_ip), ''), 'unknown'), 64);
begin
  if private.hit_count('signup', v_ip, interval '1 hour') >= 10 or private.hit_count('signup', '*', interval '1 hour') >= 60 then return 'slow'; end if;
  perform private.hit('signup', v_ip); perform private.hit('signup', '*');
  return 'ok';
end $$;
revoke all on function public.account_gate(text) from public, anon, authenticated;
grant execute on function public.account_gate(text) to service_role;

-- ---------- 5. slips: photos and PDFs only ----------
update storage.buckets set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif', 'application/pdf']
where id = 'slips';

create or replace function public.attach_my_slip(p_id text, p_path text) returns json
language plpgsql security definer set search_path = '' as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = upper(btrim(coalesce(p_id, ''))) for update;
  if not found or b.customer_id is distinct from public.link_me() then raise exception 'cf:not_found'; end if;
  if p_path is null or p_path !~ '^pending/[A-Za-z0-9._-]+$'
     or not exists (select 1 from storage.objects o where o.bucket_id = 'slips' and o.name = p_path and o.owner = auth.uid())
     or exists (select 1 from public.bookings x where x.slip_path = p_path and x.id <> b.id)
  then raise exception 'cf:invalid'; end if;
  update public.bookings set slip_path = p_path,
    notes = case when notes = '' then '' else notes || ' ' end || 'Slip uploaded online ' || to_char(public.mv_today(), 'FMDD Mon') || '.'
  where id = b.id;
  return public.booking_json(b.id);
end $$;

-- ---------- 3, 4 and 5 in create_booking ----------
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
