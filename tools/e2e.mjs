// node tools/e2e.mjs [webkit]   (serve site/ first: node tools/serve.mjs site 8091, or set BASE)
// Public site + customer portal in demo mode. The admin has its own test: tools/e2e-admin.mjs
import { chromium, webkit } from 'playwright-core';
const eng = process.argv[2] || 'chromium';
const b = eng === 'webkit' ? await webkit.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/webkit-2370/pw_run.sh' }) : await chromium.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' });
// reduced motion: no smooth scrolling under the test's clicks
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' }); const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const B = process.env.BASE || 'http://localhost:8091/';
const txt = async s => (await p.textContent(s)) || '';
const EM = 'test.person@example.com';
const freeDay = '#calPick .day:is(.d-open,.d-some):not(.on)';
const freeTime = '.tm:is(.t-open,.t-few)';

// home
await p.goto(B, { waitUntil: 'load' }); await p.waitForSelector('#rows .srow');
ok((await p.locator('#rows .srow').count()) === 9 && await p.evaluate(() => getComputedStyle(document.querySelector('#rows')).gridTemplateColumns.split(' ').length) === 4, 'pick a clean is a grid of 9');
ok(/\d to \d hours/.test(await txt('#rows')), 'the grid shows hours');
ok(/\d{2}:\d{2}/.test(await txt('#nextT')), 'next free time: ' + await txt('#nextT'));
ok(await p.locator('#our-cleans .vid video').count() === 4 && await p.locator('#why-us .why-list li').count() === 7 && /Why choose Clean Force Maldives/.test(await txt('#why-us h2')), 'our cleans, and why us with the seven points');
ok((await p.getAttribute('#filmBox video.loop', 'data-src')) === 'assets/video/hero-loop.mp4' && /We clean\.\s*You relax\./.test(await txt('#heroT')), 'the hero is the film: We clean. You relax.');
await p.evaluate(() => document.querySelector('#hero').scrollIntoView()); await p.click('#filmPlay'); await p.waitForTimeout(1500); ok(await p.evaluate(() => { const v = document.querySelector('#filmV'); return v.controls && !v.muted && document.querySelector('#filmPlay').hidden; }), 'the film plays with sound on request');
{ // on a phone the film opens full screen with sound and closes back to the page
  const ph = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true })).newPage(); ph.on('pageerror', e => errs.push(e.message));
  await ph.goto(B, { waitUntil: 'load' }); await ph.click('.hv-watch'); await ph.waitForSelector('.film-lay video'); await ph.waitForTimeout(1200);
  const st = await ph.evaluate(() => { const v = document.querySelector('.film-lay video'); return { playing: !v.paused, muted: v.muted, focus: document.activeElement && document.activeElement.id }; });
  ok(st.playing && !st.muted && st.focus === 'filmClose', 'on a phone the film plays full screen with sound');
  await ph.click('#filmClose'); await ph.waitForTimeout(300);
  ok(await ph.evaluate(() => !document.querySelector('.film-lay') && document.querySelector('#filmBox #filmV').hidden && document.body.style.overflow === ''), 'closing the film brings the page back');
  await ph.close();
}
ok(await p.locator('.hdr nav a[href$="#our-cleans"], .hdr nav a[href$="#why-us"], .hdr nav a[href="schedule.html"]').count() === 3, 'header has our cleans, why us, schedule');
ok((await p.$$eval('#tl h3', x => x.map(y => y.textContent).join(' > '))) === 'Book > Confirmed and paid > We clean', 'three steps');
await p.click('#cSvc button[data-s=deep]'); await p.click('#cSize .size[data-o="3br"]'); await p.waitForTimeout(700);
ok((await txt('#cPrice')).includes('1,400') && (await txt('#cLbl')).includes('4 to 5 hours'), 'price picker: deep 3 bedrooms 1,400, 4 to 5 hours');
ok(!/\bCrew \d|\bcrews? (A|B|C|D)\b|\bjobs? (left|booked)\b/i.test(await p.evaluate(() => document.body.innerText)), 'no crew names or job counts on the home page');

