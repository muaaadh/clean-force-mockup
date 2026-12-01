-- DEMO / STAGING ONLY. Empties customers, bookings, payments and closed days so seed.sql can load fresh sample data.
-- Staff logins (auth.users, public.staff), prices and settings are kept. Never run this on the real launch database.
\set ON_ERROR_STOP 1
begin;
truncate public.documents, public.expenses, public.payments, public.bookings, public.customers, public.blocks restart identity cascade;
select setval('public.customer_seq', 100, false), setval('public.booking_seq', 1001, false), setval('public.quote_seq', 1001, false), setval('public.invoice_seq', 1001, false);
commit;
