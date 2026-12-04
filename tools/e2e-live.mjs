// Live smoke test against Vercel + Supabase:  bash tools/e2e-live.sh [webkit]   (takes the settings and logins, and cleans up)
// Customers sign in by email code. The test never sends mail: it answers the site's "send me a code" call itself and
// reads a fresh code from the Supabase admin API (generate_link). Test customers use @example.com, which the notify
// function never mails. Needs SUPABASE_REF, STAFF_EMAIL, STAFF_PASSWORD, BASE. SEEDED=1 also expects the sample data.
import { chromium, webkit } from 'playwright-core';
const eng = process.argv[2] || 'chromium';
const b = eng === 'webkit' ? await webkit.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/webkit-2370/pw_run.sh' }) : await chromium.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' });
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
const p = await ctx.newPage(), adm = await ctx.newPage(); // one browser: staff and customer sessions must not clash
const errs = []; for (const pg of [p, adm]) pg.on('pageerror', e => errs.push(e.message));
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const B = process.env.BASE || 'https://cleanforcemv.vercel.app/';
const API = `https://${process.env.SUPABASE_REF}.supabase.co`, SEEDED = process.env.SEEDED === '1';
const txt = async (s, pg = p) => (await pg.textContent(s)) || '';
const EM = 'live.test@example.com', PHONE = '7654321';
const freeTime = '.tm:is(.t-open,.t-few)';

const PW = 'live test ' + Math.random().toString(36).slice(2) + 'Q7';

// admin first, so we can watch the booking arrive by realtime
await adm.goto(B + 'admin/', { waitUntil: 'load' });
await adm.waitForSelector('#login:not([hidden])'); ok((await txt('#uLbl', adm)) === 'Email', 'admin asks for an email in live mode');
await adm.fill('#loginForm [name=user]', process.env.STAFF_EMAIL); await adm.fill('#loginForm [name=pass]', process.env.STAFF_PASSWORD);
await adm.click('#loginForm button'); await adm.waitForSelector('#app:not([hidden])', { timeout: 20000 });
if (SEEDED) { ok(await adm.evaluate(() => CF.db().bookings.length) > 200, 'staff sees the bookings from the database'); ok(await adm.evaluate(() => CF.db().customers.filter(c => c.email).length) > 50, 'customers have emails'); }
await adm.waitForTimeout(2500); ok(!/New data/.test(await txt('#toast', adm)), 'signing in does not announce new data');

// public pages: no crews, no customers, no job counts
await p.goto(B, { waitUntil: 'load' }); await p.waitForSelector('#rows .srow'); ok((await p.locator('#rows .srow').count()) === 9 && /hours/.test(await txt('#rows')), 'grid of 9 services with hours');
await p.waitForFunction(() => /\d{2}:\d{2}/.test(document.querySelector('#nextT').textContent)); ok(true, 'next free time ' + await txt('#nextT'));
ok(await p.evaluate(() => { const d = CF.db(); return !d.customers.length && !d.bookings.length && !d.teams && !!d.slotFit; }), 'visitors get no customers, bookings or crews');
const anonKey = await p.evaluate(() => CF_CONFIG.supabaseAnonKey), get = q => fetch(API + '/rest/v1/' + q, { headers: { apikey: anonKey, Authorization: 'Bearer ' + anonKey } }).then(r => r.status);
ok((await get('teams?select=*')) >= 400 && (await get('rpc/slot_counts?p_from=2026-11-24&p_to=2026-12-01')) >= 400 && (await get('expenses?select=*')) >= 400, 'crews, job counts and expenses are closed to the public');
ok((await fetch(API + '/rest/v1/rpc/create_booking', { method: 'POST', headers: { apikey: anonKey, Authorization: 'Bearer ' + anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_phone: PHONE, p_name: 'Live Test', p_area: 'male', p_address: 'x', p_service: 'home', p_option: '1br', p_date: new Date(Date.now() + 25 * 864e5).toISOString().slice(0, 10), p_slot: '16:00', p_email: 'live.anon@example.com' }) }).then(r => r.text())).includes('sign_in'), 'the database refuses a booking without a login');

