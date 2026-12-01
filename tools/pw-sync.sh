#!/bin/bash
# A place to run the browser tests: playwright-core next to a copy of tools/, outside OneDrive.
# The tests import 'playwright-core' and name a browser folder (chromium-1243, webkit-2370); the copy points them at the
# browsers installed on this Mac. Run it again after changing a test. Prints the folder.
#   PW=$(bash tools/pw-sync.sh); cd "$PW"; node tools/serve.mjs site 8091 & node tools/e2e.mjs [webkit]
set -euo pipefail
W="$(cd "$(dirname "$0")/.." && pwd)"
R="${CF_PW:-$HOME/.cache/cleanforce-pw}"
mkdir -p "$R"
if [ ! -d "$R/node_modules/playwright-core" ]; then (cd "$R" && npm init -y >/dev/null && npm i playwright-core@1.65.1 >/dev/null); fi
B="$HOME/Library/Caches/ms-playwright"
C=$(ls -d "$B"/chromium-[0-9]* 2>/dev/null | sed 's#.*/##' | sort -t- -k2 -n | tail -1)
K=$(ls -d "$B"/webkit-[0-9]* 2>/dev/null | sed 's#.*/##' | sort -t- -k2 -n | tail -1)
if [ -z "$C" ] || [ -z "$K" ]; then echo "no browsers yet: (cd $R && npx playwright-core install chromium webkit)" >&2; exit 1; fi
rm -rf "${R:?}/tools"
cp -R "$W/tools" "$R/tools"
ln -sfn "$W/site" "$R/site"
ln -sfn "$W/supabase" "$R/supabase"
sed -i '' -e "s/chromium-[0-9]\{4\}/$C/g" -e "s/webkit-[0-9]\{4\}/$K/g" "$R"/tools/*.mjs
echo "$R"
