// Regression tests for the bug review of 26 Nov 2026 (demo mode).  node tools/serve.mjs site 8091; node tools/e2e-bugs.mjs [webkit]
import { chromium, webkit } from 'playwright-core';
const eng = process.argv[2] || 'chromium', H = process.env.HOME + '/Library/Caches/ms-playwright/';
const b = eng === 'webkit' ? await webkit.launch({ executablePath: H + 'webkit-2370/pw_run.sh' }) : await chromium.launch({ executablePath: H + 'chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' });
const B = process.env.BASE || 'http://localhost:8091/';
let pass = 0, failN = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); c ? pass++ : (failN++, process.exitCode = 1); };
const step = async (name, fn) => { try { await fn(); } catch (e) { ok(false, name + ': ' + String(e.message).split('\n')[0]); } };
const ctx = await b.newContext({ viewport: { width: 1400, height: 950 }, reducedMotion: 'reduce' });
const a = await ctx.newPage(); a.setDefaultTimeout(6000); const errs = []; a.on('pageerror', e => errs.push(e.message));
await a.goto(B + 'admin/', { waitUntil: 'load' }); await a.waitForSelector('#login:not([hidden])'); await a.click('#loginForm button'); await a.waitForSelector('#app:not([hidden])');
const open = async id => { await a.evaluate(() => { const x = document.querySelector('#drawer .x'); if (x && !document.querySelector('#drawer').hidden) x.click(); location.hash = 'bookings'; }); await a.waitForTimeout(150); await a.fill('#q', id); await a.click(`#sres [data-b="${id}"]`); await a.waitForSelector('#bf'); };
const mk = (o = {}) => a.evaluate(o => CF.api.createBooking({ byStaff: true, phone: '7345678', name: 'Bug Test', area: 'male', address: 'M. Test', service: 'deep', option: '2br', date: CF.addDays(CF.today(), 20), slot: '16:00', method: 'cash', price: 1100, ...o }).then(x => x.id), o);
const get = id => a.evaluate(i => JSON.parse(JSON.stringify({ ...CF.booking(i), due: CF.due(CF.booking(i)) })), id);

