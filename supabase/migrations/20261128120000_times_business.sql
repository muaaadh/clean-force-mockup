-- Client feedback of 27 Nov 2026:
-- 1. Times are two hour windows from 9 am (no 8 am start): 09:00, 11:00, 14:00, 16:00 and 19:00; Fridays from 14:00.
--    Each value is the start of its window; the website shows "09:00 - 11:00" (slotHours in data.js).
-- 2. Office cleaning becomes Businesses (offices, restaurants, commercial spaces), priced by floor area in sq ft.
--    The prices stay as they were for 1 to 4 rooms; over 2,000 sq ft is "Ask for a price" (0).
--    The kind of business is a choice in the booking form and is written in the booking's notes.
update public.settings set slots = array['09:00', '11:00', '14:00', '16:00', '19:00'], friday_from = '14:00';

update public.services set name = 'Business cleaning', unit = 'Size in sq ft' where id = 'office';
update public.service_options so set name = v.name, sort = v.sort from (values
  ('r1', 'Up to 500 sq ft', 1), ('r2', '500 to 1,000 sq ft', 2), ('r3', '1,000 to 1,500 sq ft', 3), ('r4', '1,500 to 2,000 sq ft', 4)
) v (id, name, sort) where so.service_id = 'office' and so.id = v.id;
insert into public.service_options (service_id, id, name, price, sort) values ('office', 'r5', 'Over 2,000 sq ft', 0, 5)
  on conflict (service_id, id) do update set name = excluded.name, price = excluded.price, sort = excluded.sort, active = true;
