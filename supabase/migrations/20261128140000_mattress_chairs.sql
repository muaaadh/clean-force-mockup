-- Client feedback of 28 Nov 2026:
-- 1. Mattress and rug cleaning. Mattress prices from the client's "Deep Mattress Detox" flyer, rug prices from the client.
--    One service with two kinds (the booking form asks Mattress or Rug, then the size).
-- 2. Dining chairs under sofa cleaning: 100 MVR a chair. A booking lists the extra once per chair
--    (addons = {chair,chair,chair}); create_booking already adds up every entry, so three chairs cost 300 MVR.
insert into public.services (id, name, unit, monthly, sort) values ('mattress', 'Mattress and rug cleaning', 'Size', false, 5)
  on conflict (id) do update set name = excluded.name, unit = excluded.unit, active = true;
insert into public.service_options (service_id, id, name, price, sort) values
  ('mattress', 'm1', 'Single mattress', 500, 1), ('mattress', 'm2', 'Double mattress', 650, 2),
  ('mattress', 'm3', 'Queen mattress', 800, 3), ('mattress', 'm4', 'King mattress', 1000, 4),
  ('mattress', 'g1', 'Regular rug', 700, 5), ('mattress', 'g2', 'Medium rug', 900, 6), ('mattress', 'g3', 'Large rug', 1100, 7)
  on conflict (service_id, id) do update set name = excluded.name, price = excluded.price, sort = excluded.sort, active = true;
insert into public.addons (id, name, price, sort, active) values ('chair', 'Dining chair', 100, 5, true)
  on conflict (id) do update set name = excluded.name, price = excluded.price, active = true;

-- booking emails: "3 x Dining chair" instead of the name once
create or replace function public.booking_notice(p_id text) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'id', b.id, 'status', b.status, 'date', to_char(b.date, 'YYYY-MM-DD'), 'slot', b.slot,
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
