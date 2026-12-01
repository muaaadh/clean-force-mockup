# Moving Clean Force to Vercel + Supabase

The site is plain HTML, CSS and JavaScript in `site/`. There is no build step. One setting in `site/assets/js/config.js` decides where the data lives:

- `backend: 'local'` is the demo. Every visitor gets their own sample data in their browser.
- `backend: 'supabase'` is the live system. The website, the customer portal and the admin all share one database.

Nothing else in the pages changes between the two. `assets/js/store.js` runs the demo; `assets/js/store-supabase.js` talks to Supabase with the same functions.

## Current live setup (2026-11-26, the client's own accounts)

| | |
|---|---|
| Site | https://cleanforcemv.com (Vercel team `cleanforcemv-4339`, project `cleanforce`). `www.` and `cleanforcemv.vercel.app` redirect to it |
| Admin | https://cleanforcemv.com/admin/ , staff login `office@cleanforce.mv` (not a real inbox), password in the Keychain; Change password is in the admin's side bar |
| Database | Supabase ref `fgwnwvwxwhtnvamssomw`, Seoul (ap-northeast-2), started empty: no sample customers or bookings |
| Earlier demo | https://cleanforce-mv.vercel.app on `xwctelxxkdsvxlimuaya` (muaaadh's accounts), not touched; it still has the bugs fixed on 26 Nov |

- Settings (nothing secret): `tools/live/live.env`. Secrets are in this Mac's Keychain: `cleanforce-supabase` and `cleanforce-vercel` (access tokens), `cleanforce-staff` (the staff password). Read one with `security find-generic-password -s cleanforce-staff -w`.
- Deploy: `bash tools/deploy-vercel.sh` (or `preview`). It builds in a temp folder, writes the live `config.js`, robots, sitemap and 404, and puts the live address in the link previews.
- Supabase CLI 3 works on the local stack unless told otherwise: `SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s cleanforce-supabase -w)" supabase db push --remote`. Functions: `supabase functions deploy notify account --remote=fgwnwvwxwhtnvamssomw --no-verify-jwt --use-api`.
- Tests: `bash tools/e2e-live.sh [webkit]` clicks through the live site and cleans up after itself. Run it before launch only: it makes a booking and closes a time for a moment. Each run also counts towards the new-account limit below.
- Sign in: customers use email and password. Public sign up in Supabase Auth is off (`disable_signup`); accounts are made by the `account` function. An account does not prove the person owns the inbox until codes are on.
- Security (migration `20261126140000_security_hardening.sql`, checked from outside on 26 Nov 2026: 117 checks):
  - Booking numbers are random six digits (CF-482913), not a count, so nobody can walk through them.
  - Limits, kept in `private.hits` for two days: tracking allows 10 misses an hour per phone or email and per booking number ("Too many tries"). Claiming an email that has bookings allows 5 wrong booking number + phone tries an hour. New accounts are capped at 10 an hour per network and 60 an hour in all.
  - A customer can have 3 requests waiting and make 6 bookings a day; more go through the office (`cf:too_many`).
  - Staff booking by phone never picks a customer who made their own account (that phone is whatever they typed). The admin says "This phone is on the online account of ..." and staff use the email instead.
  - Slips: photos (JPG, PNG, WebP, HEIC, GIF) and PDF only, 10 MB, the customer's own upload, one booking per slip.
  - Direct database connections need SSL. Realtime sends visitors and customers no rows of other people.
  - Still open: a captcha on sign up (needs a free Cloudflare Turnstile key from the client), leaked password checks (Supabase Pro), and inbox proof (emailed codes, after Resend).

### Still to set before launch

1. Bank account (until then the site, PDFs and emails say "We send you our bank details"):
   `update public.settings set bank_name = '...', bank_account = '...', bank_holder = '...';`
