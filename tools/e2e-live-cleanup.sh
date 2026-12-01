#!/bin/bash
# Removes what tools/e2e-live.mjs creates: customers with the test phone 7654321 or a live.*@example.com email,
# their bookings, payments, documents and slip files, and the test sign-in accounts. Uses the Keychain token cleanforce-supabase.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . tools/live/live.env; set +a
api() { m=$1; u=$2; shift 2; printf 'header = "Authorization: Bearer %s"\n' "$(security find-generic-password -s cleanforce-supabase -w)" | curl -sS -K - -X "$m" -H 'Content-Type: application/json' "https://api.supabase.com/v1/projects/$SUPABASE_REF/$u" "$@"; }
sql() { t=$(mktemp); python3 -I -c 'import json,sys; print(json.dumps({"query":sys.argv[1]}))' "$1" > "$t"; api POST database/query --data-binary @"$t"; rm -f "$t"; }
WHO="select id from public.customers where phone = '7654321' or email like 'live.%@example.com'"
# slips of the test customers' bookings only
PATHS=$(sql "select coalesce(json_agg(slip_path), '[]'::json) as p from public.bookings where slip_path is not null and customer_id in ($WHO)" | python3 -I -c 'import json,sys; print(json.dumps({"prefixes": json.load(sys.stdin)[0]["p"]}))')
SK=$(api GET 'api-keys?reveal=true' | python3 -I -c 'import sys,json; print([k["api_key"] for k in json.load(sys.stdin) if k.get("type")=="secret"][0])')
printf 'header = "apikey: %s"\nheader = "Authorization: Bearer %s"\n' "$SK" "$SK" | curl -sS -K - -X DELETE -H 'Content-Type: application/json' -d "$PATHS" "https://$SUPABASE_REF.supabase.co/storage/v1/object/slips" >/dev/null
sql "delete from public.teams where name = 'Live test crew';
delete from public.blocks where note = 'Live test';
delete from public.documents where email like 'live.%@example.com';
delete from public.expenses where vendor = 'Live test';
delete from public.bookings where customer_id in ($WHO);
delete from public.customers where phone = '7654321' or email like 'live.%@example.com';
delete from auth.users where email like 'live.%@example.com';" >/dev/null
echo "cleaned up: $PATHS"
