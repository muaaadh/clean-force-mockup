-- Clean Force: crew sets managed in the admin and hidden from the public; confirmed means paid; sign in to book; live schedule.

-- ---------- crews: one to start with, staff add more ----------
alter table public.teams add column members text not null default '';
update public.teams set name = 'Crew 1', lead = '', active = true where id = 'A';
update public.teams set lead = '', active = false where id <> 'A';
drop policy "anyone reads" on public.teams;
revoke select on public.teams from anon;
create policy "staff reads" on public.teams for select to authenticated using (public.is_staff());
alter publication supabase_realtime add table public.teams;

-- the public only learns that a time is taken, never how many crews there are or how many jobs they have
create or replace function public.slot_full(p_from date, p_to date, p_exclude text default null)
returns table (date date, slot text)
language sql stable security definer set search_path = '' as $$
  select b.date, b.slot from public.bookings b
  where b.status <> 'cancelled' and b.date between p_from and least(p_to, p_from + 120)
    and (p_exclude is null or b.id <> p_exclude or b.customer_id is distinct from public.my_customer_id())
  group by b.date, b.slot having count(*) >= (select count(*) from public.teams where active)
$$;
revoke all on function public.slot_full(date, date, text) from public;
grant execute on function public.slot_full(date, date, text) to anon, authenticated;
revoke all on function public.slot_counts(date, date) from public, anon, authenticated;

-- which crew does a job is for staff only
create or replace function public.booking_json(p_id text) returns json
language sql stable set search_path = '' as $$
  select json_build_object(
    'id', b.id, 'customerId', b.customer_id, 'service', b.service, 'option', b.option, 'addons', b.addons,
    'price', b.price, 'date', to_char(b.date, 'YYYY-MM-DD'), 'slot', b.slot, 'area', b.area, 'address', b.address,
    'status', b.status, 'team', case when public.is_staff() then coalesce(b.team, '') else '' end, 'method', b.method,
    'payments', coalesce((select json_agg(json_build_object('amt', p.amt, 'date', to_char(p.paid_on, 'YYYY-MM-DD'), 'method', p.method) order by p.paid_on, p.id)
                          from public.payments p where p.booking_id = b.id), '[]'::json),
    'source', b.source, 'created', to_char(b.created, 'YYYY-MM-DD'), 'notes', b.notes, 'slip', b.slip_path is not null)
  from public.bookings b where b.id = p_id
$$;

-- ---------- confirmed means paid: moving a booking on records what is left to pay ----------
create or replace function public.bookings_paid() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_due int;
begin
  if new.status in ('confirmed', 'onway', 'cleaning', 'done') and new.status is distinct from old.status and public.is_staff() then
    v_due := new.price - coalesce((select sum(amt) from public.payments where booking_id = new.id), 0);
    if v_due > 0 then insert into public.payments (booking_id, amt, method) values (new.id, v_due, new.method); end if;
  end if;
  return new;
end $$;
create trigger bookings_paid after update of status on public.bookings for each row execute function public.bookings_paid();
revoke all on function public.bookings_paid() from public, anon, authenticated;

-- ---------- customers sign in to book ----------
create or replace function public.bookings_guest_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() in ('anon', 'authenticated') and not public.is_staff() and not exists (
    select 1 from public.customers c where c.id = new.customer_id and c.user_id = auth.uid()) then
    raise exception 'cf:sign_in';
  end if;
  return new;
end $$;
revoke all on function public.bookings_guest_guard() from public, anon, authenticated;

-- ---------- live schedule: open pages hear that something changed, without any booking data ----------
create table public.schedule_tick (id boolean primary key default true check (id), at timestamptz not null default now());
insert into public.schedule_tick default values;
alter table public.schedule_tick enable row level security;
create policy "anyone reads" on public.schedule_tick for select to anon, authenticated using (true);
revoke all on public.schedule_tick from anon, authenticated;
grant select on public.schedule_tick to anon, authenticated;
create or replace function public.schedule_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin update public.schedule_tick set at = clock_timestamp() where id; return null; end $$;
revoke all on function public.schedule_changed() from public, anon, authenticated;
create trigger schedule_changed after insert or delete or update of date, slot, status on public.bookings for each statement execute function public.schedule_changed();
create trigger schedule_changed after insert or delete or update on public.blocks for each statement execute function public.schedule_changed();
create trigger schedule_changed after insert or delete or update on public.teams for each statement execute function public.schedule_changed();
create trigger schedule_changed after insert or delete or update on public.price_overrides for each statement execute function public.schedule_changed();
alter publication supabase_realtime add table public.schedule_tick;