2. Emails: verify a domain in Resend, then add the function secret `MAIL_FROM` ('Clean Force <bookings@domain>'). The key, `NOTIFY_SECRET`, `SITE_URL` and the database hook are in place; until then `notify` answers "skipped".
3. Emailed codes (after 2): SMTP and templates from `supabase/AUTH-EMAIL.md`, `disable_signup` false, `EMAIL_CODES=true` in `live.env`, deploy.
4. Domain: done 26 Nov. `cleanforcemv.com` at GoDaddy: A `@` 76.76.21.21, CNAME `www` cname.vercel-dns.com. `SITE_URL` (live.env and the function secret), Supabase Auth Site URL and redirect list point at it.

## Earlier setup (2026-11-20)

| | |
|---|---|
| Site | https://cleanforce-mv.vercel.app (Vercel project `clean-force`, scope `muaaadhs-projects`, account muaaadh) |
| Admin | https://cleanforce-mv.vercel.app/admin/ , staff login `office@cleanforce.mv`, password in `.env` |
| Database | Supabase project `clean-force`, ref `xwctelxxkdsvxlimuaya`, Mumbai (ap-south-1), in muaaadh's Org |
| Demo | GitHub Pages stays the browser-only demo: https://muaaadh.github.io/clean-force-mockup/ |

- Secrets live only in `~/cleanforce-mockup/.env` (git-ignored): database password, anon and service role keys, staff email and password.
- The database has the demo seed loaded (about 60 customers, 300 bookings). Before the real launch, empty `customers`, `bookings` and `payments`.
- Customers sign in with email and password (Edge Function `account`, 2026-11-23). Emailed codes and booking emails stay off until Resend is connected (`supabase/AUTH-EMAIL.md`); then set `EMAIL_CODES=true` in `.env` and redeploy.
- Booking emails: the `notify` Edge Function is deployed and the database trigger is on (`private.app_settings`). It answers "skipped" until `RESEND_API_KEY` and `MAIL_FROM` are set: `supabase secrets set --project-ref xwctelxxkdsvxlimuaya RESEND_API_KEY=re_... MAIL_FROM='Clean Force <bookings@domain>'`. It never mails @example.com addresses (the demo data).
- Demo data: `supabase/reset-demo.sql` then `supabase/seed.sql` reloads the sample customers, bookings and closed days. Demo only.
- Deploy: `bash tools/deploy-vercel.sh` (production) or `bash tools/deploy-vercel.sh preview`. It copies `site/` to `dist-vercel/`, writes the live `config.js` there from `.env`, and runs `vercel deploy`. The repo's own `config.js` stays on the demo, so GitHub Pages is unaffected.
- Live test: `set -a; . ./.env; set +a; node tools/e2e-live.mjs [webkit]`. It answers the site's send-code call itself and reads codes from the admin API, so no mail is sent. Then `bash tools/e2e-live-cleanup.sh` removes the test customers, bookings, slips and sign-in accounts.
- `vercel.json` has `trailingSlash: true`; without it Vercel serves `/admin/` as `/admin` and the admin's relative links break.
- The admin keeps its own login session (`cleanforce.staff.auth`), separate from the customer portal (`cleanforce.auth`), so both can be signed in in one browser.

## What is in the repo

| Path | What it is |
|---|---|
| `supabase/migrations/20261119000000_init.sql` | Tables, row level security, the functions the site calls, realtime, the `slips` storage bucket, and the price list from `data.js` |
| `supabase/seed.sql` | Sample customers, bookings and payments (the same as the demo). For a demo or staging project only |
| `supabase/tests/` | `run.sh` applies everything to a throwaway local Postgres and runs `rls_and_rpc.sql` |
| `tools/export-seed.mjs` | Rebuilds `seed.sql` from the demo data in `store.js` |
| `tools/test-supabase-driver.mjs` | Checks the Supabase driver against a fake client |
| `site/vercel.json` | Cache and security headers for Vercel |

## 1. Supabase project

1. Create a project at supabase.com. Pick the Singapore or Mumbai region, which are closest to the Maldives.
2. Run the migration. Either:
   - In the SQL editor, paste `supabase/migrations/20261119000000_init.sql` and run it, or
   - `supabase link --project-ref <ref>` then `supabase db push`.
