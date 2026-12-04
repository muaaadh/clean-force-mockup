# Clean Force website

Live: https://cleanforcemv.com (admin at `/admin/`), on the client's own Supabase and Vercel accounts since 26 Nov 2026. Real customers since 27 Nov. Live setup and secrets: `DEPLOY.md`. Building, testing, deploying and the rules that are easy to break: `CLAUDE.md`. The client's handover doc: https://claude.ai/artifact/TMmQyCzM6kZYubtBQET5Hh

Older demos, not updated since 26 Nov: the browser-only demo https://muaaadh.github.io/clean-force-mockup/ (repo muaaadh/clean-force-mockup holds the contents of `site/`) and the first Vercel + Supabase demo https://cleanforce-mv.vercel.app (muaaadh's accounts).

## Status on 3 Dec 2026

- In use: 14 customers, 18 bookings
- Live: deployed 3 Dec from the new MacBook Pro (`~/Code/clean-force-mockup`), all 12 migrations applied (last `20261203140000_durations.sql`), `notify` deployed 3 Dec (finish times in emails), `account` unchanged since 28 Nov. GitHub `main` has everything that is live (pushed 4 Dec)
- One active crew on live, so one job at a time (v15)
- Bank account for transfers is set (see v14). Still not set: email sender (`MAIL_FROM`), region (Seoul)
- Code on GitHub from 1 Dec: `muaaadh/clean-force-mockup`, branch `main` (public; the old GitHub Pages demo at the repo root is gone). Work in a clone outside OneDrive; the raw client videos, photos and `demo code/` stay on OneDrive only. The code in the OneDrive folder is older than GitHub
- The new MacBook's Keychain has `cleanforce-supabase`, `cleanforce-vercel` and `cleanforce-staff`. The Vercel token, the Supabase token and the admin password were pasted in chat on 3 Dec: replace them (and revoke the old Mac's tokens)

## v15 (2026-12-03, client request "URGENT – booking clashes"), live on 3 Dec

- The client: customers could book before the previous clean was finished. Now every job keeps its crew for its time and then a 1 hour gap. A start time is offered (and accepted) only while a crew is free for that whole stretch. Requests still waiting for approval count. Several jobs at once only when there are crews for them
- Times, from the client's table: 1 room 3 hours, 2 rooms 4, 3 rooms 5 (home, deep, move out, monthly). Every other size takes its most hours from `data.js` (sofa 1.5 to 3.5, mattress and rugs 1 to 2, bathrooms 1 to 3, offices 2 to 6, AC 1 to 4). The office changes any of them, and the gap, in the admin under Prices (column "Time (hours)" and "Gap after every job")
- Database (`20261203140000_durations.sql`): `service_options.minutes`, `settings.gap_minutes`, `bookings.minutes` (a booking keeps the time it was made with; a trigger fills it). `slot_fit(date, slot)` = the longest job that can start then; `slot_problem` and `slot_full` use it. `create_booking` and `move_my_booking` check again under a lock per day, so two people cannot take the last crew together. `slot_full` now returns `fit` per start time (only for days with jobs) and never how many crews or jobs. `set_durations(map, gap)` for staff
- Website: the booking calendar uses the chosen size: only times that fit are open, and each shows its finish ("14:00 – 19:00"). Changing the size drops a time that no longer fits. My bookings, tracking and emails show start and finish. "Change time" asks for times as if the visit were not there. The schedule page and the home page show times free for a 1 room clean (`defaultMinutes: 180`)
- Admin: the job drawer says when the job ends and when the crew is free again, and warns when every crew is busy then or the crew has another job (staff may still save). The same warnings when booking by phone and when dragging a job on the week board
- No finish time limit: a 19:00 start may run late (a 2 room clean at 19:00 ends 23:00). Ask the client whether jobs must end by 21:00
- Clashes already booked before the change (one crew): 3 Dec 14:00 monthly 1 room, 16:00 deep 2 rooms and 19:00 deep 2 rooms overlap. Staff sort those out by hand
- Tests: database (durations, gap, waiting requests, crews, cancel frees the time, a later job blocks a long one before it, moves), driver 17, bugs 39 (clash rule, calendar finish times, drawer warning, Prices times), live 48

