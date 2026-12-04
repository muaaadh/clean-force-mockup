# Clean Force website

Booking website, customer portal and staff admin for Clean Force, a cleaning company in Malé, Hulhumalé and Vilimalé (Maldives). A Dheemi client. Live at https://cleanforcemv.com (admin at `/admin/`). It has had real customers since 27 Nov 2026.

- `NOTES.md`: what changed and why, newest first, and what the client still has to confirm. Read the top before changing anything.
- `DEPLOY.md`: the live setup, secrets and what is left before launch.
- The client handover doc: https://claude.ai/artifact/TMmQyCzM6kZYubtBQET5Hh

## Layout

| Path | What |
|---|---|
| `tools/pages/*.html` | Source of the public pages. `python3 tools/build.py` writes `site/*.html` with the shared head, header and footers. Edit these, never the built `site/*.html` |
| `site/` | The static site (no build step for scripts or styles). `site/admin/` is the staff admin |
| `site/assets/js/data.js` | The catalogue: services, sizes, prices, hours, time windows, what's included, extras |
| `site/assets/js/store.js` | Shared helpers and the demo backend (browser storage). `store-supabase.js` is the live backend with the same functions |
| `site/assets/js/config.js` | `backend: 'local'` (demo). The deploy script writes the live one; never commit live values here |
| `supabase/migrations/` | Schema, row level security, functions (booking, prices and slot rules run in the database), realtime, storage |
| `supabase/functions/` | `account` (customer sign up, with limits) and `notify` (booking emails through Resend) |
| `supabase/tests/` | Database tests: `run.sh`, `rls_and_rpc.sql`, `books.sql`, `hardening.sql`, `service_role.sql` |
| `tools/` | Browser tests, the deploy script, `tools/live/live.env` (live settings, nothing secret) |
| `ref/` | Screenshots and originals (`ref/img-originals/`). `demo code/` is a copy of a competitor's site, never publish it |

Code: GitHub `muaaadh/clean-force-mockup`, branch `main` (public). Work in a clone outside OneDrive: git inside a synced folder causes conflicts. The OneDrive folder (`Dheemi/Clients/Clean Force/web`) also keeps what git leaves out: the client's raw videos and photos and `demo code/`. The repo is public: never commit secrets, customer data or `demo code/`. Commit or push only when the user asks.

## Commands

```sh
python3 tools/build.py                       # after editing tools/pages/
bash supabase/tests/run.sh                   # database tests on three throwaway Postgres 17 databases (fresh, strict, upgrade)
node tools/test-supabase-driver.mjs          # the live backend against a fake client

PW=$(bash tools/pw-sync.sh)                  # browser tests run from a copy outside OneDrive (playwright-core + installed browsers)
cd "$PW"; node tools/serve.mjs site 8091 & node tools/serve.mjs site 8093 &   # demo site; the PDF test uses 8093
for e in chromium webkit; do for t in e2e e2e-admin e2e-pdf e2e-bugs; do node tools/$t.mjs $e; done; done
E2E_DIR="$PW/tools" bash tools/e2e-live.sh [webkit]   # the live site: makes a real booking for a moment, then cleans up
bash tools/live/sql.sh "select count(*) from public.bookings"   # read only SQL on the live database (--write to change data)
```

Expected (3 Dec 2026, after v15): database all pass, driver 17, e2e 54, admin 103, PDF 13, bugs 39, live 48, in both browsers.

Deploy (the user has asked for changes to go live once tested):

```sh
export SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s cleanforce-supabase -w)"
supabase db push --remote --dry-run          # then --yes
supabase functions deploy notify account --remote=fgwnwvwxwhtnvamssomw --no-verify-jwt --use-api --yes
bash tools/deploy-vercel.sh                  # builds a temp copy: live config, ?v= on every script, preconnect, robots, sitemap
```

## Rules that are easy to break

