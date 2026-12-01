#!/bin/bash
# Deploy site/ to the client's Vercel project with the live Supabase config.
# The repo's own config.js keeps the browser-only demo (backend 'local'); this copy points at Supabase.
#   bash tools/deploy-vercel.sh          production
#   bash tools/deploy-vercel.sh preview  preview URL only
# Settings: tools/live/live.env (nothing secret). The Vercel token comes from VERCEL_TOKEN or the Keychain item cleanforce-vercel.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . tools/live/live.env; set +a
: "${SUPABASE_REF:?}" "${SUPABASE_ANON_KEY:?}" "${SITE_URL:?}" "${VERCEL_ORG_ID:?}" "${VERCEL_PROJECT_ID:?}"
export VERCEL_TOKEN="${VERCEL_TOKEN:-$(security find-generic-password -s cleanforce-vercel -w)}"

# outside the project: this folder syncs to OneDrive
OUT="$(mktemp -d)/cleanforce"; trap 'rm -rf "$(dirname "$OUT")"' EXIT
mkdir -p "$OUT"
rsync -rc --exclude .vercel --exclude .DS_Store --exclude _logo-test.html site/ "$OUT/"
cat > "$OUT/assets/js/config.js" <<CONF
/* Live: Supabase project $SUPABASE_REF. Written by tools/deploy-vercel.sh. */
window.CF_CONFIG = {
  backend: 'supabase',
  emailCodes: ${EMAIL_CODES:-false},
  supabaseUrl: 'https://$SUPABASE_REF.supabase.co',
  supabaseAnonKey: '$SUPABASE_ANON_KEY',
  supabaseJs: '/assets/vendor/supabase-2.49.4.min.js'
};
CONF
cp tools/live/404.html "$OUT/404.html"
printf 'User-agent: *\nDisallow: /admin/\nDisallow: /account.html\nDisallow: /track.html\n\nSitemap: %s/sitemap.xml\n' "$SITE_URL" > "$OUT/robots.txt"
{ echo '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'; for p in "" services.html schedule.html book.html; do echo "<url><loc>$SITE_URL/$p</loc></url>"; done; echo '</urlset>'; } > "$OUT/sitemap.xml"
# the live address in the link previews
find "$OUT" -maxdepth 1 -name '*.html' -exec sed -i '' "s#https://muaaadh.github.io/clean-force-mockup/#$SITE_URL/#g" {} +

# a version on every script and stylesheet: a cached old script must never talk to a newer database
V=$(cat "$OUT"/assets/js/*.js "$OUT"/assets/css/*.css "$OUT"/admin/*.js "$OUT"/admin/*.css | shasum | cut -c1-8)
find "$OUT" -name '*.html' -exec sed -i '' -E "s#(src|href)=\"((/|\.\./)?(assets/(js|css)/|admin\.)[a-z-]*\.?(js|css))\"#\1=\"\2?v=$V\"#g" {} +
sed -i '' "s#'store-supabase.js'#'store-supabase.js?v=$V'#" "$OUT/assets/js/store.js"
sed -i '' -e 's# value="admin" autocomplete="username"# autocomplete="username"#' -e 's# value="cleanforce" autocomplete="current-password"# autocomplete="current-password"#' "$OUT/admin/index.html"
if grep -q 'value="cleanforce"' "$OUT/admin/index.html"; then echo "demo password left in the admin"; exit 1; fi
# open the database connection and fetch the scripts that use it at once, not one after another
HEADX="<link rel=\"preconnect\" href=\"https://$SUPABASE_REF.supabase.co\" crossorigin><link rel=\"preload\" as=\"script\" href=\"/assets/vendor/supabase-2.49.4.min.js\"><link rel=\"preload\" as=\"script\" href=\"/assets/js/store-supabase.js?v=$V\">"
find "$OUT" -name '*.html' -exec sed -i '' "s#</head>#$HEADX</head>#" {} +
# scripts and stylesheets are cached for a year (vercel.json): every one must carry this deploy's ?v=
if grep -rhoE '(src|href)="[^"]*(assets/(js|css)/[a-z.-]*|admin)\.(js|css)[^"]*"' "$OUT" --include='*.html' | grep -v '?v=' | grep -q .; then echo "a script or stylesheet without ?v="; exit 1; fi
if grep -rq 'muaaadh.github.io' "$OUT" --include='*.html'; then echo "old address left in a page"; exit 1; fi

cd "$OUT"
if [ "${1:-prod}" = preview ]; then vercel deploy --yes; else vercel deploy --prod --yes; fi