## v14 (2026-12-03, client requests of 2 Dec: bank account, closed on Fridays, AC service), live on 3 Dec

- Live test 48 in both browsers (it now checks that bank transfer shows an account number). The demo and live booking tests no longer need two free days in the next month: in December the 30 day window reaches only 1 and 2 Jan, and 1 Jan is a Friday
- Bank account for transfers, from the client: MVR account 7770000259871, name "BuyHub.Mv". Set on the live database (not a migration): `bash tools/live/sql.sh --write "update public.settings set bank_name = 'Bank of Maldives (MVR)', bank_account = '7770000259871', bank_holder = 'BuyHub.Mv'"`. The bank is assumed from the 13-digit 7770 number. The account name is not Clean Force: confirm with the client by phone before customers send money to it
- Closed on Fridays: `fridayFrom: '24:00'` in `data.js` and `friday_from = '24:00'` in the database (migration `20261203120000_friday_ac.sql`). Every Friday time shows "Closed on Fridays"; a Friday booking is refused with "We are closed on Fridays"; the home page status says so; opening hours read "9 am to 9 pm, closed on Fridays". To open Fridays from 2 pm again, set both to '14:00'
- AC service (`ac`), from the client's flyer, per AC unit: full service 800, indoor unit service 600, gas filling half 400, full 800, water leakage fixing 300, installation 800, relocation 1,000 MVR. More units go in the booking note. Card photo cropped from the flyer (`assets/img/ac-service.jpg`). Hours and the what's included list are placeholders. The client said AC starts "within a few days": bookings can come in before then
- Tests: the live test checks that bank transfer shows an account number; `e2e-bugs.mjs` checks Fridays closed and the AC prices

## Open: waiting on the client (28 Nov 2026)

- Bank account: given on 2 Dec (see v14); to set live and to confirm the account name "BuyHub.Mv"
- Times per job (v15): the client's table covers apartments; confirm sofa, mattress, bathroom, office and AC times, and whether jobs must end by 21:00
- AC service: hours per job, the what's included list, whether more units cost the same per unit, and when to start taking bookings
- Email: verify cleanforcemv.com in Resend and make a new sending key. Then booking emails and emailed sign in codes go on (`DEPLOY.md`, steps 2 and 3)
- Database region: the project is in Seoul, far from Malé. Mumbai or Singapore is the next speed gain: a new project, rebuilt from the migrations, the two real accounts sign up again
- Plans: Supabase Pro (Free pauses when idle, no backups, no leaked password check), Vercel Pro (Hobby is for non-commercial use)
- A real inbox for the staff login (`office@cleanforce.mv` has no mailbox)
- To confirm: the what's included lists for every service; Businesses prices per type (restaurants and commercial spaces use the office prices); the 19:00 to 21:00 window; mattress and rug hours; the end of "Quality and customer satisfaction" in Why us (cut off in the client's text); dining chairs only with a sofa booking; hours per size (`h` in `data.js`); Home cleaning and Bathroom + kitchen have no price; legal name "Clean Force Pvt Ltd"
- Photos: the before / after pairs and crew photos are generated; the Mattress & rugs card uses a bedroom photo
- Keys pasted in chat during setup: replace the Supabase token, Vercel token, Resend key and the Supabase JWT secret (the functions use the old service key, so do the JWT secret with care)

## v13 (2026-11-28, speed, mattress and rugs, dining chairs)

- Speed (measured on a 4G-like connection): the home page no longer fetches all ten before / after photos after every load (they load when a room is picked); the first pair loads lazily; the hero loop starts after the page has loaded; iPhones and Macs get HEVC copies (`hero-loop-hevc.mp4` 3.2 MB instead of 4.9, `film-hevc.mp4` 15 MB instead of 30); every page opens the database connection at once and preloads the database scripts (deploy script); supabase-js is served from the site (`assets/vendor/supabase-2.49.4.min.js`); scripts and styles are cached for a year (versioned by ?v= on each deploy, the deploy stops if one is not), images and videos for a week; quicker fade-ins. The database is still in Seoul: every data call travels there and back
- Replace a video or image under a new name: browsers keep the old one for a week
- Mattress and rug cleaning (`mattress`): the form asks Mattress or Rug, then the size. Mattress 500 / 650 / 800 / 1,000 MVR (single, double, queen, king), rugs 700 / 900 / 1,100 (regular, medium, large). Hours and the card photo (a bedroom) are placeholders. Migration `20261128140000_mattress_chairs.sql`
- Dining chairs under sofa cleaning, 100 MVR each: a counted extra (`per` in data.js), stored as one `chair` per chair in `addons`; the database adds them up. Shown grouped everywhere ("3 dining chairs", "3 x Dining chair" in emails, one PDF line with the quantity)

