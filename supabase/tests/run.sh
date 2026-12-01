#!/bin/bash
# Applies the migrations + seed to a throwaway local Postgres and runs the RLS / function tests, on three databases:
#   fresh    empty: stubs, every migration, seed.sql
#   strict   fresh, with the default privileges of a new Supabase project (nothing granted by default)
#   upgrade  like the first live project: stubs, the init migration, the seed it was loaded with
#            (tests/fixtures/seed_20261119_live.sql), the newer migrations, then reset-demo.sql and seed.sql twice (the second run adds nothing)
# Needs Postgres 17 binaries (brew install postgresql@17). No Docker, nothing touches Supabase.
#   bash supabase/tests/run.sh [work-dir]
set -euo pipefail
cd "$(dirname "$0")/../.."
BIN=${PGBIN:-/opt/homebrew/opt/postgresql@17/bin}
WORK=${1:-$(mktemp -d)}
PORT=${PGPORT_TEST:-55439}
DATA="$WORK/pgdata"
INIT=supabase/migrations/20261119000000_init.sql
LATER=$(ls supabase/migrations/*.sql | grep -v "$INIT" | sort)
rm -rf "$DATA"
"$BIN/initdb" -D "$DATA" -U postgres -A trust >/dev/null
"$BIN/pg_ctl" -D "$DATA" -o "-p $PORT -c unix_socket_directories='' -c listen_addresses=127.0.0.1 -c wal_level=logical" -l "$WORK/pg.log" -w start >/dev/null
trap '"$BIN/pg_ctl" -D "$DATA" -m fast stop >/dev/null' EXIT
psql_db() { "$BIN/psql" -h 127.0.0.1 -p "$PORT" -U postgres -d "$1" -v ON_ERROR_STOP=1 -q "${@:2}"; }

for DB in fresh strict upgrade; do
  echo "== $DB database"
  psql_db postgres -c "create database $DB"
  if [ "$DB" = fresh ]; then psql_db "$DB" -f supabase/tests/stubs.sql
  else sed '/^create role /d' supabase/tests/stubs.sql | psql_db "$DB"; fi   # roles are cluster-wide
  if [ "$DB" = strict ]; then psql_db "$DB" -f supabase/tests/stubs_strict.sql; fi
  psql_db "$DB" -f "$INIT"
  if [ "$DB" = upgrade ]; then psql_db "$DB" -o /dev/null -f supabase/tests/fixtures/seed_20261119_live.sql; fi
  for m in $LATER; do psql_db "$DB" -f "$m"; done
  if [ "$DB" = upgrade ]; then psql_db "$DB" -o /dev/null -f supabase/reset-demo.sql; fi
  psql_db "$DB" -o /dev/null -f supabase/seed.sql
  if [ "$DB" = upgrade ]; then psql_db "$DB" -o /dev/null -f supabase/seed.sql; fi
  psql_db "$DB" -f supabase/tests/seed_check.sql
  psql_db "$DB" -f supabase/tests/service_role.sql
  psql_db "$DB" -f supabase/tests/books.sql
  psql_db "$DB" -f supabase/tests/hardening.sql
  psql_db "$DB" -o /dev/null -f supabase/tests/rls_and_rpc.sql
done
echo "ALL TESTS PASSED (fresh, strict and upgrade databases)"