// a visitor with the booking form open, not signed in, hears the office close a time
const pub = await (await b.newContext()).newPage(); const denied = []; pub.on('response', r => { if (r.status() === 401 || r.status() === 403) denied.push(r.url()); });
await pub.goto(B + 'book.html?service=sofa', { waitUntil: 'load' }); await pub.waitForSelector('#svcPick .box'); await pub.waitForTimeout(2500);
{ const d = await pub.evaluate(() => { for (let i = 3; i < 28; i++) { const x = CF.addDays(CF.today(), i); if (CF.slotState(x, '14:00').k === 'open') return x; } }); await adm.evaluate(d => CF.api.setBlock(d, '14:00', true, 'Live test'), d);
  await pub.waitForFunction(d => CF.slotState(d, '14:00').k === 'closed', d, { timeout: 12000 }).then(() => ok(true, 'a visitor not signed in hears it live on the booking page'), () => ok(false, 'a visitor not signed in did not hear it')); await adm.evaluate(d => CF.api.setBlock(d, '14:00', false), d); ok(!denied.length, 'and the page makes no refused requests ' + denied.join(' ')); }

// sign up from the booking page, then book
await p.goto(B + 'services.html', { waitUntil: 'load' }); await p.waitForSelector('#sofa .m'); ok((await p.$$eval('#sofa .pl .m', m => m.map(x => x.firstChild.textContent).join('|'))) === '700 MVR|900 MVR|1,150 MVR|1,400 MVR|1,650 MVR|1,900 MVR', 'sofa prices are the flyer, no login');
await p.goto(B + 'book.html?service=sofa&option=7s', { waitUntil: 'load' }); await p.waitForSelector('#svcPick .box'); ok((await txt('#sTot')).includes('1,650'), 'booking shows 1,650 before login');
await p.click('#next'); await p.click('#calPick .cal-nav.nx');
// the next month may hold only a day or two of the 30 day window (and Fridays are closed): then stay in this month, latest days first
if ((await p.locator('#calPick .day:is(.d-open,.d-some)').count()) < 3) await p.click('#calPick .cal-nav[data-m="-1"]');
const nDays = await p.locator('#calPick .day:is(.d-open,.d-some)').count();
for (let i = 0; i < Math.min(6, nDays); i++) { await p.locator('#calPick .day:is(.d-open,.d-some)').nth(nDays - 1 - i).click(); if (await p.locator('#calPick ' + freeTime).count()) break; } await p.locator('#calPick ' + freeTime).first().click();
const picked = await p.evaluate(() => [document.querySelector('#calPick .day.on').dataset.d, document.querySelector('#calPick .tm.on').dataset.s]); await p.click('#next'); await p.waitForSelector('#f1'); ok((await txt('#acct')).includes('Sign in to book'), 'asks to sign in at the end');
await p.click('[data-tab=up]'); await p.click('#fu .kind label:has(input[value=business])'); for (const [k, v] of [['name', 'Live Test Lodge'], ['contact', 'Mariyam'], ['email', EM], ['phone', PHONE], ['address', 'Test, please ignore'], ['pass', PW]]) await p.fill('#fu [name=' + k + ']', v);
await p.click('#fu button[type=submit]'); await p.waitForSelector('#signedAs:not([hidden])', { timeout: 20000 }); ok((await txt('#sTot')).includes('1,650') && (await txt('#sList')).includes(picked[1]), 'signed up, clean and time kept');
// the office closes that time: the open form hears it
await adm.evaluate(([d, s]) => CF.api.setBlock(d, s, true, 'Live test'), picked); await p.waitForSelector('#err1:not([hidden])', { timeout: 12000 }).then(() => ok(true, 'a time closed in the admin reaches the open booking form live'), () => ok(false, 'closing did not reach the form'));
await adm.evaluate(([d, s]) => CF.api.setBlock(d, s, false), picked); await p.waitForFunction(([d, s]) => CF.slotState(d, s).k === 'open', picked, { timeout: 12000 }); await p.locator('#calPick .tm[data-s="' + picked[1] + '"]').click(); await p.click('#next');
await p.waitForSelector('#bankBox:not([hidden])'); ok(/\d{10,}/.test(await txt('#bankBox')) && !/send you our bank details/.test(await txt('#bankBox')), 'bank transfer shows the account number');
await p.setInputFiles('[name=slip]', { name: 'slip.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
await p.click('#next'); await p.waitForSelector('.done-box .num', { timeout: 20000 }); const num = (await txt('.done-box .num')).trim(); ok(/^CF-\d+$/.test(num), 'request sent: ' + num);
await adm.waitForFunction(n => !!CF.booking(n), num, { timeout: 12000 }).then(() => ok(true, 'admin gets it live'), () => ok(false, 'admin did not get it'));
ok(await adm.evaluate(n => CF.booking(n).price === 1650 && CF.booking(n).status === 'booked', num), 'a new request at 1,650'); ok(await adm.evaluate(n => CF.api.slipUrl(n), num).then(u => /^https:/.test(u || '')), 'staff can open the slip');
await pub.goto(B + 'schedule.html?date=' + picked[0], { waitUntil: 'load' }); await pub.waitForSelector('#sched .day'); ok(await pub.evaluate(([d, s]) => CF.slotState(d, s).t, picked) === 'Booked', 'one crew: the time shows Booked to a visitor');
await adm.evaluate(([d, s]) => CF.api.setBlock(d, '', true, 'Live test'), picked); await pub.waitForFunction(d => !!document.querySelector('#sched .day.d-closed[data-d="' + d + '"]'), picked[0], { timeout: 12000 }).then(() => ok(true, 'closing a day reaches an open schedule page live'), () => ok(false, 'closing a day did not reach the schedule')); await adm.evaluate(([d]) => CF.api.setBlock(d, '', false), picked);

// the public schedule stays quiet when nothing changes (it used to reload itself for ever)
{ let n = 0; pub.on('request', r => { if (r.url().includes('/rest/v1/')) n++; }); await pub.goto(B + 'schedule.html', { waitUntil: 'load' }); await pub.waitForSelector('#sched .day'); await pub.waitForTimeout(4000); n = 0; await pub.waitForTimeout(8000); ok(n === 0, 'an idle schedule page makes no requests (' + n + ')'); }
// a customer's own token: no table access, no crew, no staff notes; another customer's data closed
await adm.evaluate(n => CF.api.updateBooking(n, { notes: 'STAFF ONLY NOTE', team: 'A' }), num);
{ const tok = await p.evaluate(() => JSON.parse(localStorage.getItem('cleanforce.auth')).access_token), hd = { apikey: anonKey, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' };
  const rows = async t => { const r = await fetch(API + '/rest/v1/' + t + '?select=*', { headers: hd }); return r.ok ? (await r.json()).length : 0; };
  ok((await rows('bookings')) + (await rows('customers')) + (await rows('payments')) + (await rows('expenses')) + (await rows('teams')) === 0, 'a customer reads nothing straight from the tables');
  const mine = await (await fetch(API + '/rest/v1/rpc/my_bookings', { method: 'POST', headers: hd, body: '{}' })).text(); ok(mine.includes(num) && !mine.includes('STAFF ONLY') && !/"team"\s*:\s*"A"/.test(mine), 'their own bookings come without crew or staff notes');
  ok((await fetch(API + '/rest/v1/bookings?id=eq.' + num, { method: 'PATCH', headers: { ...hd, Prefer: 'return=representation' }, body: '{"price":1}' }).then(r => r.ok ? r.json() : [])).length === 0, 'a customer cannot change a price');
  ok((await fetch(API + '/rest/v1/rpc/add_payment', { method: 'POST', headers: hd, body: JSON.stringify({ p_booking: num, p_amt: 1650, p_method: 'cash' }) })).status >= 400, 'a customer cannot record a payment');
  ok((await fetch(API + '/storage/v1/object/slips/pending/anon-' + Date.now() + '.txt', { method: 'POST', headers: { apikey: anonKey, Authorization: 'Bearer ' + anonKey }, body: 'x' })).status >= 400, 'a visitor without a login cannot upload files');
  ok((await (await fetch(API + '/storage/v1/object/list/slips', { method: 'POST', headers: hd, body: '{"prefix":"pending"}' })).json()).length === 0, 'a customer cannot list slips');
  ok((await fetch(API + '/auth/v1/signup', { method: 'POST', headers: { apikey: anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'live.side@example.com', password: 'side door 12345' }) })).status >= 400, 'there is no side door sign up'); }
// confirm and paid, live on track and portal
await p.goto(B + 'account.html', { waitUntil: 'load' }); await p.waitForSelector('.visit'); ok((await txt('.paycard')).includes('Pay to confirm'), 'portal: pay to confirm'); ok(!/7730000123456/.test(await p.evaluate(() => document.body.innerText)), 'no made-up bank account'); ok(!/\bcrew|\bteam/i.test(await txt('#acct')), 'portal shows no crews');
await adm.evaluate(n => CF.api.updateBooking(n, { status: 'confirmed', team: 'A' }), num); ok(await adm.evaluate(n => CF.due(CF.booking(n)) === 0, num), 'confirming records the payment');
await p.waitForFunction(() => /Confirmed and paid/.test(document.querySelector('.visit').textContent), null, { timeout: 12000 }).then(() => ok(true, 'portal shows Confirmed and paid live'), () => ok(false, 'portal did not update'));
for (const c of [EM, PHONE]) { await pub.goto(B + 'track.html?id=' + num + '&contact=' + c, { waitUntil: 'load' }); await pub.waitForSelector('.prog li.now', { timeout: 15000 }); ok((await txt('.prog li.now', pub)) === 'Confirmed and paid' && !/crew|team/i.test(await txt('#trkOut', pub)), 'track by ' + c); }
ok(await pub.evaluate(([n, c]) => CF.api.track(n, c).then(r => r.booking.team === '' && r.booking.notes === ''), [num, EM]), 'tracking never sends the crew or notes');
await adm.evaluate(n => CF.api.updateBooking(n, { status: 'onway' }), num); await pub.waitForFunction(() => /on the way/i.test(document.querySelector('#trkOut').textContent), null, { timeout: 12000 }).then(() => ok(true, 'an open tracking page follows live'), () => ok(false, 'tracking page did not follow')); await adm.evaluate(n => CF.api.updateBooking(n, { status: 'confirmed' }), num);
await pub.goto(B + 'track.html?id=' + num + '&contact=someone@example.com', { waitUntil: 'load' }); await pub.waitForSelector('#trkErr:not([hidden])', { timeout: 15000 }); ok(true, 'another email is refused');
await adm.evaluate(n => CF.api.updateBooking(n, { status: 'booked' }).then(() => CF.api.clearPayments(n)), num); ok(await adm.evaluate(n => CF.booking(n).payments.length === 0, num), 'a payment can be removed');

// crews, documents, expenses
const t2 = await adm.evaluate(() => CF.api.saveTeam({ name: 'Live test crew', members: 'x', active: true })); await pub.goto(B + 'schedule.html', { waitUntil: 'load' }); await pub.waitForSelector('#sched .day'); ok(await pub.evaluate(([d, s]) => CF.slotState(d, s).t, picked) === 'Open', 'a second crew opens the time again'); await adm.evaluate(t => CF.api.saveTeam({ ...t, active: false }), t2);
const ex = await adm.evaluate(() => CF.api.saveExpense({ date: CF.today(), category: 'Other', vendor: 'Live test', amt: 7 })); await adm.evaluate(i => CF.api.deleteExpense(i), ex.id); ok(!!ex.id, 'expense saved and deleted');
const iv = await adm.evaluate(n => CF.api.saveDoc({ id: '', kind: 'invoice', bookingId: n, customerId: CF.booking(n).customerId, name: 'Live test', date: CF.today(), due: CF.today(), items: [{ d: 'x', q: 1, p: 1 }], status: 'unpaid', email: 'live.q@example.com' }), num);
await adm.evaluate(() => location.hash = 'invoices'); await adm.click('[data-doc="' + iv.id + '"]'); let [dl] = await Promise.all([adm.waitForEvent('download', { timeout: 20000 }), adm.click('#dDl')]); ok(dl.suggestedFilename().includes(iv.id), 'staff download ' + dl.suggestedFilename());
await p.goto(B + 'account.html', { waitUntil: 'load' }); await p.waitForSelector('#myDocs [data-doc="' + iv.id + '"]', { timeout: 20000 }); [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.click('#myDocs [data-doc="' + iv.id + '"]')]); ok(dl.suggestedFilename().includes(iv.id), 'the customer downloads their invoice');
ok((await adm.evaluate(n => CF.api.addPayment(n, { amt: 1650, method: 'transfer' }), num)).status === 'confirmed', 'recording the full payment confirms it');
await p.waitForFunction(() => /Confirmed and paid/.test(document.querySelector('.visit').textContent), null, { timeout: 12000 }).catch(() => ok(false, 'portal did not hear the payment'));
await p.click('[data-act=move]'); await p.waitForSelector('#mvCal .day'); await p.locator('#mvCal .day:is(.d-open,.d-some):not(.on)').nth(1).click(); await p.locator('#mvCal ' + freeTime).first().click(); const nt = await p.evaluate(() => document.querySelector('#mvCal .tm.on b').textContent); await p.click('#dYes'); await p.waitForTimeout(2500); ok((await txt('.visit')).includes(nt) && (await txt('.visit')).includes('Confirmed and paid'), 'customer moves the visit; it stays paid');
await p.click('[data-act=cancel]'); await p.click('#dYes'); await p.waitForTimeout(2500); ok((await txt('.visit')).includes('Nothing booked'), 'customer cancels');
await p.click('#out'); await p.fill('#f1 [name=email]', EM); await p.fill('#f1 [name=pass]', 'nope nope'); await p.click('#f1 button[type=submit]'); await p.waitForSelector('#e1:not([hidden])', { timeout: 15000 }); await p.fill('#f1 [name=pass]', PW); await p.click('#f1 button[type=submit]'); await p.waitForSelector('.me-top', { timeout: 20000 }); ok(true, 'wrong password refused, right one signs in');
console.log('TEAM ' + t2.id); console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no page errors'); await b.close();