## v12 (2026-11-28, client feedback: headline, why us, businesses, times)

- Headline: "We clean. You relax."
- Why us: the client's seven points under "Why choose Clean Force Maldives?" with a photo of the uniform from the film (`assets/img/why-crew.jpg`) and two stats (5+ years, 100% Maldivian-owned). The end of "Quality and customer satisfaction" was cut off in the client's text: the site has a draft ending to confirm. The home page test now checks for crew names and job counts only, since the client's text says "team"
- Businesses (was Office cleaning): one service, `office` in the code and database, named Business cleaning, shown as "Businesses". The booking form asks Office, Restaurant or Commercial space (written in the booking's notes as "Type: ..."; each has its own what's included list) and the size in sq ft: up to 500 (600 MVR), 500 to 1,000 (1,000), 1,000 to 1,500 (1,300), 1,500 to 2,000 (1,500), over 2,000 (ask). Migration `20261128120000_times_business.sql`
- Times: two hour windows from 9 am, like Cleenmark: 09:00, 11:00, 14:00, 16:00, 19:00 (shown as "09:00 – 11:00"; emails say "09:00 to 11:00"); Fridays from 14:00. Opening hours on the site: 9 am to 9 pm. The value stored is the start of the window (`slots` in data.js and `settings`), `slotHours: 2` gives the end

## v11 (2026-11-27, client feedback: hero, film, what's included)

- Hero redesigned around the client's film: "You rest. We clean." with a muted 12.6 s loop of the crew at work (`assets/video/hero-loop.mp4`, cover `hero-loop.jpg`), "Watch with sound" plays the whole film. Computers: text on the light page, film card on the right with the live status and next free time floating on it. Phones and tablets up to 900 px: the film fills the screen behind the text; the film opens full screen with a close button. The separate "Our film" section is gone (the film is in the hero)
- Film re-encoded from the client's 4K original (CF.mov, 2160x3840, 60 fps): `film.mp4` is now 1080x1920, 30 fps, about 4 Mbps (was 464x832 at 0.8 Mbps, the blur the client saw)
- What's included / Not included / Ask us about for every service (`scope` in `data.js`, drawn by `CF.scope` in `ui.js`): a fold-out on the services page and a box under the chosen service in the booking form. The lists are a draft for Clean Force to confirm
- The price grid no longer scrolls sideways on 360 px phones

## v10 (2026-11-26, security review)

- An outside probe of the live API (visitor, customer against customer, realtime, storage) and an independent review of the SQL. Fixed in `20261126140000_security_hardening.sql`: random booking numbers, limits on tracking, account claims and new accounts, 3 waiting requests / 6 bookings a day per customer, staff phone matching skips self-made accounts, slips must be your own photo or PDF and used once
- Admin: a phone that is only on an online account gets a hint instead of a match; customers' text is escaped everywhere (tested with script payloads)
- Tests: `supabase/tests/hardening.sql`; `tools/e2e-bugs.mjs` now also checks escaping and the phone hint
- Live on https://cleanforcemv.com (www and the vercel.app address redirect). Admin: Change password (live only); the live admin HTML has no demo login values. The home page points to the price list if it cannot load

## v9 (2026-11-26, bug review and launch on the client's accounts)