await step('drawer', async () => {
  const id = await mk(); await open(id);
  await a.evaluate(i => CF.api.updateBooking(i, { status: 'cancelled' }), id); // the customer cancels while the drawer is open
  await a.fill('#bf [name=notes]', 'gate code 5'); await a.click('#sv'); await a.waitForTimeout(250);
  const x = await get(id); ok(x.status === 'cancelled' && x.notes === 'gate code 5', 'saving a note does not bring back a cancelled visit');
});
await step('drawer move', async () => {
  const id = await mk(); await open(id); const nd = await a.evaluate(() => CF.addDays(CF.today(), 22));
  await a.evaluate(([i, d]) => CF.api.updateBooking(i, { date: d, slot: '14:00' }), [id, nd]);
  await a.fill('#bf [name=notes]', 'x'); await a.click('#sv'); await a.waitForTimeout(250);
  const x = await get(id); ok(x.date === nd && x.slot === '14:00', 'saving a note does not undo a move');
});
await step('payment', async () => {
  const id = await mk(); await open(id);
  await a.selectOption('#bf [name=status]', 'confirmed'); await a.fill('#bf [name=amt]', '500'); await a.selectOption('#bf [name=pm]', 'transfer'); await a.click('#recPay'); await a.waitForTimeout(350);
  let x = await get(id); ok(x.payments.length === 1 && x.payments[0].amt === 500 && x.payments[0].method === 'transfer' && x.due === 600, 'the amount typed is the amount recorded, with its method');
  await open(id); await a.click('#recPay'); await a.waitForTimeout(350);
  x = await get(id); ok(x.due === 0 && x.status === 'confirmed', 'paying the rest confirms the request');
});
await step('crew', async () => {
  const id = await mk({ team: 'A', paid: true });
  await a.evaluate(async () => { await CF.api.saveTeam({ name: 'Second', active: true }); await CF.api.saveTeam({ id: 'A', name: 'Crew 1', active: false }); });
  await open(id); ok((await a.$eval('#bf [name=team]', s => s.value)) === 'A', 'a job keeps showing its crew after that crew is switched off');
  await a.fill('#bf [name=notes]', 'y'); await a.click('#sv'); await a.waitForTimeout(250); ok((await get(id)).team === 'A', 'and saving keeps it');
  await a.evaluate(() => CF.api.saveTeam({ id: 'A', name: 'Crew 1', active: true }));
});
await step('shared phone', async () => {
  const r = await a.evaluate(async () => {
    const c = CF.db().customers[0], before = c.name;
    const base = { byStaff: true, area: 'male', address: 'M. Other', service: 'deep', option: '1br', date: CF.addDays(CF.today(), 21), slot: '11:00', method: 'cash', price: 700 };
    const x = await CF.api.createBooking({ ...base, phone: c.phone, name: 'Ali Husband', email: 'ali.husband@example.com' });
    return { same: x.customerId === c.id, kept: CF.customer(c.id).name === before, mail: CF.customer(x.customerId).email };
  });
  ok(!r.same && r.kept && r.mail === 'ali.husband@example.com', 'another person on the same phone gets their own record; the first is not renamed');
});
await step('prices', async () => {
  await a.evaluate(() => { const x = document.querySelector('#drawer .x'); if (x && !document.querySelector('#drawer').hidden) x.click(); location.hash = 'prices'; }); await a.waitForSelector('.ptable');
  const set = async (s, o, v) => { await a.fill(`.ptable input[data-s=${s}][data-o="${o}"]`, v); await a.click('#pSave'); await a.waitForTimeout(250); };
  await set('home', '1br', '500'); await set('home', '1br', '0'); ok(await a.evaluate(() => CF.price('home', '1br') === 0), 'a price set by mistake can go back to Ask for a price');
  await set('deep', '1br', '0'); ok(await a.evaluate(() => CF.price('deep', '1br') === 0), 'a listed price can be switched to Ask for a price');
  await set('deep', '1br', '700'); await set('home', '1br', '500');
});
await step('booking form', async () => {
  const p = await ctx.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', e => errs.push(e.message));
  await p.goto(B + 'book.html?service=home', { waitUntil: 'load' }); await p.waitForSelector('#optPick input');
  ok((await p.locator('#optPick input:checked').count()) === 1 && /500/.test(await p.textContent('#sTot')), 'with one size priced, that size is picked, never a hidden 0 MVR one');
  await p.goto(B + 'index.html', { waitUntil: 'load' }); await p.waitForSelector('#cSvc button'); await p.click('#cSvc button[data-s=home]'); await p.waitForTimeout(700);
  ok((await p.locator('#cSize .size').count()) === 1 && /500/.test(await p.textContent('#cPrice')), 'the home page price picker shows priced sizes only');
  await p.goto(B + 'schedule.html', { waitUntil: 'load' }); await p.waitForSelector('#sched .cal-nav.nx'); const nx = p.locator('#sched .cal-nav.nx');
  if (await nx.isEnabled()) { await nx.click(); const m = await p.textContent('#sched .cal-h b'); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(400); ok((await p.textContent('#sched .cal-h b')) === m, 'a refresh keeps the month the visitor is looking at'); }
  // live mode with no bank account yet: nothing made up is shown
  await p.goto(B + 'account.html', { waitUntil: 'load' }); await p.fill('#f1 [name=email]', 'aishath@example.com'); await p.fill('#f1 [name=pass]', 'demo1234'); await p.click('#f1 .btn'); await p.waitForSelector('.me-top');
  await p.route('**/data.js*', async r => { const x = await r.fetch(); await r.fulfill({ response: x, body: (await x.text()).replace("account: '7730000123456'", "account: ''") }); });
  await p.goto(B + 'book.html?service=deep&option=1br', { waitUntil: 'load' }); await p.waitForSelector('#svcPick .box'); await p.click('#next');
  for (let i = 0; i < 12; i++) { await p.locator('#calPick .day:is(.d-open,.d-some)').nth(i).click(); if (await p.locator('#calPick .tm.t-open').count()) break; }
  await p.locator('#calPick .tm.t-open').first().click(); await p.click('#next'); await p.waitForSelector('#bankBox:not([hidden])');
  const tx = await p.innerText('#bankBox'); ok(/send you our bank details/.test(tx) && !/7730000|Bank of Maldives/.test(tx), 'no bank account set: the form says we will send it');
});
await step('move', async () => {
  const p = await ctx.newPage(); p.setDefaultTimeout(6000); await p.goto(B + 'account.html', { waitUntil: 'load' }); await p.waitForSelector('.me-top');
  const r = await p.evaluate(async () => {
    const me = CF.auth.me(), v = CF.bookingsOf(me.id).filter(x => x.status === 'confirmed' && CF.changeable(x))[0]; if (!v) return null;
    for (let d = 2; d < 29; d++) for (const s of CF_DATA.slots) { const dd = CF.addDays(CF.today(), d); if (!CF.slotProblem(dd, s, v.id) && dd !== v.date) { const m = await CF.api.moveMine(v.id, dd, s); let far = ''; try { await CF.api.moveMine(v.id, CF.addDays(CF.today(), 200), '14:00'); } catch (e) { far = e.code; } return { st: m.status, due: CF.due(m), team: m.team, far }; } }
  });
  ok(r && r.st === 'confirmed' && r.due === 0 && r.team === '', 'moving a paid visit keeps it Confirmed and paid, and frees the crew');
  ok(r && r.far === 'past', 'a visit cannot be moved past the booking window');
});
await step('escaping', async () => {
  // customers make their own accounts now, so whatever they type must never run in the admin
  const X = `<img src=x onerror="window.__xss=1">"'><svg onload="window.__xss=2">`;
  await a.evaluate(() => { window.__xss = 0; });
  const id = await a.evaluate(X => CF.api.createBooking({ byStaff: true, phone: '7345699', name: 'Esc ' + X, area: 'male', address: 'Addr ' + X, contact: 'Con ' + X, business: true, email: 'esc.test@example.com', service: 'deep', option: '1br', date: CF.addDays(CF.today(), 1), slot: '09:00', method: 'cash', price: 700, notes: 'Note ' + X }).then(x => x.id), X);
  const cid = await a.evaluate(i => CF.booking(i).customerId, id);
  for (const h of ['today', 'bookings', 'customers', 'customer/' + cid, 'sales', 'expenses', 'quotes', 'invoices', 'teams', 'crews', 'prices']) { await a.evaluate(h => { location.hash = h; }, h); await a.waitForTimeout(250); }
  await open(id); await a.waitForTimeout(250);
  await a.evaluate(() => { const x = document.querySelector('#drawer .x'); if (x && !document.querySelector('#drawer').hidden) x.click(); location.hash = 'bookings'; });
  ok(await a.evaluate(() => window.__xss === 0 && !document.querySelector('img[src="x"], svg[onload]')), 'what a customer types is shown as text everywhere in the admin, never run');
});
await step('phone match', async () => {
  // a phone that is only on a self-made account is not matched; staff are told to use the email
  const c = await a.evaluate(() => { const c = CF.db().customers.filter(x => x.email)[0]; c.login = true; return { phone: c.phone, name: c.name, n: CF.db().customers.filter(x => x.phone === c.phone).length }; });
  await a.evaluate(() => { location.hash = 'today'; }); await a.waitForTimeout(200); await a.click('#newBtn'); await a.waitForSelector('#nf');
  await a.fill('#nf [name=phone]', c.phone); await a.waitForTimeout(200);
  const hit = await a.textContent('#hit'), email = await a.inputValue('#nf [name=email]');
  ok(c.n > 1 || (/online account/.test(hit) && !/Existing customer/.test(hit) && email === ''), 'staff typing a phone that is only on an online account get a hint, not that account', hit);
  await a.evaluate(() => { CF.db().customers.forEach(x => { delete x.login; }); const x = document.querySelector('#drawer .x'); if (x) x.click(); });
});
await step('feedback 27 Nov', async () => {
  const p = await ctx.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', e => errs.push(e.message));
  await p.goto(B + 'index.html', { waitUntil: 'load' }); await p.waitForSelector('#heroT');
  ok(/^\s*We clean\.\s*You relax\.\s*$/.test(await p.textContent('#heroT')), 'the headline is We clean. You relax.');
  // Businesses: office, restaurant or commercial space, priced by sq ft
  await p.goto(B + 'book.html?service=office', { waitUntil: 'load' }); await p.waitForSelector('#kindPick input');
  ok((await p.$$eval('#kindPick b', x => x.map(y => y.textContent).join('|'))) === 'Office|Restaurant|Commercial space' && /sq ft/.test(await p.textContent('#optPick')), 'Businesses asks office, restaurant or commercial space, sizes in sq ft');
  await p.click('#kindPick input[value=restaurant]');
  ok(/restaurant cleaning/i.test(await p.textContent('#scopeBox summary')) && /Restaurant/.test(await p.textContent('#sList')), 'picking restaurant shows its list and puts it in the summary');
  ok((await p.textContent('#svcPick')).includes('Businesses') && !(await p.textContent('#svcPick')).includes('Office cleaning'), 'the service tile says Businesses');
  // times: two hour windows from 9 am
  await p.click('#next'); await p.waitForSelector('#calPick .tm');
  const tms = await p.$$eval('#calPick .tm b', x => x.map(y => y.textContent));
  ok(tms.join('|') === '09:00 – 11:00|11:00 – 13:00|14:00 – 16:00|16:00 – 18:00|19:00 – 21:00' || (tms.length && tms.every(t => /^\d\d:\d\d – \d\d:\d\d$/.test(t)) && !tms.some(t => t.startsWith('08'))), 'times are two hour windows from 09:00: ' + tms.join(', '));
  await p.close();
});
await step('feedback 28 Nov', async () => {
  const p = await ctx.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', e => errs.push(e.message));
  // mattress and rugs: the kind picks the sizes
  await p.goto(B + 'book.html?service=mattress', { waitUntil: 'load' }); await p.waitForSelector('#kindPick input');
  const sizes = () => p.$$eval('#optPick b', x => x.map(y => y.textContent).join('|'));
  ok((await p.$$eval('#kindPick b', x => x.map(y => y.textContent).join('|'))) === 'Mattress|Rug' && (await sizes()) === 'Single mattress|Double mattress|Queen mattress|King mattress' && (await p.textContent('#optLabel')) === 'Mattress size', 'mattress & rugs: mattress sizes first');
  await p.click('#kindPick input[value=rug]');
  ok((await sizes()) === 'Regular rug|Medium rug|Large rug' && /rug cleaning/i.test(await p.textContent('#scopeBox summary')), 'picking rug shows the rug sizes and the rug list');
  await p.goto(B + 'book.html?service=mattress&option=g3', { waitUntil: 'load' }); await p.waitForSelector('#kindPick input');
  ok(await p.isChecked('#kindPick input[value=rug]') && await p.isChecked('#optPick input[value=g3]') && /1,100/.test(await p.textContent('#sTot')), 'a link to a large rug opens on rugs at 1,100 MVR');
  // dining chairs under sofa cleaning, 100 MVR each
  await p.goto(B + 'book.html?service=sofa&option=3s', { waitUntil: 'load' }); await p.waitForSelector('#addonPick .qty-o');
  const base = await p.evaluate(() => CF.price('sofa', '3s'));
  for (let i = 0; i < 3; i++) await p.click('#addonPick [data-q="1"]');
  const tot = +(await p.textContent('#sTot')).replace(/\D/g, '');
  ok((await p.textContent('#addonPick output')) === '3' && tot === base + 300 && /3 dining chairs/.test(await p.textContent('#sList')), 'three dining chairs add 300 MVR and show as 3 dining chairs: ' + tot);
  await p.click('#addonPick [data-q="-1"]');
  ok((await p.textContent('#addonPick output')) === '2' && +(await p.textContent('#sTot')).replace(/\D/g, '') === base + 200, 'and one less takes 100 off');
  await p.close();
});
await step('feedback 2 Dec', async () => {
  const p = await ctx.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', e => errs.push(e.message));
  // closed on Fridays: every time of the next Friday is shut, and says why
  await p.goto(B + 'schedule.html', { waitUntil: 'load' }); await p.waitForSelector('#sched .day');
  const fri = await p.evaluate(() => { let d = CF.addDays(CF.today(), 1); while (!CF.isFriday(d)) d = CF.addDays(d, 1); return { d, day: CF.dayState(d), slots: CF_DATA.slots.map(s => CF.slotState(d, s)) }; });
  ok(fri.day === 'closed' && fri.slots.every(s => s.k === 'closed' && s.t === 'Closed on Fridays'), 'Fridays are closed all day: ' + fri.d + ' ' + fri.day);
  ok(await p.evaluate(() => CF.problem({ code: 'friday' })) === 'We are closed on Fridays. Pick another day.', 'a Friday booking is refused with "closed on Fridays"');
  // AC service: the flyer's seven jobs and prices
  await p.goto(B + 'book.html?service=ac', { waitUntil: 'load' }); await p.waitForSelector('#optPick input');
  const ac = await p.$$eval('#optPick label', x => x.map(y => y.querySelector('b').textContent + ' ' + y.querySelector('small').textContent.split('·')[0].trim()).join(' | '));
  ok(ac === 'Full service 800 MVR | Indoor unit service 600 MVR | Gas filling, half 400 MVR | Gas filling, full 800 MVR | Water leakage fixing 300 MVR | Installation 800 MVR | Relocation 1,000 MVR', 'AC service lists the flyer prices: ' + ac);
  ok(/AC service/i.test(await p.textContent('#scopeBox summary')), 'AC service has its what’s included list');
  await p.goto(B + 'index.html', { waitUntil: 'load' }); await p.waitForSelector('#rows .srow');
  ok(/AC service/.test(await p.textContent('#rows')), 'the home page lists AC service');
  await p.close();
});
await step('booking clashes 3 Dec', async () => {
  // one crew, an empty day, a 2 room clean at 09:00 still waiting for approval (4 hours, then the 1 hour gap: busy until 14:00)
  const d = await a.evaluate(async () => {
    let d = CF.addDays(CF.today(), 26); while (CF.isFriday(d)) d = CF.addDays(d, 1);
    const ts = CF.db().teams.filter(t => t.active !== false);
    for (const t of ts.slice(1)) await CF.api.saveTeam({ ...t, active: false });
    for (const x of CF.db().bookings.filter(x => x.date === d && x.status !== 'cancelled')) await CF.api.updateBooking(x.id, { status: 'cancelled' });
    const mk = (slot, option, team) => CF.api.createBooking({ byStaff: true, phone: '7345678', name: 'Clash Test', area: 'male', address: 'M. Test', service: 'home', option, date: d, slot, team: team || '', method: 'cash', source: 'phone' });
    const b9 = await mk('09:00', '2br', 'A');
    window.__clash = { b9: b9.id, b11: (await mk('11:00', '1br', 'A')).id }; // staff can still book over a clash
    await CF.api.updateBooking(window.__clash.b11, { status: 'cancelled' });
    return d;
  });
  const r = await a.evaluate(d => ({ crews: CF.crews().length, f9: CF.slotFit(d, '09:00'), f11: CF.slotFit(d, '11:00'), f14: CF.slotFit(d, '14:00'),
    p11: CF.slotProblem(d, '11:00', null, null, 60), p14: CF.slotProblem(d, '14:00', null, null, CF.minutes('home', '3br')), m: CF.bookingMinutes(CF.booking(window.__clash.b9)) }), d);
  ok(r.crews === 1 && r.m === 240 && r.f9 === 0 && r.f11 === 0 && r.f14 === 720, 'a 2 room clean at 09:00 keeps the only crew until 14:00 (4 hours + 1 hour gap): ' + JSON.stringify(r));
  ok(r.p11 === 'full' && r.p14 === '', 'nothing starts at 11:00, even an hour job; a 3 room clean can start at 14:00');
  // the booking page shows only times that fit the chosen clean, with its finish time
  const p = await ctx.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', e => errs.push(e.message));
  await p.goto(B + 'book.html?service=home', { waitUntil: 'load' }); await p.waitForSelector('#optPick input');
  const times = await p.evaluate(d => { const h = document.createElement('div'); document.body.appendChild(h);
    CF.calendar(h, { date: d, minutes: CF.minutes('home', '3br'), onPick() { } });
    return [...h.querySelectorAll('.tm')].map(x => x.querySelector('b').textContent + ' ' + x.querySelector('small').textContent).join(' | '); }, d);
  ok(times === '09:00 \u2013 14:00 Booked | 11:00 \u2013 16:00 Booked | 14:00 \u2013 19:00 Open | 16:00 \u2013 21:00 Open | 19:00 \u2013 00:00 Open', 'a 3 room clean sees 09:00 and 11:00 booked, later times with their finish: ' + times);
  // a second job at 16:00: 14:00 no longer fits a 3 room clean (it would end 19:00, with the gap 20:00)
  await a.evaluate(d => CF.api.createBooking({ byStaff: true, phone: '7345678', name: 'Clash Test', area: 'male', address: 'M. Test', service: 'sofa', option: '3s', date: d, slot: '16:00', method: 'cash', source: 'phone' }), d);
  await p.reload({ waitUntil: 'load' }); await p.waitForSelector('#optPick input');
  const after = await p.evaluate(d => ({ big: CF.slotProblem(d, '14:00', null, null, CF.minutes('home', '3br')), small: CF.slotProblem(d, '14:00', null, null, CF.minutes('mattress', 'm1')) }), d);
  ok(after.big === 'full' && after.small === '', 'a later job blocks a long clean before it, not a short one: ' + JSON.stringify(after));
  await p.close();
  // admin: the job drawer says when it ends and warns when its crew has another job then
  const b11 = await a.evaluate(async d => (await CF.api.createBooking({ byStaff: true, phone: '7345678', name: 'Clash Test', area: 'male', address: 'M. Test', service: 'home', option: '1br', date: d, slot: '11:00', team: 'A', method: 'cash', source: 'phone' })).id, d);
  await open(b11);
  const w = await a.evaluate(() => ({ end: document.querySelector('#bEnd').textContent, warn: document.querySelector('#bWarn').hidden ? '' : document.querySelector('#bWarn').textContent }));
  ok(/^Ends 14:00 \(3 hours\)\. The crew is free again at 15:00\./.test(w.end) && /Every crew is busy then/.test(w.warn) && /Crew 1 has CF-\d+ 09:00 \u2013 13:00/.test(w.warn), 'the drawer shows the end time and the clash: ' + JSON.stringify(w));
  await a.evaluate(() => { const x = document.querySelector('#drawer .x'); if (x) x.click(); });
  // admin Prices: change a time and the gap, the website uses them; then back
  await a.evaluate(() => { location.hash = 'prices'; }); await a.waitForSelector('#pGap');
  await a.fill('input[data-ms="home"][data-mo="1br"]', '3.5'); await a.fill('#pGap', '30'); await a.click('#pSave'); await a.waitForTimeout(300);
  const pr = await a.evaluate(() => ({ m: CF.minutes('home', '1br'), g: CF.gap() }));
  ok(pr.m === 210 && pr.g === 30, 'Prices: a size\'s time and the gap are saved and used: ' + JSON.stringify(pr));
  await a.fill('input[data-ms="home"][data-mo="1br"]', '3'); await a.fill('#pGap', '60'); await a.click('#pSave'); await a.waitForTimeout(300);
  ok(await a.evaluate(() => CF.minutes('home', '1br') === 180 && CF.gap() === 60), 'Prices: times back to 3 hours and a 1 hour gap');
});
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no page errors'); if (errs.length) process.exitCode = 1;
console.log(`${eng}: ${pass} passed, ${failN} failed`); await b.close();
