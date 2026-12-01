#!/bin/bash
# SQL on the live database through the Supabase Management API, with the Keychain token (never printed).
#   bash tools/live/sql.sh "select count(*) from public.bookings"           read only
#   bash tools/live/sql.sh --write "update public.settings set ..."         changes live data: only when the user asked
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . tools/live/live.env; set +a
EP=database/query/read-only
if [ "${1:-}" = --write ]; then EP=database/query; shift; fi
Q="${1:?give the SQL as the first argument}"
T=$(mktemp); trap 'rm -f "$T"' EXIT
python3 -I -c 'import json,sys; print(json.dumps({"query": sys.argv[1]}))' "$Q" > "$T"
printf 'header = "Authorization: Bearer %s"\n' "$(security find-generic-password -s cleanforce-supabase -w)" |
  curl -sS -K - -X POST -H 'Content-Type: application/json' --data-binary @"$T" "https://api.supabase.com/v1/projects/$SUPABASE_REF/$EP"
echo