- Live: https://cleanforcemv.vercel.app. Setup, secrets and what is left before launch: `DEPLOY.md`
- Migration `20261126120000_launch_fixes.sql`: grants for `service_role`; crew and staff notes closed to customers (`my_bookings()`); a moved visit stays paid, frees its crew and stays inside the booking window; paying in full confirms; price 0 = Ask for a price everywhere; two people can share a phone; slips need a login (10 MB); the made-up bank account is gone
- Site: the idle schedule page no longer reloads for ever; visitors who are not signed in hear schedule changes on the booking page; an unpriced size is never picked; bank details come from the database
- Admin: saving a booking sends only what changed; Record payment records the amount typed; a switched off crew stays on its jobs; signing out signs out this device only; no "New data" on sign in
- Tests: `tools/e2e-bugs.mjs` (demo), `tools/e2e-live.sh` (live), the `strict` database in `supabase/tests/run.sh`

## v8 (2026-11-25, prices)

- Prices: sofa from the client's flyer (3 to 8 seats); deep, move in / out, monthly and office at Cleenmark's prices read on 25 Nov 2026 (cleenmark.com/mv/pricing). Home cleaning and Bathroom + kitchen have no market price: "Ask for a price" until staff set one in Prices (0 = ask). Extras are off
- Services page (`services.html`, in the header) with every price; booking shows prices and times to everyone and asks to sign in only before sending the request

## v7 (2026-11-25)

- Hero: the client's photo of Malé at dusk (`hero-male-dusk.jpg`, enlarged from 1080 px). "You rest. We clean." plays the client's one minute film with sound on tap (`assets/video/film.mp4`)

## v6 (2026-11-24, client feedback)

- Crews: one to start, managed in the admin (Crews: name, members, on / off). Each active crew takes one job per start time. Customers see only open / booked / closed; crews, names and job counts never leave the database for visitors
- Flow: Book, Confirmed and paid, We clean. Confirming a request records its payment; "to collect / unpaid / owes" is gone from the admin. A booking has "Remove payment" for a refund or mistake
- Booking needs a customer login (page, header and database). Schedule changes in the admin reach open customer pages live
- Home: Pick a clean is a grid with hours, "Our cleans" and "Why us" in the header; booking form has new icons (Material Symbols) and hours with prices. Hours (`h` in data.js) are placeholders and do not block the next start time

## v5 (2026-11-23 evening)

- Hero: the client's Malé photo is the background (`assets/img/hero-male-bg.jpg`, enlarged from 736 px). Two hero tiles and "See us work" play the client's four videos (`assets/video/`, sound removed)
- PDFs (`assets/js/pdf.js` + `assets/vendor/jspdf.umd.min.js` 4.2.1): invoices, quotes, receipts, sales and expense reports download as files. Customers see and download their own invoices and sent quotes in the portal
- Test: `tools/e2e-pdf.mjs [webkit]` (needs pdftotext)

## v4 (2026-11-23)

- Board stages: New Request, Confirmed and Paid, On the way, Cleaning On-going, Cleaning completed. New requests have "Confirm, paid" and "Confirm, pay later"; any unpaid card has "Mark paid"
- Quotes and Invoices (print / PDF, WhatsApp, email draft, quote to invoice or booking, invoice from a booking), Expenses, and Sales + Expenses by day, month, quarter, year
- Customer accounts use email + password (Edge Function `account`), so they work with no mail sender. An email that already has bookings needs a booking number and its phone. Guests can't book with an email that has a login. Emailed codes come back with `EMAIL_CODES=true` in `.env` once Resend is set
- `tools/deploy-vercel.sh` versions every script, so an old cached page can't talk to a newer database
- Demo customer: `aishath@example.com` / `demo1234`; live sample customer: same email, password in `.env` (DEMO_CUSTOMER_PASSWORD)

## v3 (2026-11-22, client comments)

- Hero photo of Malé from the client; new icon set (`assets/js/icons.js`) in the price picker, booking and portal; shorter "how it works" copy
- Public schedule page (`schedule.html`, linked in the header) and the same calendar in booking step 2 and the portal (`assets/js/calendar.js`): open, nearly full, booked, closed. Never names
- Accounts by email code, home or business (business has a contact person); no phone sign in
- Portal: payment card with bank details and slip upload, your schedule, history filters (period, paid / to pay); no before / after, no crew names anywhere customers look
- Track by booking number + email or phone
- Admin: bookings board (lanes, one tap next step, drag between lanes), schedule board (slots x days: book with +, drag to move, close a slot or day), customer emails, slip link, dark mode
- Dark mode on every page (follows the device; toggle saved as `cf.theme`)
- Database: `supabase/migrations/20261122000000_email_accounts.sql`; booking emails by the `notify` Edge Function through Resend (`supabase/AUTH-EMAIL.md`)
- Demo logins: customer `aishath@example.com` (any email works), code `1234`; admin `admin` / `cleanforce`. Tests: `tools/e2e.mjs`, `tools/e2e-admin.mjs`