// book needs a login and keeps the choices
// prices are open to everyone
for (const [o, v] of [['3s', '700'], ['4s', '900'], ['5s', '1,150'], ['6s', '1,400'], ['7s', '1,650'], ['8s', '1,900']]) { if (o === '3s') await p.click('#cSvc button[data-s=sofa]'); await p.click('#cSize .size[data-o="' + o + '"]'); await p.waitForTimeout(650); ok((await txt('#cPrice')) === v, 'sofa ' + o + ' = ' + v); }
await p.goto(B + 'services.html', { waitUntil: 'load' }); await p.waitForSelector('.svc'); const sv = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.svc')].map(s => [s.id, [...s.querySelectorAll('.pl .m')].map(m => m.firstChild.textContent).join('|')])));
ok(sv.sofa === '700 MVR|900 MVR|1,150 MVR|1,400 MVR|1,650 MVR|1,900 MVR' && sv.deep === '700 MVR|1,100 MVR|1,400 MVR' && sv.move === sv.deep && sv.monthly === '1,000 MVR|2,000 MVR|2,500 MVR' && sv.office === '600 MVR|1,000 MVR|1,300 MVR|1,500 MVR|Ask for a price', 'services page shows the price list (businesses by sq ft): ' + JSON.stringify(sv));
ok(/Ask for a price/.test(await txt('#home')) && /Ask for a price/.test(await txt('#bath')), 'services without a price say Ask for a price');
await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(700); await p.click('.hdr .side .btn'); await p.waitForSelector('#svcPick .box'); ok(/hours/.test(await txt('#svcPick')) && /MVR/.test(await txt('#optPick')), 'Book a clean shows prices before any login');
await p.goto(B + 'book.html?service=deep&option=3br', { waitUntil: 'load' }); await p.waitForSelector('#svcPick .box'); ok((await txt('#sTot')).includes('1,400'), 'total before login');
ok(await p.evaluate(() => CF.api.createBooking({ name: 'X Y', phone: '7654321', email: 'a@example.com', area: 'male', address: 'abc', service: 'home', option: '1br', date: CF.addDays(CF.today(), 3), slot: '14:00' }).then(() => 'made', e => e.code)) === 'sign_in', 'no booking without a login');
await p.click('#next'); await p.click('#next'); ok(!(await p.isHidden('#err1')), 'cannot continue without a time');
ok(await p.locator('#calPick .day.on:is(.d-open,.d-some)').count() === 1, 'the calendar opens on a free day'); await p.click('#calPick .cal-nav.nx');
// the next month may hold only a day or two of the 30 day window (and Fridays are closed): if it has no free day, go back a month
if (!(await p.locator('#calPick .day:is(.d-open,.d-some)').count())) await p.click('#calPick .cal-nav[data-m="-1"]');
await p.locator('#calPick .day:is(.d-open,.d-some)').last().click(); await p.locator('#calPick ' + freeTime).first().click();
const picked = await p.evaluate(() => [document.querySelector('#calPick .day.on').dataset.d, document.querySelector('#calPick .tm.on').dataset.s]); ok((await txt('#next')).includes('Sign in to continue'), 'sign in only at the end'); await p.click('#next'); await p.waitForSelector('#f1'); ok((await txt('#acct')).includes('Sign in to book'), 'asks to sign in');
await p.click('[data-tab=up]'); for (const [k, v] of [['name', 'Test Person'], ['email', EM], ['phone', '7654321'], ['address', 'Hiya Tower 3, Flat 05-02'], ['pass', 'clean house 1']]) await p.fill('#fu [name=' + k + ']', v);
await p.click('#fu button[type=submit]'); await p.waitForSelector('#signedAs:not([hidden])'); ok((await txt('#sTot')).includes('1,400') && (await txt('#sList')).includes(picked[1]), 'back at the last step with the clean and time kept'); ok(await p.locator('#svcPick .pk-ic .ico').count() === 7, 'form shows icons (7 bookable services)');
ok((await txt('#signedAs')).includes('Test Person') && await p.isHidden('#nameField'), 'booking knows who you are');
ok(!(await p.isHidden('#bankBox')), 'bank details shown'); ok((await txt('#next')).includes('1,400'), 'button says the price');
// the office closes that time in another tab: this tab hears it
const adm = await ctx.newPage(); await adm.goto(B + 'admin/', { waitUntil: 'load' }); await adm.click('#loginForm button'); await adm.waitForSelector('#app:not([hidden])');
await adm.evaluate(([d, s]) => CF.api.setBlock(d, s, true, 'Test'), picked); await p.waitForTimeout(400);
ok(!(await p.isHidden('#err1')) && (await txt('#err1')).includes('just taken'), 'a time closed in the admin leaves the open booking form at once');
await adm.evaluate(([d, s]) => CF.api.setBlock(d, s, false), picked); await p.waitForTimeout(300); await p.locator('#calPick .tm[data-s="' + picked[1] + '"]').click(); await p.click('#next');
await p.click('#next'); await p.waitForSelector('.done-box .num'); const num = (await txt('.done-box .num')).trim(); ok(/^CF-\d+$/.test(num) && (await txt('.done-box')).includes('Request sent'), 'request sent ' + num);
await p.goto(B + 'schedule.html?date=' + picked[0], { waitUntil: 'load' }); await p.waitForSelector('#sched .day');
ok(await p.evaluate(([d, s]) => CF.slotState(d, s).t, picked) === 'Booked', 'one crew: that time is now booked');
ok(!/crew|team|Test Person/i.test(await txt('#sched')), 'the schedule shows no crews or names');
await adm.evaluate(d => CF.api.setBlock(d, '', true, 'Holiday'), picked[0]); await p.waitForTimeout(400); ok(await p.locator('#sched .day.d-closed[data-d="' + picked[0] + '"]').count() === 1, 'a closed day shows on the open schedule at once'); await adm.evaluate(d => CF.api.setBlock(d, '', false), picked[0]);
await adm.evaluate(() => CF.api.saveTeam({ name: 'Crew 2', members: 'Ali', active: true })); await p.waitForTimeout(400); ok(await p.evaluate(([d, s]) => CF.slotState(d, s).t, picked) === 'Open', 'adding a crew opens the time again');
await p.click('.hdr .theme-btn'); await p.reload({ waitUntil: 'load' }); ok(await p.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'dark mode sticks'); await p.click('.hdr .theme-btn');

