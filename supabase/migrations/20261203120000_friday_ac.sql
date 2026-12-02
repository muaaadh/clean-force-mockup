-- Client requests of 2 Dec 2026:
-- 1. Closed on Fridays. No time window starts at or after 24:00, so slot_problem() answers 'friday' for every Friday time.
--    (A time such as '14:00' would open Fridays from then again.) data.js has the same value (fridayFrom).
-- 2. AC service, prices from the client's flyer. A price is per AC unit; more units go in the booking note.
-- The bank account is not set here: it is the office's own setting, changed with an update on public.settings (DEPLOY.md).
update public.settings set friday_from = '24:00';

insert into public.services (id, name, unit, monthly, sort) values ('ac', 'AC service', 'What do you need', false, 9)
  on conflict (id) do update set name = excluded.name, unit = excluded.unit, active = true;
insert into public.service_options (service_id, id, name, price, sort) values
  ('ac', 'a1', 'Full service', 800, 1), ('ac', 'a2', 'Indoor unit service', 600, 2),
  ('ac', 'a3', 'Gas filling, half', 400, 3), ('ac', 'a4', 'Gas filling, full', 800, 4),
  ('ac', 'a5', 'Water leakage fixing', 300, 5), ('ac', 'a6', 'Installation', 800, 6), ('ac', 'a7', 'Relocation', 1000, 7)
  on conflict (service_id, id) do update set name = excluded.name, price = excluded.price, sort = excluded.sort, active = true;