Static site, no build step for the pages you open. Open `site/index.html` in a browser, or serve `site/` with any static server. Moving to Vercel + Supabase: see `DEPLOY.md`.

## v2 (2026-11-19)

Redesigned after the client's references (cleansix, Cleanix and Linnea on Framer): pale sky page, navy ink, pill buttons, photo tiles, less text.

| Page | What it does |
|---|---|
| `index.html` | Hero with photo tiles, a live "crews out now" tile and the next free time from the bookings; one-line price list; before / after on a navy panel (5 rooms); price picker with drawn floor plans; live "how your visit goes" timeline; areas; monthly plan and offices; 4 questions; closing banner; big footer |
| `book.html` | 3 steps: what (service, size, extras), when (day, start time), you (address, cash or transfer + slip). Gives a CF number |
| `track.html` | Booking number + phone: status steps, team, payment, before / after once done |
| `account.html` | Customer portal on one page: next visit (change time, cancel, track), what you owe, book again, your details, history with before / after and receipts |
| `admin/` | Staff ERP: Today (one tap moves a job on: Confirm, On the way, Start, Done, Mark paid), Bookings, Customers with full history, Sales (CSV), Schedule (teams by day, week view), Prices |

## Demo logins (demo mode only)

- Customer portal: `aishath@example.com` with code `1234` or password `demo1234` (any email works in the demo)
- Admin: `admin` / `cleanforce`; the sidebar has "Reset demo data". The live admin uses `office@cleanforce.mv` and the password in the Keychain (`cleanforce-staff`)

In demo mode all data lives in the visitor's browser (localStorage `cleanforce.demo.v4`), seeded with about 60 customers and 300 bookings around today.

## Data layer, ready for Supabase

- Pages never touch storage. They call `CF.ready(scope)`, read `CF.db()`, and change data only through `CF.api.*` / `CF.auth.*` (contract at the top of `assets/js/store.js`).
- `assets/js/config.js` picks the backend: `local` (demo) or `supabase` (live, `assets/js/store-supabase.js`).
- `supabase/` has the schema, row level security, the server functions (booking with server-side price and slot rules, tracking, customer self-service, payments, prices), realtime and the private `slips` bucket. Tested on a local Postgres: `bash supabase/tests/run.sh`.
- A website booking never overwrites a saved customer's name or address; staff bookings can.
- Live mode: customers sign up and sign in with email and password (Edge Function `account`, with limits); emailed codes come back once Resend is set. Staff sign in with email and password and can change it in the admin.

## Images and video

- The client's film: `assets/video/film.mp4` (and `film-hevc.mp4`), the hero loop `hero-loop.mp4` (+ `-hevc`, cover `hero-loop.jpg`) and the Why us photo `assets/img/why-crew.jpg`, all cut from their 4K original `CF.mov` (Zapya transfer of 26 Nov, not kept in the project)
- Real photos (free licences, see `credits.html`): Malé, Hulhumalé, Phase 2, Vilimalé
- Room before / after pairs, crew shots and the cleaning kit are generated (ChatGPT image generation through Codex). Replace with Clean Force's own job photos; keep both photos of a pair from the same spot. Originals of resized images: `ref/img-originals/`
- Logo redrawn as SVG: `assets/brand/logo-*.svg`
- Replace an image or video under a new file name: browsers keep the old one for a week

## Rebuilding and testing

See `CLAUDE.md`. In short: edit `tools/pages/`, run `python3 tools/build.py`; database tests `bash supabase/tests/run.sh`; browser tests from `bash tools/pw-sync.sh` (a copy outside OneDrive with playwright-core); live test `tools/e2e-live.sh`; deploy `tools/deploy-vercel.sh`. `tools/qa-*.mjs` and `shot.mjs` are older screenshot helpers.