- `data.js` and the database must agree. Prices, sizes, extras, time windows (`slots`) and Friday start live in both. Change them with a new migration and in `data.js` together; the database checks every booking and works out the price itself.
- Price 0 means "Ask for a price": shown, never bookable online.
- Start times and clashes: `slots` are start times (09:00, 11:00, 14:00, 16:00, 19:00). A job keeps its crew for its minutes (`service_options.minutes`; in `data.js` the most of `h`, or the office's own from the admin) plus the gap (`gap`, `settings.gap_minutes`, 1 hour). A time is free only while fewer jobs than active crews overlap that stretch (`CF.slotFit` and the database's `slot_fit` must agree). Waiting requests count. Customers see start and finish (`CF.slotLabel(slot, minutes)`, `CF.bookingTime(b)`)
- Closed on Fridays: `fridayFrom` / `friday_from` is '24:00', so no Friday time is open. A time such as '14:00' opens Fridays from then; change `data.js` and the database together.
- Bank details live only in `public.settings` (set with `tools/live/sql.sh --write`), never in a migration or `data.js` (the demo's sample account there is for the tests).
- `kinds` on a service: Businesses (`office`) asks Office / Restaurant / Commercial space and writes it in the booking notes; Mattress & rugs (`mattress`) uses the kind to pick which sizes show. Each kind has its own what's included list (`scope`).
- Counted extras (`per: true`, dining chairs): one entry per item in `addons`. Show them with `CF.addonText` / `CF.addonCounts`, never by listing `addons` directly.
- Customers never see crew names, job counts or staff notes. The home page must not name crews.
- Scripts and styles are cached for a year: always deploy with `tools/deploy-vercel.sh` (it adds `?v=` and stops if one is missing). Images and videos are cached for a week: replace one under a new file name.
- The live database has real customers. Never empty it. `tools/e2e-live-cleanup.sh` only removes test data (phone 7654321, `live.*@example.com`).
- Client-facing text: short plain sentences. Draft text the client has not confirmed goes on the checklist in `NOTES.md` and the handover doc.

## A new computer

The code is on GitHub and the raw client files on OneDrive, but these stay behind on the old Mac and must be set up again:

1. Code: `gh repo clone muaaadh/clean-force-mockup ~/Code/clean-force-mockup` (outside OneDrive), and work there. The MacBook Pro set up in Dec 2026 uses that path.
2. Tools: `brew install node postgresql@17 poppler ffmpeg supabase/tap/supabase` and `npm i -g vercel`. Browsers for the tests: `bash tools/pw-sync.sh` (if it says no browsers: `cd ~/.cache/cleanforce-pw && npx playwright-core install chromium webkit`).
3. Keychain: make new tokens rather than copying the old ones (the old ones were pasted in chat), then revoke the old ones:
   - Supabase: an access token from the account that owns the project, then `security add-generic-password -s cleanforce-supabase -a cleanforce -w` (paste it at the prompt)
   - Vercel: a token from the client's Vercel account, `security add-generic-password -s cleanforce-vercel -a cleanforce -w`
   - Admin password: `security add-generic-password -s cleanforce-staff -a office@cleanforce.mv -w` (or set a new one with Change password in the admin)
4. `supabase link --project-ref fgwnwvwxwhtnvamssomw` once, in the clone.
5. Claude Code's own memory of this project does not move; this file and `NOTES.md` carry it.

## Accounts and secrets

- The live accounts are the client's: Supabase project `fgwnwvwxwhtnvamssomw` (Seoul, Free plan), Vercel team `cleanforcemv-4339` (project `cleanforce`), the domain at GoDaddy.
- Tokens are in this Mac's Keychain: `cleanforce-supabase`, `cleanforce-vercel`, `cleanforce-staff` (the admin password). Read them only inside a command, e.g. `SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s cleanforce-supabase -w)"`. Never print them, never write them into the project.
- Never print the Management API's `GET .../postgrest` answer: it contains the JWT secret.
- The claude.ai Supabase connector cannot see this project; use the CLI or the Management API with the token. Supabase CLI 3 works on a local stack unless given `--remote`.
- Changing Supabase Auth settings can be blocked by the permission check; ask the user.