// track and portal follow the three steps
await p.goto(B + 'track.html?id=' + num + '&contact=' + encodeURIComponent(EM), { waitUntil: 'load' }); await p.waitForSelector('#trkOut .prog'); ok((await txt('#trkOut')).includes('confirmed once paid'), 'track: waiting for payment');
await adm.evaluate(n => CF.api.updateBooking(n, { status: 'confirmed' }), num); await p.waitForTimeout(400);
ok((await txt('.prog li.now')) === 'Confirmed and paid' && (await txt('#trkOut')).includes('Paid'), 'confirmed in the admin shows on the open track page, paid');
await p.goto(B + 'track.html?id=' + num + '&contact=7654321', { waitUntil: 'load' }); await p.waitForSelector('#trkOut .prog'); ok(!/crew|team/i.test(await txt('#trkOut')), 'track by phone, no crews');
await p.goto(B + 'track.html?id=' + num + '&contact=no@example.com', { waitUntil: 'load' }); await p.waitForSelector('#trkErr:not([hidden])'); ok(true, 'wrong email refused');
await p.goto(B + 'account.html', { waitUntil: 'load' }); await p.waitForSelector('.visit'); ok((await txt('.visit')).includes('Confirmed and paid') && await p.locator('.dots5 i').count() === 3 && await p.locator('.paycard').count() === 0, 'portal: three steps, nothing to pay');
ok(!/\bcrew|\bteam/i.test(await txt('#acct')), 'portal shows no crews');
await adm.evaluate(n => CF.api.updateBooking(n, { status: 'cleaning' }), num); await p.waitForTimeout(400); ok((await txt('.visit')).includes('Cleaning now'), 'portal follows the admin live');
await adm.evaluate(n => CF.api.updateBooking(n, { status: 'booked' }).then(() => CF.api.clearPayments(n)), num); await p.waitForTimeout(400); ok((await txt('.paycard')).includes('Pay to confirm') && (await txt('.paycard')).includes('7730000123456'), 'unpaid request: pay to confirm with bank details');
await p.setInputFiles('.paycard input[type=file]', { name: 'slip.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgo=', 'base64') }); await p.waitForTimeout(300); ok((await txt('.paycard')).includes('Slip sent'), 'slip upload');
await p.click('[data-act=move]'); await p.waitForSelector('#mvCal .day'); if ((await p.locator('#mvCal .cal-nav.nx').isEnabled()) && !(await p.locator('#mvCal .day:is(.d-open,.d-some):not(.on)').count())) await p.click('#mvCal .cal-nav.nx'); await p.locator('#mvCal .day:is(.d-open,.d-some):not(.on)').first().click(); await p.locator('#mvCal ' + freeTime).first().click(); const nt = await p.evaluate(() => document.querySelector('#mvCal .tm.on b').textContent); await p.click('#dYes'); await p.waitForTimeout(300); ok((await txt('.visit')).includes(nt), 'change the time');
await p.click('[data-act=cancel]'); await p.click('#dYes'); await p.waitForTimeout(300); ok((await txt('.visit')).includes('Nothing booked'), 'cancel');
await p.click('#out'); await p.fill('#f1 [name=email]', 'aishath@example.com'); await p.fill('#f1 [name=pass]', 'wrong'); await p.click('#f1 button[type=submit]'); await p.waitForTimeout(200); ok((await txt('#e1')).includes('Wrong'), 'wrong password refused');
await p.fill('#f1 [name=pass]', 'demo1234'); await p.click('#f1 button[type=submit]'); await p.waitForSelector('.hrow'); const all = await p.locator('.hrow').count(); await p.click('[data-pay=paid]'); ok(await p.locator('.hrow').count() > 0 && await p.locator('.hrow').count() <= all, 'history filter');
await p.click('#out'); await p.click('[data-tab=up]'); for (const [k, v] of [['name', 'Any One'], ['email', 'hassan.hameed@example.com'], ['phone', '7654000'], ['pass', 'another pass 1']]) await p.fill('#fu [name=' + k + ']', v); await p.click('#fu button[type=submit]'); await p.waitForTimeout(250); ok(!(await p.isHidden('#uProve')), 'an email with bookings must be proved');
await p.goto(B + 'account.html?next=https://evil.example/', { waitUntil: 'load' }); await p.waitForSelector('#f1'); ok((await txt('#acct')).includes('My bookings'), 'next only leads to the booking page');
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no page errors'); await b.close();
