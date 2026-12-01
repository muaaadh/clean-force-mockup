-- Clean Force: quotes, invoices and expenses (staff only), and password accounts.

-- ---------- quotes and invoices ----------
create sequence public.quote_seq start 1001;
create sequence public.invoice_seq start 1001;
create table public.documents (
  id text primary key,
  kind text not null check (kind in ('quote', 'invoice')),
  customer_id text references public.customers (id) on update cascade on delete set null,
  booking_id text references public.bookings (id) on update cascade on delete set null,
  name text not null check (btrim(name) <> ''),
  email text not null default '',
  phone text not null default '',
  address text not null default '',
  date date not null default public.mv_today(),
  due date not null default public.mv_today() + 14,
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) > 0),
  discount int not null default 0 check (discount >= 0),
  notes text not null default '',
  status text not null check ((kind = 'quote' and status in ('draft', 'sent', 'accepted', 'declined')) or (kind = 'invoice' and status in ('unpaid', 'paid', 'void'))),
  paid_on date,
  method text check (method in ('cash', 'transfer')),
  created_at timestamptz not null default now()
);
-- a booking has at most one live invoice
create unique index documents_one_invoice on public.documents (booking_id) where kind = 'invoice' and status <> 'void';
create index documents_customer on public.documents (customer_id);

-- numbers are given by the database, never by the browser
create or replace function public.documents_number() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.id := case when new.kind = 'quote' then 'Q-' || nextval('public.quote_seq') else 'INV-' || nextval('public.invoice_seq') end;
  return new;
end $$;
create trigger documents_number before insert on public.documents for each row execute function public.documents_number();
revoke all on function public.documents_number() from public, anon, authenticated;

-- ---------- expenses ----------
create table public.expenses (
  id bigint generated always as identity primary key,
  date date not null default public.mv_today(),
  category text not null check (btrim(category) <> ''),
  vendor text not null default '',
  note text not null default '',
  amt int not null check (amt > 0),
  method text not null default 'cash' check (method in ('cash', 'transfer')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index expenses_date on public.expenses (date);

alter table public.documents enable row level security;
alter table public.expenses enable row level security;
create policy "staff only" on public.documents for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy "staff only" on public.expenses for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.documents, public.expenses from anon, authenticated;
revoke all on sequence public.quote_seq, public.invoice_seq from anon, authenticated;
grant select, insert, update, delete on public.documents, public.expenses to authenticated;
alter publication supabase_realtime add table public.documents, public.expenses;

-- ---------- password accounts ----------
-- The `account` Edge Function (service role) creates the login. An email that already has bookings but no login is only
-- handed over to someone who knows one of its booking numbers and the phone on it.
create or replace function public.account_check(p_email text, p_booking text, p_phone text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from auth.users u where lower(u.email) = lower(btrim(p_email))) then 'exists'
    when not exists (select 1 from public.customers c where c.email = lower(btrim(p_email))) then 'new'
    when exists (select 1 from public.customers c join public.bookings b on b.customer_id = c.id
                 where c.email = lower(btrim(p_email)) and c.user_id is null and b.id = upper(btrim(coalesce(p_booking, '')))
                   and c.phone = public.norm_phone(p_phone)) then 'owner'
    else 'prove' end
$$;
revoke all on function public.account_check(text, text, text) from public, anon, authenticated;
grant execute on function public.account_check(text, text, text) to service_role;

-- A guest can't book onto someone's account by typing its email: they sign in first. (Password accounts have not proved
-- they own the inbox, so a guest's booking must never land in one.)
create or replace function public.bookings_guest_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.source = 'web' and not public.is_staff() and exists (
    select 1 from public.customers c where c.id = new.customer_id and (
      (c.user_id is not null and c.user_id is distinct from auth.uid())
      or (c.user_id is null and c.email is not null and exists (
        select 1 from auth.users u where lower(u.email) = c.email and u.email_confirmed_at is not null and u.id is distinct from auth.uid())))
  ) and auth.role() is not null and auth.role() <> 'service_role' then
    raise exception 'cf:sign_in';
  end if;
  return new;
end $$;
create trigger bookings_guest_guard before insert on public.bookings for each row execute function public.bookings_guest_guard();
revoke all on function public.bookings_guest_guard() from public, anon, authenticated;
