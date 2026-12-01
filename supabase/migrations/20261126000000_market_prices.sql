-- Prices of 25 Nov 2026: sofa from Clean Force's own flyer, the rest at market price. Price 0 = not priced yet: the website
-- shows "Ask for a price" and only staff can book it. Bookings already made keep the price they were made at.
alter table public.service_options add column active boolean not null default true;
alter table public.addons add column active boolean not null default true;
update public.addons set active = false;
update public.service_options so set name = v.name, price = v.price, sort = v.sort from (values
  ('home', '1br', '1 bedroom', 0, 1), ('home', '2br', '2 bedrooms', 0, 2), ('home', '3br', '3 bedrooms', 0, 3),
  ('deep', '1br', '1 bedroom', 700, 1), ('deep', '2br', '2 bedrooms', 1100, 2), ('deep', '3br', '3 bedrooms', 1400, 3),
  ('move', '1br', '1 bedroom', 700, 1), ('move', '2br', '2 bedrooms', 1100, 2), ('move', '3br', '3 bedrooms', 1400, 3),
  ('sofa', '3s', '3 seats', 700, 1), ('sofa', '5s', '5 seats', 1150, 3), ('sofa', '7s', '7 seats', 1650, 5),
  ('bath', 'b1', '1 bathroom', 0, 1), ('bath', 'bk', 'Kitchen', 0, 2), ('bath', 'b2k', '2 bathrooms + kitchen', 0, 3),
  ('monthly', '1br', '1 room', 1000, 1), ('monthly', '2br', '2 rooms', 2000, 2), ('monthly', '3br', '3 rooms', 2500, 3)
) v (service_id, id, name, price, sort) where so.service_id = v.service_id and so.id = v.id;
insert into public.service_options (service_id, id, name, price, sort) values
  ('sofa', '4s', '4 seats', 900, 2), ('sofa', '6s', '6 seats', 1400, 4), ('sofa', '8s', '8 seats', 1900, 6),
  ('office', 'r1', '1 room', 600, 1), ('office', 'r2', '2 rooms', 1000, 2), ('office', 'r3', '3 rooms', 1300, 3), ('office', 'r4', '4 rooms', 1500, 4);
update public.service_options set active = false where service_id = 'office' and id in ('o1', 'o3', 'o5');
delete from public.price_overrides; -- placeholder changes, if any

create or replace function public.bookings_guest_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() in ('anon', 'authenticated') and not public.is_staff() then
    if not exists (select 1 from public.customers c where c.id = new.customer_id and c.user_id = auth.uid()) then
      raise exception 'cf:sign_in';
    end if;
    if new.price <= 0 or exists (select 1 from public.service_options so where so.service_id = new.service and so.id = new.option and not so.active)
       or exists (select 1 from public.addons a where a.id = any (new.addons) and not a.active) then
      raise exception 'cf:invalid';
    end if;
  end if;
  return new;
end $$;
