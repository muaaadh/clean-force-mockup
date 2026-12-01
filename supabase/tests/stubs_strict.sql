-- The default privileges of a Supabase project made after Oct 2026, on top of stubs.sql: new tables, sequences and functions
-- in public are NOT handed to anon, authenticated or service_role. Catches a missing grant in a migration.
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;
alter default privileges revoke execute on functions from public;