3. For a demo or staging project only, also run `supabase/seed.sql`. Skip it on the real launch database.
4. Check prices, time slots, Friday start, booking window, phone and bank details in the tables `service_options`, `addons`, `settings` and `teams`. They are the placeholders from `data.js`.

## 2. Customer sign in (phone code)

Customers sign in with a one-time code to their phone. Supabase does not send SMS by itself:

1. Authentication > Providers > Phone: turn it on.
2. Pick an SMS provider. Twilio works with Maldives numbers (+960) and can also send the code by WhatsApp ("Twilio Verify" with the WhatsApp channel). MessageBird and Vonage also work. Each SMS costs money on the provider's side.
3. Set the code length. The portal accepts any length, but 6 is normal.
4. Until a provider is set up, you can add test numbers with fixed codes under Phone > "Test phone numbers".

The first time a customer signs in, `my_customer()` links their login to the customer record with the same phone. Someone with no bookings sees an empty portal.

## 3. Staff logins

Staff sign in to `/admin/` with email and password.

1. Authentication > Users > Add user (email + password, auto confirm).
2. In the SQL editor, make them staff:

   ```sql
   insert into public.staff (user_id, name, role)
   select id, 'Office', 'owner' from auth.users where email = 'office@cleanforce.mv';
   ```

   Roles are `owner`, `manager` and `lead`. Today all three can do everything in the admin; the role is stored for later.
3. Turn off "Allow new users to sign up" for email (Authentication > Providers > Email) so nobody else can make an email account. Phone sign up stays on for customers.

## 4. Point the site at Supabase

Edit `site/assets/js/config.js`:

```js
window.CF_CONFIG = {
  backend: 'supabase',
  supabaseUrl: 'https://<ref>.supabase.co',
  supabaseAnonKey: '<anon public key>'
};
```

Both values are under Project settings > API. The anon key is meant to be public. Row level security decides what each visitor can see. Never put the `service_role` key in the site.

## 5. Deploy to Vercel

1. Push the repo to GitHub.
2. In Vercel: Add New > Project > import the repo.
3. Root Directory: `site`. Framework preset: Other. No build command, no output directory.
4. Deploy. Every push to `main` deploys again.

With the CLI instead: `cd site && vercel` (preview) and `vercel --prod`. Check `vercel whoami` first, the CLI on this Mac may be logged in to another client's account.

## 6. Domain

1. Vercel > Project > Settings > Domains: add the domain (for example `cleanforce.mv` and `www.cleanforce.mv`).
2. At the domain registrar, add the DNS records Vercel shows.
3. In Supabase > Authentication > URL Configuration, set the Site URL to the live domain.
4. Update the absolute `og:url` and `og:image` links in `index.html` to the new domain.

## 7. Check it works

- Book a clean on the website. It shows up in the admin within a second or two.
- Track it with the booking number and phone.
- Sign in to the portal with that phone, move the visit, cancel it.
- In the admin: assign a team, record a payment, change a price and see it on the website.
- Upload a transfer slip on the booking page. It lands in Storage > slips > pending/, which only staff can open.

## Rules the database enforces

These hold even if someone calls the API directly:

- Visitors cannot read customers, bookings or payments. They can only book, see slot counts and track one booking with its phone.
- Online bookings: from tomorrow up to `book_ahead` days, no Friday visits before `friday_from`, at most one job per active team per slot. The price is worked out by the database, not taken from the browser.
- Customers see only their own record, bookings and payments. They can change their name, area and address, and move or cancel a visit up to the day before.
- Payments are added through `add_payment()`, which never records more than is left to pay.
- Staff can see and change everything.

## Still placeholders

The current list of what the client still has to give or confirm is at the top of `NOTES.md` ("Open: waiting on the client").

## Testing the database locally

Needs Postgres 17 from Homebrew. No Docker and no Supabase account. The `strict` database has the default privileges of a new Supabase project (nothing granted), so a migration that forgets a grant fails here.

```sh
bash supabase/tests/run.sh          # migration + seed + RLS and function tests
node tools/test-supabase-driver.mjs # the browser driver against a fake client
node tools/export-seed.mjs          # rebuild seed.sql after changing the demo data
```
