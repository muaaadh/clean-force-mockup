# Email sign in and booking emails (Resend)

What changes with `migrations/20261122000000_email_accounts.sql` and the new `store-supabase.js`:

- Customers sign in with a 6 digit code sent to their **email** (no more SMS). The first sign in of a new email creates the login; the portal then asks for name and phone (`register_me`).
- A login is linked to the customer row with the same email only once Supabase has **confirmed** that email (the code proves it).
- Booking emails (received, confirmed, cancelled, done) go out through the `notify` Edge Function and Resend.
- Auth emails (the sign in code) also go through Resend, as custom SMTP.

The commands below name the earlier project `xwctelxxkdsvxlimuaya`. The client's live project is `fgwnwvwxwhtnvamssomw` with site https://cleanforcemv.vercel.app (2026-11-26, steps 2, 3, 5 and 6 done there, `MAIL_FROM` and step 4 wait for a domain; set `disable_signup` to false in step 4).

Project: `xwctelxxkdsvxlimuaya`. Check `supabase orgs list` and `vercel whoami` first, both CLIs switch accounts on this Mac.

## Order

Steps 2 and 3 belong together: the new migration drops the old `track_booking(p_id, p_phone)` and makes website bookings need an email, so the live site must get the new driver right after.

1. **Resend.** Add and verify the sending domain (DNS records in Resend > Domains). Create an API key with "Sending access". Pick the sender, e.g. `bookings@<domain>`.
2. **Database.**
   ```sh
   cd ~/cleanforce-mockup
   supabase link --project-ref xwctelxxkdsvxlimuaya
   supabase migration list     # init must show as applied on Remote; if it was pasted in the SQL editor, first:
                               #   supabase migration repair --status applied 20261119000000
   supabase db push            # applies only 20261122000000_email_accounts.sql
   ```
   Or paste the migration into the SQL editor. Then, because the live project is a demo with the sample data, fill the sample emails and closed days (safe to run again, adds no bookings, sends nothing):
   ```sh
   psql "<connection string from Project settings > Database>" -f supabase/seed.sql
   ```
3. **Site.** `bash tools/deploy-vercel.sh` (ships the new `store-supabase.js`).
4. **Auth settings** (Management API, below).
5. **Function secrets and deploy** (below).
6. **Turn the booking emails on**: fill `private.app_settings` (below). Until both rows exist the trigger does nothing.
7. **Check**: sign up on `/account.html` with a real inbox, enter the code, fill in the details, book. The "Booking received" email arrives; the admin can confirm the visit ("Visit confirmed" email) and mark it done ("Receipt").

## 4. Auth settings: one PATCH

Needs a personal access token (supabase.com > Account > Access tokens; a token scoped to this project is enough). Replace `<RESEND_API_KEY>` and `<domain>`.

```sh
export SUPABASE_ACCESS_TOKEN=sbp_...   # do not commit
curl -sS -X PATCH "https://api.supabase.com/v1/projects/xwctelxxkdsvxlimuaya/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" \
  --data-binary @- <<'JSON'
{
  "site_url": "https://cleanforce-mv.vercel.app",
  "external_email_enabled": true,
  "disable_signup": false,
  "mailer_autoconfirm": false,
  "external_phone_enabled": false,
  "mailer_otp_length": 6,
  "mailer_otp_exp": 600,
  "mailer_subjects_magic_link": "Your Clean Force sign in code",
  "mailer_templates_magic_link_content": "<div style='font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0b1040;max-width:480px;margin:0 auto;padding:24px'><p style='font-size:18px;font-weight:700;color:#1f45e0;margin:0 0 20px'>Clean Force</p><p style='margin:0 0 8px'>Your sign in code:</p><p style='font-size:32px;font-weight:700;letter-spacing:6px;margin:0 0 20px'>{{ .Token }}</p><p style='margin:0;color:#636b8f;font-size:14px'>Type it on the Clean Force website. It works once, for 10 minutes. If you did not ask for it, you can ignore this email.</p></div>",
  "mailer_subjects_confirmation": "Your Clean Force sign up code",
  "mailer_templates_confirmation_content": "<div style='font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0b1040;max-width:480px;margin:0 auto;padding:24px'><p style='font-size:18px;font-weight:700;color:#1f45e0;margin:0 0 20px'>Clean Force</p><p style='margin:0 0 8px'>Your code to finish signing up:</p><p style='font-size:32px;font-weight:700;letter-spacing:6px;margin:0 0 20px'>{{ .Token }}</p><p style='margin:0;color:#636b8f;font-size:14px'>Type it on the Clean Force website. It works once, for 10 minutes. If you did not ask for it, you can ignore this email.</p></div>",
  "smtp_host": "smtp.resend.com",
  "smtp_port": "465",
  "smtp_user": "resend",
  "smtp_pass": "<RESEND_API_KEY>",
  "smtp_admin_email": "bookings@<domain>",
  "smtp_sender_name": "Clean Force",
  "rate_limit_email_sent": 100
}
JSON
```

