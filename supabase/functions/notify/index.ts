// Clean Force: booking emails through Resend.
// The bookings_notify trigger (supabase/migrations/20261122000000_email_accounts.sql) calls this with pg_net:
//   POST { "booking_id": "CF-1234", "event": "created" | "confirmed" | "cancelled" | "done" }
//   header x-notify-secret: <NOTIFY_SECRET>
// Env: RESEND_API_KEY, MAIL_FROM ("Clean Force <bookings@your-domain>"), SITE_URL, NOTIFY_SECRET.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Deploy with JWT verification off (config.toml [functions.notify] verify_jwt = false): the secret header is the check.

type Event = 'created' | 'confirmed' | 'cancelled' | 'done';
const EVENTS: Event[] = ['created', 'confirmed', 'cancelled', 'done'];

type Notice = {
  id: string; status: string; date: string; slot: string; minutes?: number | null; service: string; option: string; addons: string[];
  price: number; paid: number; due: number; method: 'cash' | 'transfer'; area: string; address: string;
  customer: { name: string; email: string | null; contact: string; business: boolean };
  office: { phone: string; bank_name: string; bank_account: string; bank_holder: string };
};
type Env = (key: string) => string | undefined;
type Mail = { subject: string; html: string; text: string };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const money = (n: number) => Math.round(n || 0).toLocaleString('en-US') + ' MVR';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function day(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${DAYS[t.getUTCDay()]} ${d} ${MONTHS[m - 1]} ${y}`;
}
// a start time and when the job ends: '09:00' -> '09:00 to 12:00' (the booking's minutes; 2 hours for older notices)
export function win(slot: string, minutes?: number | null): string {
  const [h, m] = slot.split(':').map(Number), e = h * 60 + (m || 0) + (minutes && minutes > 0 ? minutes : 120);
  return `${slot} to ${String(Math.floor(e / 60) % 24).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}`;
}
// sample data (seed.sql) uses these; never send to them
const isSample = (email: string) => /@example\.(com|org|net)$/i.test(email) || /\.(test|invalid|localhost)$/i.test(email);

/* ---------- the emails: plain and short ---------- */
export function compose(n: Notice, event: Event, siteUrl: string): Mail {
  const hi = n.customer.business && n.customer.contact ? n.customer.contact : n.customer.name;
  const what = n.service + ', ' + n.option.toLowerCase() + (n.addons.length ? ' + ' + n.addons.join(', ').toLowerCase() : '');
  const when = day(n.date) + ', ' + win(n.slot, n.minutes);
  const where = n.address + (n.area ? ', ' + n.area : '');
  const track = `${siteUrl.replace(/\/+$/, '')}/track.html?id=${encodeURIComponent(n.id)}&contact=${encodeURIComponent(n.customer.email || '')}`;
  const payBy = n.office.bank_account
    ? `To pay by transfer: ${n.office.bank_name}, account ${n.office.bank_account}, ${n.office.bank_holder}. Put ${n.id} as the reference.`
    : `We will send you our bank details for the transfer.`;
  const payNote = n.method === 'transfer' ? 'Bank transfer' : 'Cash on the day';

  let subject: string, lead: string, rows: [string, string][], extra: string[] = [];
  switch (event) {
    case 'created':
      subject = `Booking received: ${n.id}`;
      lead = n.status === 'confirmed' ? 'Your visit is booked and confirmed.' : 'We have your booking. We will confirm the time with you soon.';
      rows = [['Booking', n.id], ['Service', what], ['When', when], ['Where', where], ['Price', money(n.price)], ['Payment', payNote]];
      if (n.method === 'transfer' && n.due > 0) extra.push(payBy);
      break;
    case 'confirmed':
      subject = `Visit confirmed: ${n.id}`;
      lead = 'Your visit is confirmed. Our team will be there at this time.';
      rows = [['Booking', n.id], ['Service', what], ['When', when], ['Where', where], ['To pay', money(n.due)]];
      break;
    case 'cancelled':
      subject = `Booking cancelled: ${n.id}`;
      lead = `Your booking for ${when} is cancelled. If this is a mistake, call us or book again on our website.`;
      rows = [['Booking', n.id], ['Service', what], ['Was on', when]];
      break;
    default:
      subject = `Receipt: ${n.id}`;
      lead = 'Your clean is done. Thank you.';
      rows = [['Booking', n.id], ['Service', what], ['Date', day(n.date)], ['Price', money(n.price)], ['Paid', money(n.paid)], ['Amount due', money(n.due)]];
      extra.push(n.due > 0 ? (n.method === 'transfer' ? payBy : 'Please pay the amount due to our team or call us.') : 'Paid in full.');
  }
  const link = event === 'cancelled' ? null : { href: track, label: 'Track your booking' };
  const foot = `Questions? Call or WhatsApp ${n.office.phone}.`;

  const text = [`Hi ${hi},`, '', lead, '', ...rows.map(([k, v]) => `${k}: ${v}`), ...(extra.length ? ['', ...extra] : []),
    ...(link ? ['', `${link.label}: ${link.href}`] : ['', siteUrl]), '', foot, '', 'Clean Force'].join('\n');

  const html = `<!doctype html><html><body style="margin:0;background:#f2f7fc;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0b1040">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f7fc"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;border:1px solid #dfe7f1">
<tr><td style="padding:20px 24px;border-bottom:1px solid #dfe7f1;font-size:18px;font-weight:700;color:#1f45e0">Clean Force</td></tr>
<tr><td style="padding:24px;font-size:15px;line-height:1.5">
<p style="margin:0 0 12px">Hi ${esc(hi)},</p>
<p style="margin:0 0 16px">${esc(lead)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:14px;border-collapse:collapse">
${rows.map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#636b8f;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;font-weight:600">${esc(v)}</td></tr>`).join('\n')}
</table>
${extra.map((e) => `<p style="margin:16px 0 0">${esc(e)}</p>`).join('')}
${link ? `<p style="margin:24px 0 0"><a href="${esc(link.href)}" style="display:inline-block;background:#1f45e0;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">${esc(link.label)}</a></p>` : ''}
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #dfe7f1;font-size:13px;color:#636b8f">${esc(foot)}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html, text };
}

/* ---------- the request ---------- */
export async function handle(req: Request, env: Env, fetcher: typeof fetch = fetch): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const secret = env('NOTIFY_SECRET') || '';
  if (!secret || !sameSecret(req.headers.get('x-notify-secret') || '', secret)) return json(401, { error: 'unauthorized' });

  let body: { booking_id?: unknown; event?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: 'bad json' }); }
  const id = String(body.booking_id || '');
  const event = String(body.event || '') as Event;
  if (!/^CF-\d+$/.test(id) || !EVENTS.includes(event)) return json(400, { error: 'bad booking_id or event' });

  const key = env('RESEND_API_KEY'), from = env('MAIL_FROM');
  if (!key || !from) { console.log(`skipped ${id} ${event}: RESEND_API_KEY or MAIL_FROM not set`); return json(200, { skipped: 'not_configured' }); }

  const url = env('SUPABASE_URL'), service = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !service) return json(500, { error: 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing' });
  const r = await fetcher(`${url}/rest/v1/rpc/booking_notice`, {
    method: 'POST',
    headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_id: id })
  });
  if (!r.ok) { console.error(`booking_notice ${id}: ${r.status} ${await r.text()}`); return json(502, { error: 'could not read the booking' }); }
  const n = (await r.json()) as Notice | null;
  if (!n) return json(404, { error: 'no such booking' });
  const to = (n.customer.email || '').trim();
  if (!to || isSample(to)) { console.log(`skipped ${id} ${event}: no email`); return json(200, { skipped: 'no_email' }); }

  const mail = compose(n, event, env('SITE_URL') || 'https://cleanforce-mv.vercel.app');
  const s = await fetcher('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject: mail.subject, html: mail.html, text: mail.text })
  });
  const out = await s.text();
  if (!s.ok) { console.error(`resend ${id} ${event}: ${s.status} ${out}`); return json(502, { error: 'send failed' }); }
  console.log(`sent ${id} ${event}`);
  return json(200, { sent: JSON.parse(out || '{}').id || true });
}

const deno = (globalThis as { Deno?: { serve: (h: (req: Request) => Promise<Response>) => unknown; env: { get: (k: string) => string | undefined } } }).Deno;
if (deno) deno.serve((req) => handle(req, (k) => deno.env.get(k)));
