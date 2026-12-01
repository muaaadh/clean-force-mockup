#!/bin/bash
# The live test with its settings: logins from the Keychain, then the clean up.   bash tools/e2e-live.sh [webkit]
set -uo pipefail
cd "$(dirname "$0")/.."
set -a; . tools/live/live.env; set +a
export BASE="${BASE:-$SITE_URL/}" STAFF_EMAIL=office@cleanforce.mv STAFF_PASSWORD="$(security find-generic-password -s cleanforce-staff -w)"
node "${E2E_DIR:-tools}/e2e-live.mjs" "$@"; r=$?
bash tools/e2e-live-cleanup.sh; exit $r