Why each one:

| Field | Value | Why |
|---|---|---|
| `external_email_enabled`, `disable_signup` | true, false | `signInWithOtp({ shouldCreateUser: true })` has to be able to create the login on sign up. This replaces DEPLOY.md step 3 ("turn off email sign up"). |
| `mailer_autoconfirm` | false | **Required.** With auto confirm on, anyone could `signUp` with a password and someone else's email and be linked to that customer. With it off, only the inbox owner can confirm. Staff users made in the dashboard with "Auto confirm" are not affected. |
| `external_phone_enabled` | false | SMS sign in is gone; the test numbers stop working. |
| `mailer_otp_length`, `mailer_otp_exp` | 6, 600 | The portal asks for a 6 digit code and says it works for 10 minutes. |
| magic link template | shows `{{ .Token }}` | Sent when an existing login asks for a code. |
| confirmation template | shows `{{ .Token }}` | Sent the first time (a new email, `shouldCreateUser: true`). Without it the first email would carry a link instead of a code. |
| `smtp_*` | Resend | Supabase's built-in mailer only sends to team members, a few per hour. `smtp_admin_email` must be on the verified domain. |
| `rate_limit_email_sent` | 100 | Codes per hour for the whole project (the default with custom SMTP is low). |

Check: `curl -sS "https://api.supabase.com/v1/projects/xwctelxxkdsvxlimuaya/config/auth" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" | jq '{mailer_otp_length, mailer_otp_exp, mailer_autoconfirm, external_phone_enabled, smtp_host, smtp_sender_name}'`

## 5. The notify function

```sh
cd ~/cleanforce-mockup
NOTIFY_SECRET=$(openssl rand -hex 32); echo "$NOTIFY_SECRET"    # keep it for step 6 (e.g. in .env as NOTIFY_SECRET)
supabase secrets set --project-ref xwctelxxkdsvxlimuaya \
  RESEND_API_KEY=re_... \
  MAIL_FROM='Clean Force <bookings@<domain>>' \
  SITE_URL=https://cleanforce-mv.vercel.app \
  NOTIFY_SECRET="$NOTIFY_SECRET"
supabase functions deploy notify --project-ref xwctelxxkdsvxlimuaya --no-verify-jwt
```

`--no-verify-jwt` (also set in `config.toml` as `[functions.notify] verify_jwt = false`): the database calls it without a user token; the function checks the `x-notify-secret` header against `NOTIFY_SECRET` instead and answers 401 otherwise. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are already there in every Edge Function.

What it does: reads the booking with `booking_notice()` (callable by the service role only), and sends one short email to the customer. It sends nothing (and answers 200) when `RESEND_API_KEY` or `MAIL_FROM` is missing, when the customer has no email, or when the email is a sample one (`@example.com`, `.test`, ...). The demo customers all have `@example.com` emails, so they never get mail.

## 6. Turn on the trigger

In the SQL editor (it runs as `postgres`, the only role that can read this table):

```sql
insert into private.app_settings (key, value) values
  ('notify_url', 'https://xwctelxxkdsvxlimuaya.supabase.co/functions/v1/notify'),
  ('notify_secret', '<the NOTIFY_SECRET from step 5>')
on conflict (key) do update set value = excluded.value;
```

The trigger `bookings_notify` fires on a new booking (`created`) and when the status changes to `confirmed`, `cancelled` or `done`. It calls the function with `pg_net` after the transaction commits and can never fail a booking. To stop all booking emails: `delete from private.app_settings where key = 'notify_url';`

Seeing what happened:

```sql
select id, status_code, content, created from net._http_response order by created desc limit 10;
```

and the function's logs in Supabase > Edge Functions > notify > Logs ("sent CF-1234 created", "skipped ...").

## Notes

- `tools/e2e-live.mjs` still signs in with the SMS test number; it needs a test inbox before it can run against the email flow.
- A customer who only ever booked as a guest has a customer row with their email but no login yet. "Sign in" (`shouldCreateUser: false`) answers `no_customer` for them; "Sign up" (`create: true`) works and links their existing row on the first code.
