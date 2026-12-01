// Clean Force: create a customer login with an email and password (works without an email sender).
// POST { email, password, name, phone, area, address, business, contact, booking?, bookingPhone? }
//   200 { ok: true } then the site signs in with the password
//   409 { code: 'exists' }  this email already has a login
//   409 { code: 'prove' }   this email has bookings: send one of their numbers and the phone on it
//   429 { code: 'slow' }    too many tries (account_check and account_gate in 20261126140000_security_hardening.sql)
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const api = (path: string, body: unknown) => fetch(URL_ + path, { method: 'POST', headers: H, body: JSON.stringify(body) });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { code: 'invalid' });
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json(400, { code: 'invalid' }); }
  const s = (k: string, max = 200) => String(b[k] ?? '').trim().slice(0, max);
  const email = s('email').toLowerCase(), password = String(b.password ?? ''), name = s('name'), phone = s('phone').replace(/\D/g, '').slice(-7);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || password.length < 8 || password.length > 72 || name.length < 2 || !/^[3-9]\d{6}$/.test(phone)) return json(400, { code: 'invalid' });

  const chk = await api('/rest/v1/rpc/account_check', { p_email: email, p_booking: s('booking', 20), p_phone: s('bookingPhone', 20) });
  if (!chk.ok) return json(500, { code: 'network' });
  const state = await chk.json();
  if (state === 'slow') return json(429, { code: 'slow' });
  if (state === 'exists' || state === 'prove') return json(409, { code: state });

  // new logins are limited per network and per hour (the IP is the one Cloudflare saw, else the first forwarded one)
  const ip = req.headers.get('cf-connecting-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  const gate = await api('/rest/v1/rpc/account_gate', { p_ip: ip });
  if (!gate.ok) return json(500, { code: 'network' });
  if ((await gate.json()) !== 'ok') return json(429, { code: 'slow' });

  const made = await api('/auth/v1/admin/users', { email, password, email_confirm: true });
  const user = await made.json().catch(() => ({}));
  if (!made.ok) {
    const m = JSON.stringify(user);
    if (/already|exists/i.test(m)) return json(409, { code: 'exists' });
    if (/password|weak|pwned/i.test(m)) return json(400, { code: 'weak' });
    return json(400, { code: 'invalid' });
  }
  if (state === 'new') {
    const row = await api('/rest/v1/customers', { name, email, phone, area: s('area', 20) || 'hulhumale', address: s('address'), business: b.business === true, contact: s('contact'), user_id: user.id });
    if (!row.ok) { // no half made accounts
      await fetch(`${URL_}/auth/v1/admin/users/${user.id}`, { method: 'DELETE', headers: H });
      return json(409, { code: 'prove' });
    }
  }
  return json(200, { ok: true }); // 'owner': my_customer() links the existing row on first sign in
});
