// node tools/e2e-admin.mjs [chromium|webkit]    staff admin: board, schedule, customers, dark mode, phone width
// Serve site/ on 8091 first (node tools/serve.mjs site 8091), or set BASE. SHOTS=1 also writes ref/qa/admin-*.png
import { chromium, webkit } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const eng = process.argv[2] || 'chromium';
const HOME = process.env.HOME;
const b = eng === 'webkit'
  ? await webkit.launch({ executablePath: HOME + '/Library/Caches/ms-playwright/webkit-2370/pw_run.sh' })
  : await chromium.launch({ executablePath: HOME + '/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' });
const B = process.env.BASE || 'http://localhost:8091/';
const QA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ref', 'qa');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; process.exitCode = 1; } console.log((c ? 'PASS ' : 'FAIL ') + m); };
const errs = [];
const watch = (p, tag) => { p.on('pageerror', e => errs.push(tag + ': ' + e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|fonts\.g/.test(m.text())) errs.push(tag + ' console: ' + m.text()); }); };

async function open(w, h, tag, scheme) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme || 'light' });
  const p = await ctx.newPage(); watch(p, tag);
  await p.goto(B + 'admin/', { waitUntil: 'networkidle' });
  await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await p.reload({ waitUntil: 'networkidle' });
  await p.fill('#loginForm [name=user]', 'admin'); await p.fill('#loginForm [name=pass]', 'cleanforce');
  await p.click('#loginForm button[type=submit]'); await p.waitForSelector('#app:not([hidden])');
  return { ctx, p };
}
const go = async (p, h) => { await p.evaluate(x => { location.hash = x; }, h); await p.waitForTimeout(150); };
const st = (p, id) => p.evaluate(i => CF.booking(i).status, id);
/* HTML5 drag and drop, fired by hand so it runs the same in every engine */
async function dnd(p, srcSel, dstSel) {
  return p.evaluate(([s, d]) => {
    const src = document.querySelector(s), dst = document.querySelector(d);
    if (!src || !dst) return false;
    const dt = new DataTransfer();
    const fire = (el, type) => {
      let ev;
      try { ev = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }); } catch (e) { ev = null; }
      if (!ev || !ev.dataTransfer) { ev = new Event(type, { bubbles: true, cancelable: true }); Object.defineProperty(ev, 'dataTransfer', { value: dt }); }
      el.dispatchEvent(ev);
    };
    fire(src, 'dragstart'); fire(dst, 'dragenter'); fire(dst, 'dragover'); fire(dst, 'drop'); fire(src, 'dragend');
    return true;
  }, [srcSel, dstSel]);
}
const noHScroll = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

/* ================= desktop ================= */
{
  const { ctx, p } = await open(1440, 900, 'desk');

  // ---- board
  await go(p, 'bookings'); await p.waitForSelector('#board');
  const laneIds = await p.$$eval('#board .lane', ls => ls.map(l => l.id));
  ok(['lane-new', 'lane-confirmed', 'lane-onway', 'lane-cleaning', 'lane-done'].every(x => laneIds.includes(x)) && !laneIds.includes('lane-cancelled'), 'board shows the 5 stages, cancelled hidden: ' + laneIds.join(' '));
  ok(await p.locator('#board .kc').count() > 5, 'board has cards: ' + await p.locator('#board .kc').count());
  ok((await p.getAttribute('[data-r="upcoming"]', 'aria-pressed')) === 'true', 'Upcoming is the default range');
  ok(/MVR/.test(await p.textContent('#lane-confirmed .lane-h .sum')), 'lane header shows the lane total');
  const laneOk = await p.evaluate(() => [...document.querySelectorAll('#board .kc')].every(k => {
    const b = CF.booking(k.dataset.id), l = k.closest('.lane').dataset.lane;
    const want = b.status === 'booked' ? 'new' : b.status;
    return want === l && k.dataset.lane === l;
  }));
  ok(laneOk, 'every card sits in the lane of its status');

  // next step button, then Enter on the focused button
  let id = await p.getAttribute('#lane-new .kc [data-step]', 'data-step');
  if (!id) { // make one
    id = await p.evaluate(async () => { const b = CF.db().bookings.find(x => x.date > CF.today() && x.status === 'confirmed'); await CF.api.updateBooking(b.id, { status: 'booked' }); return b.id; });
    await go(p, 'today'); await go(p, 'bookings');
  }
  await p.click(`#lane-new [data-step="${id}"]`);
  await p.waitForSelector(`#lane-confirmed .kc[data-id="${id}"]`);
  ok(await st(p, id) === 'confirmed', 'Confirm moves ' + id + ' to Confirmed');
  ok((await p.textContent('#toast')).includes(id), 'a toast confirms the change');
  ok(await p.evaluate(i => document.activeElement && document.activeElement.dataset.step === i, id), 'focus follows the card to its next button');
  await p.keyboard.press('Enter'); await p.waitForSelector(`#lane-onway .kc[data-id="${id}"]`);
  ok(await st(p, id) === 'onway', 'Enter on the focused button moves it on again (On the way)');

  // drag between lanes
  const id2 = await p.getAttribute('#lane-confirmed .kc', 'data-id');
  if (eng === 'chromium') await p.dragAndDrop(`#lane-confirmed .kc[data-id="${id2}"] .kc-b`, '#lane-cleaning .lane-b');
  else await dnd(p, `#lane-confirmed .kc[data-id="${id2}"]`, '#lane-cleaning .lane-b');
  await p.waitForTimeout(250);
  ok(await st(p, id2) === 'cleaning', 'drag ' + id2 + ' from Confirmed to Cleaning (' + (eng === 'chromium' ? 'real mouse' : 'DnD events') + ')');
  await dnd(p, `.kc[data-id="${id2}"]`, '#lane-done'); await p.waitForTimeout(250);
  ok(await st(p, id2) === 'done' && await p.locator(`#lane-done .kc[data-id="${id2}"]`).count() === 1, 'drop on Cleaning completed finishes the job');
  ok((await p.$$eval('#board .lane-h .t span', x => x.map(y => y.textContent).join('|'))) === 'New Request|Confirmed and Paid|On the way|Cleaning On-going|Cleaning completed', 'lane names are the client names');
  let cp = await p.evaluate(async () => { const b = CF.db().bookings.find(x => x.status === 'booked' && CF.due(x) > 0); return b.id; });
  await p.click(`[data-step="${cp}"]`); await p.waitForTimeout(250);
  ok(await p.evaluate(i => { const b = CF.booking(i); return b.status === 'confirmed' && CF.due(b) === 0 && b.payments.length === 1; }, cp), 'Confirm and paid records the payment');
  ok(!/to collect|unpaid|mark paid|pay later|owes/i.test(await p.evaluate(() => document.querySelector('#view').innerText)), 'no to-be-paid on the board');
  await p.click(`.kc[data-id="${cp}"] .kc-b`); p.once('dialog', d => d.accept()); await p.click('#undoPay'); await p.waitForTimeout(250); ok(await p.evaluate(i => CF.booking(i).payments.length === 0, cp), 'a payment can be removed'); await p.keyboard.press('Escape');
  await go(p, 'today'); ok(!/to collect|unpaid/i.test(await p.evaluate(() => document.querySelector('#view').innerText)), 'no to-collect on Today'); await go(p, 'customers'); ok(!/owes/i.test(await p.evaluate(() => document.querySelector('#view').innerText)), 'no owes on Customers');
  await go(p, 'crews'); ok(await p.locator('[data-crew]').count() === 1, 'one crew to start'); await p.click('#addCrew'); await p.fill('#cwf [name=name]', 'Night crew'); await p.fill('#cwf [name=members]', 'Ali, Hana'); await p.click('#sv'); await p.waitForTimeout(200); ok(await p.locator('[data-crew]').count() === 2 && (await p.textContent('#view')).includes('Ali, Hana'), 'crew added');
  await p.click('[data-crew="A"]'); await p.fill('#cwf [name=name]', 'Day crew'); await p.uncheck('#cwf [name=active]'); await p.click('#sv'); await p.waitForTimeout(200); await p.click('[data-crew="T2"]'); await p.uncheck('#cwf [name=active]'); await p.click('#sv'); ok(!(await p.isHidden('#cwErr')), 'the last crew cannot be switched off'); await p.keyboard.press('Escape'); await p.click('[data-crew="A"]'); await p.check('#cwf [name=active]'); await p.click('#sv'); await p.waitForTimeout(200);

  // quotes, invoices, expenses, periods
  await go(p, 'expenses'); await p.waitForSelector('#perSeg');
  const t0 = await p.evaluate(() => CF.db().expenses.length);
  await p.click('#addX'); await p.click('#sv'); ok(!(await p.isHidden('#xErr')), 'an expense needs an amount');
  await p.fill('#xf [name=amt]', '1234'); await p.selectOption('#xf [name=category]', 'Equipment'); await p.fill('#xf [name=vendor]', 'Vacuum shop'); await p.click('#sv'); await p.waitForTimeout(250);
  ok(await p.evaluate(n => CF.db().expenses.length === n + 1, t0) && (await p.textContent('#view')).includes('Vacuum shop'), 'expense added and listed');
  const sums = {};
  for (const k of ['day', 'month', 'quarter', 'year']) { await p.click(`[data-per=${k}]`); await p.waitForTimeout(80); sums[k] = +(await p.textContent('#xTotal')).replace(/\D/g, ''); }
  ok(sums.day >= 1234 && sums.day <= sums.month && sums.month <= sums.quarter && sums.quarter <= sums.year, 'daily, monthly, quarterly, annual expenses: ' + JSON.stringify(sums));
  const exp = await p.evaluate(() => { const y = CF.today().slice(0, 4); return CF.db().expenses.filter(x => x.date.slice(0, 4) === y).reduce((t, x) => t + x.amt, 0); });
  ok(sums.year === exp, 'annual total equals the entries');
  await go(p, 'sales'); await p.click('[data-per=month]'); const mIn = await p.textContent('#kIn');
  const calc = await p.evaluate(() => { const m = CF.today().slice(0, 7); let i = 0, o = 0; CF.db().bookings.forEach(b => b.payments.forEach(x => { if (x.date.startsWith(m)) i += x.amt; })); CF.db().expenses.forEach(x => { if (x.date.startsWith(m)) o += x.amt; }); return [CF.money(i), CF.money(i - o)]; });
  ok(mIn === calc[0] && (await p.textContent('#kNet')) === calc[1], 'month sales and profit: ' + calc.join(', '));
  await p.click('#pPrev'); ok((await p.textContent('#perLabel')) !== '' && await p.isEnabled('#pNext'), 'previous month: ' + await p.textContent('#perLabel'));
  await go(p, 'quotes'); await p.click('#newDoc'); await p.click('#sv'); ok(!(await p.isHidden('#dfErr')), 'an empty quote is refused');
  await p.fill('#df [name=name]', 'Aishath Shifa'); ok((await p.inputValue('#df [name=phone]')) === '7771234', 'picking a customer fills the details');
  await p.fill('.dl [data-k=d]', 'Deep cleaning, 2 bedrooms'); ok(+(await p.inputValue('.dl [data-k=p]')) > 0, 'picking a service fills the price');
  await p.fill('.dl [data-k=p]', '1000'); await p.fill('.dl [data-k=q]', '2'); await p.fill('#df [name=discount]', '150'); ok((await p.textContent('#dTot')) === '1,850 MVR', 'quote total 1,850');
  await p.click('#sv'); await p.waitForSelector('.paper'); const qn = await p.textContent('#drTitle'); ok(/^Q-\d+$/.test(qn) && (await p.textContent('.paper')).includes('1,850 MVR'), 'quote ' + qn + ' made');
  await p.evaluate(() => { window.print = () => { window.__pr = document.querySelector('#printArea').textContent; }; }); await p.click('#dPdf'); ok((await p.evaluate(() => window.__pr)).includes(qn), 'quote prints');
  await p.click('[data-dst=accepted]'); await p.waitForTimeout(200); ok((await p.textContent('.dr-h')).includes('Accepted'), 'quote marked accepted');
  await p.click('#dInv'); await p.click('#sv'); await p.waitForSelector('#dPaid'); const inv = await p.textContent('#drTitle'); ok(/^INV-\d+$/.test(inv), 'invoice ' + inv + ' made from the quote');
  await p.click('#dPaid'); await p.waitForTimeout(250); ok((await p.textContent('.dr-h')).includes('Paid'), 'invoice marked paid'); await p.keyboard.press('Escape');
  await go(p, 'sales'); await p.click('#pNext'); await p.click('[data-per=day]'); ok((await p.textContent('#view')).includes(inv), 'a paid invoice counts in sales');
  await go(p, 'bookings'); await p.click('#lane-new .kc .kc-b'); await p.waitForSelector('#bInv'); await p.click('#bInv'); await p.waitForSelector('.paper'); ok(/INV-/.test(await p.textContent('#drTitle')), 'invoice from a booking');
  const bid = await p.evaluate(() => CF.db().docs[CF.db().docs.length - 1].bookingId); await p.click('#dPaid'); await p.waitForTimeout(250); ok(await p.evaluate(i => CF.due(CF.booking(i)) === 0, bid), 'paying the invoice pays the booking');
  await p.keyboard.press('Escape'); await go(p, 'bookings'); await p.waitForSelector('#board');

  // filters
  await p.click('[data-r="today"]'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => [...document.querySelectorAll('#board .kc')].every(k => CF.booking(k.dataset.id).date === CF.today())), 'Today shows only today (' + await p.locator('#board .kc').count() + ' cards)');
  await p.click('[data-r="all"]'); await p.waitForTimeout(100);
  const nm = await p.evaluate(() => { const c = CF.customer(CF.booking(document.querySelector('#lane-done .kc').dataset.id).customerId); return { name: c.name, email: c.email }; });
  await p.fill('#fQ', nm.name); await p.waitForTimeout(450);
  const qOk = await p.evaluate(n => { const ks = [...document.querySelectorAll('#board .kc')]; return ks.length > 0 && ks.every(k => CF.customer(CF.booking(k.dataset.id).customerId).name.toLowerCase().includes(n.toLowerCase())); }, nm.name);
  ok(qOk, 'search by name filters the board: ' + nm.name);
  ok(await p.evaluate(() => document.activeElement.id === 'fQ'), 'search box keeps focus while typing');
  await p.fill('#fQ', nm.email); await p.waitForTimeout(450);
  ok(await p.locator('#board .kc').count() > 0, 'search by email finds bookings: ' + nm.email);
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForSelector('#board');
  ok((await p.getAttribute('[data-r="all"]', 'aria-pressed')) === 'true' && (await p.inputValue('#fQ')) === nm.email, 'filters are remembered after a reload');
  await p.fill('#fQ', ''); await p.waitForTimeout(400);
  ok(await p.locator('[data-more="done"]').count() === 1, 'long lane shows Show more');
  const before = await p.locator('#lane-done .kc').count();
  await p.click('[data-more="done"]'); ok(await p.locator('#lane-done .kc').count() > before, 'Show more adds cards (' + before + ' to ' + await p.locator('#lane-done .kc').count() + ')');
  await p.check('#fCx'); ok(await p.locator('#lane-cancelled').count() === 1, 'Show cancelled adds the Cancelled lane');
  await p.uncheck('#fCx'); ok(await p.locator('#lane-cancelled').count() === 0, 'and hides it again');
  await p.selectOption('#fTeam', 'A'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => [...document.querySelectorAll('#board .kc')].every(k => CF.booking(k.dataset.id).team === 'A')), 'crew filter');
  await p.selectOption('#fTeam', '');
  await p.click('[data-r="upcoming"]');

  // team select on a card
  const tid = await p.getAttribute('#lane-confirmed .kc', 'data-id');
  await p.selectOption(`#lane-confirmed .kc[data-id="${tid}"] select[data-set=team]`, ''); await p.waitForTimeout(150);
  ok(await p.evaluate(i => CF.booking(i).team, tid) === '', 'team select on a card saves');

  // card opens the drawer
  await p.click(`.kc[data-id="${tid}"] .kc-b`); await p.waitForSelector('#drawer:not([hidden])');
  ok((await p.textContent('#drTitle')).includes(tid), 'clicking a card opens the booking');
  await p.keyboard.press('Escape');

  // list toggle
  await p.click('#bkList'); await p.waitForSelector('table.rt-bk');
  ok(await p.locator('table.rt-bk tbody tr.click').count() > 0, 'List shows the table');
  await p.click('#bkBoard'); await p.waitForSelector('#board'); ok(true, 'Board comes back');

  // slip in the booking drawer
  const sid = await p.evaluate(() => { const k = 'cleanforce.demo.v8', d = JSON.parse(localStorage.getItem(k)); const x = d.bookings.find(y => y.date > CF.today() && y.status === 'confirmed'); x.slip = true; localStorage.setItem(k, JSON.stringify(d)); return x.id; });
  await go(p, 'today'); await go(p, 'bookings');
  ok(await p.locator(`.kc[data-id="${sid}"] .slip`).count() === 1, 'card shows the slip icon');
  await p.click(`.kc[data-id="${sid}"] .kc-b`); await p.waitForTimeout(200);
  ok((await p.textContent('#drawer')).includes('Transfer slip uploaded') && await p.locator('#slipLink').isHidden(), 'drawer says the slip is uploaded (no link in the demo)');
  await p.keyboard.press('Escape');

  // ---- schedule
  await go(p, 'teams'); await p.waitForSelector('.sched');
  ok(await p.locator('.sched .scell[data-date][data-slot]').count() === 35, 'schedule is 5 time windows x 7 days');
  ok(await p.locator('.sched .jb').count() > 3, 'schedule shows jobs: ' + await p.locator('.sched .jb').count());
  ok(/Free|Booked/.test(await p.textContent('.sched')), 'cells show crew capacity');
  const seedNote = await p.evaluate(() => { const x = (CF.db().blocks || []).find(k => k.slot && k.note && k.date >= CF.today() && k.date <= CF.addDays(CF.today(), 6)); return x ? x.note : ''; });
  ok(!seedNote || (await p.textContent('#view')).includes('Closed: ' + seedNote), 'closed slot this week shows its note: ' + (seedNote || '(none seeded)'));
  const mv = await p.evaluate(() => {
    const t = CF.today(), cells = [...document.querySelectorAll('.scell')];
    const chip = [...document.querySelectorAll('.jb[draggable=true]')].find(c => c.closest('.scell').dataset.date > t);
    const dst = cells.find(c => c.dataset.date > t && !c.classList.contains('closed') && !c.classList.contains('fri') && !c.querySelector('.jb') && c !== chip.closest('.scell'));
    return { id: chip.dataset.id, d: dst.dataset.date, s: dst.dataset.slot };
  });
  await dnd(p, `.jb[data-id="${mv.id}"]`, `.scell[data-date="${mv.d}"][data-slot="${mv.s}"]`); await p.waitForTimeout(250);
  ok(await p.evaluate(m => { const b = CF.booking(m.id); return b.date === m.d && b.slot === m.s; }, mv), 'drag a job to another cell moves it: ' + mv.id + ' to ' + mv.d + ' ' + mv.s);
  ok(await p.locator(`.scell[data-date="${mv.d}"][data-slot="${mv.s}"] .jb[data-id="${mv.id}"]`).count() === 1, 'the chip shows in its new cell');
  ok(await p.evaluate(i => document.activeElement && document.activeElement.dataset.open === i, mv.id), 'focus stays on the moved job');

  const cs = await p.evaluate(() => { const t = CF.today(); const c = [...document.querySelectorAll('.scell')].find(x => x.dataset.date > t && !x.classList.contains('closed') && !x.classList.contains('fri')); return { d: c.dataset.date, s: c.dataset.slot }; });
  const cellSel = `.scell[data-date="${cs.d}"][data-slot="${cs.s}"]`;
  await p.click(cellSel + ' [data-cellmenu]'); await p.waitForSelector('#blkForm');
  await p.fill('#blkForm [name=note]', 'Window test'); await p.click('#blkForm button[type=submit]'); await p.waitForTimeout(200);
  ok(await p.evaluate(c => (CF.blocked(c.d, c.s) || {}).note === 'Window test', cs), 'close a slot with a note');
  ok((await p.textContent(cellSel)).includes('Closed: Window test'), 'closed cell shows Closed and the note');
  ok(await p.evaluate(() => document.activeElement && document.activeElement.hasAttribute('data-cellmenu')), 'focus returns to the cell menu');
  await p.click(cellSel + ' [data-cellmenu]'); await p.click('#popOpen'); await p.waitForTimeout(200);
  ok(await p.evaluate(c => !CF.blocked(c.d, c.s), cs), 'reopen the slot');

  await p.click(`[data-dayclose="${cs.d}"]`); await p.fill('#blkForm [name=note]', 'Holiday'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
  ok(await p.evaluate(c => CF.dayClosed(c.d), cs) && (await p.textContent(cellSel)).includes('Holiday'), 'close a whole day with a note');
  await p.click(`[data-dayopen="${cs.d}"]`); await p.waitForTimeout(200);
  ok(await p.evaluate(c => !CF.dayClosed(c.d), cs), 'reopen the day');
  await p.click(`[data-dayclose="${cs.d}"]`); await p.keyboard.press('Escape');
  ok(await p.locator('#pop').isHidden() && await p.evaluate(c => !CF.dayClosed(c.d), cs), 'Escape cancels the close form');

  // book from a cell
  await p.click(cellSel + ' [data-add]'); await p.waitForSelector('#nf');
  ok((await p.inputValue('#nf [name=date]')) === cs.d && (await p.inputValue('#nf [name=slot]')) === cs.s, '+ opens a new booking with the date and time set');
  await p.fill('#nf [name=phone]', '7612345'); await p.fill('#nf [name=email]', 'schedule.person@example.com');
  await p.fill('#nf [name=name]', 'Schedule Person'); await p.fill('#nf [name=address]', 'Lot 10101, Nirolhu Magu'); await p.selectOption('#nf [name=team]', 'A');
  await p.click('#sv'); await p.waitForTimeout(300);
  const nb = await p.evaluate(c => { const cu = CF.customerByEmail('schedule.person@example.com'); const bk = cu && CF.bookingsOf(cu.id)[0]; return bk ? { id: bk.id, ok: bk.date === c.d && bk.slot === c.s && bk.team === 'A' && bk.status === 'booked' } : null; }, cs);
  ok(nb && nb.ok, 'booking created from the schedule ' + (nb ? nb.id : ''));
  ok(nb && await p.locator(`${cellSel} .jb[data-id="${nb.id}"]`).count() === 1, 'new job shows in that cell');
  const blkCell = await p.evaluate(() => { const x = CF.db().blocks.find(k => k.slot && k.date > CF.today() && k.date <= CF.addDays(CF.today(), 6)); return x ? { d: x.date, s: x.slot } : null; });
  if (blkCell) {
    await p.click(`.scell[data-date="${blkCell.d}"][data-slot="${blkCell.s}"] [data-add]`); await p.waitForSelector('#nf');
    ok(!(await p.locator('#slotWarn').isHidden()) && (await p.textContent('#slotWarn')).includes('Closed'), 'booking a closed time shows a warning: ' + await p.textContent('#slotWarn'));
    await p.keyboard.press('Escape');
  } else ok(true, 'no closed slot this week (skipped)');
  ok(await noHScroll(p), 'desktop schedule has no page side scroll');

  // ---- customers
  await go(p, 'customers'); ok((await p.textContent('table.rt-cu')).includes('@example.com'), 'customer list shows emails');
  await go(p, 'customer/C101'); await p.click('#editC'); await p.waitForSelector('#ef');
  ok((await p.textContent('#eNameL')) === 'Name' && await p.locator('#eContact').isHidden(), 'home customer: Name, no contact');
  await p.click('#ef .seg-r label:has(input[value=business])');
  ok((await p.textContent('#eNameL')) === 'Business name' && await p.locator('#eContact').isVisible(), 'Business: label reads Business name and contact shows');
  await p.fill('#ef [name=contact]', 'Mariyam'); await p.fill('#ef [name=email]', 'c101.office@example.com'); await p.click('#sv'); await p.waitForTimeout(250);
  ok(await p.evaluate(() => { const c = CF.customer('C101'); return c.business === true && c.contact === 'Mariyam' && c.email === 'c101.office@example.com'; }), 'customer saved with email, business and contact');
  const prof = await p.textContent('#view');
  ok(prof.includes('c101.office@example.com') && prof.includes('Mariyam') && prof.includes('Business customer'), 'profile shows email and contact');
  await go(p, 'customer/C102'); await p.click('#editC'); await p.fill('#ef [name=email]', 'aishath@example.com'); await p.click('#sv'); await p.waitForTimeout(250);
  ok((await p.textContent('#eErr')) === 'That email belongs to Aishath Shifa.', 'email_taken: ' + await p.textContent('#eErr'));
  await p.keyboard.press('Escape');

  // search + new booking lookup by email
  await p.fill('#q', 'c101.office'); await p.waitForTimeout(150);
  ok((await p.textContent('#sres')).includes('c101.office@example.com'), 'global search matches email');
  await p.keyboard.press('Escape'); await p.fill('#q', '');
  await p.click('#newBtn'); await p.fill('#nf [name=email]', 'aishath@example.com'); await p.waitForTimeout(100);
  ok((await p.textContent('#hit')).includes('Aishath') && (await p.inputValue('#nf [name=phone]')) === '7771234', 'new booking recognises a customer by email and fills the phone');
  await p.keyboard.press('Escape');

  // ---- theme
  ok(await p.evaluate(() => !document.documentElement.dataset.theme) && (await p.textContent('#themeBtn')).includes('Auto'), 'theme starts on Auto');
  await p.click('#themeBtn'); await p.click('#themeBtn');
  ok(await p.evaluate(() => document.documentElement.dataset.theme === 'dark' && localStorage.getItem('cf.theme') === 'dark'), 'toggle sets dark and stores cf.theme');
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForSelector('#app:not([hidden])');
  ok(await p.evaluate(() => document.documentElement.dataset.theme === 'dark' && getComputedStyle(document.body).backgroundColor === 'rgb(10, 14, 35)'), 'dark mode persists after a reload');
  ok((await p.textContent('#themeBtn')).includes('Dark'), 'button says Dark');
  await p.click('#themeBtn');
  ok(await p.evaluate(() => !document.documentElement.dataset.theme && localStorage.getItem('cf.theme') === null), 'back to Auto clears the choice');
  await p.emulateMedia({ colorScheme: 'dark' });
  ok(await p.evaluate(() => getComputedStyle(document.body).backgroundColor === 'rgb(10, 14, 35)'), 'Auto follows a dark device');
  await p.evaluate(() => { localStorage.setItem('cf.theme', 'light'); });
  await p.reload({ waitUntil: 'networkidle' });
  ok(await p.evaluate(() => document.documentElement.dataset.theme === 'light' && getComputedStyle(document.body).backgroundColor === 'rgb(242, 247, 252)'), 'Light choice wins over a dark device');
  await p.evaluate(() => localStorage.removeItem('cf.theme'));
  await ctx.close();
}

/* ================= phone 390 ================= */
{
  const { ctx, p } = await open(390, 844, 'phone');
  for (const h of ['today', 'bookings', 'teams', 'customers', 'customer/C100', 'sales', 'prices']) {
    await go(p, h); await p.waitForTimeout(150);
    ok(await noHScroll(p), '390px ' + h + ': no sideways page scroll');
  }
  await go(p, 'bookings'); await p.waitForSelector('#board');
  ok(await p.locator('.ltabs').isVisible(), 'phone shows the lane switcher');
  ok(await p.evaluate(() => [...document.querySelectorAll('#board .lane')].filter(l => l.offsetParent !== null).length) === 1, 'one lane at a time');
  await p.click('[data-ltab="confirmed"]');
  ok(await p.locator('#lane-confirmed').isVisible() && await p.locator('#lane-new').isHidden(), 'switcher picks the Confirmed lane');
  const pid = await p.getAttribute('#lane-confirmed .kc [data-step]', 'data-step');
  const nextId = await p.evaluate(i => { const k = document.querySelector(`.kc[data-id="${i}"]`); const n = k.nextElementSibling || k.previousElementSibling; return n && n.dataset ? n.dataset.id : null; }, pid);
  await p.click(`[data-step="${pid}"]`); await p.waitForTimeout(250);
  ok(await st(p, pid) === 'onway', 'phone: step button moves the job on');
  ok(await p.evaluate(n => { const a = document.activeElement; return !!a && a !== document.body && (!n || (a.closest('.kc') && a.closest('.kc').dataset.id === n) || a.closest('.ltabs')); }, nextId), 'phone: focus moves to the next card in the lane');
  ok(await noHScroll(p), '390px board after an action: no sideways scroll');
  await p.click('#lane-confirmed .kc .kc-b'); await p.waitForTimeout(250);
  ok(await noHScroll(p), '390px drawer: no sideways scroll');
  await p.keyboard.press('Escape');
  await go(p, 'customer/C100'); await p.click('#editC'); await p.waitForTimeout(200);
  ok(await noHScroll(p), '390px customer edit: no sideways scroll');
  await p.keyboard.press('Escape');
  await ctx.close();
}

/* ================= screenshots ================= */
if (process.env.SHOTS) {
  for (const [w, h, tag] of [[1440, 900, 'desk'], [390, 844, 'phone']]) {
    for (const scheme of ['light', 'dark']) {
      const { ctx, p } = await open(w, h, 'shot-' + tag + '-' + scheme, scheme);
      await go(p, 'bookings'); await p.waitForSelector('#board'); await p.waitForTimeout(300);
      await p.screenshot({ path: `${QA}/admin-board-${tag}-${scheme}.png`, fullPage: tag === 'phone' });
      await go(p, 'teams'); await p.waitForTimeout(300);
      await p.screenshot({ path: `${QA}/admin-schedule-${tag}-${scheme}.png`, fullPage: true });
      if (tag === 'desk') {
        await p.click('.scell:not(.past) [data-cellmenu]'); await p.waitForTimeout(150);
        await p.screenshot({ path: `${QA}/admin-schedule-pop-${scheme}.png` });
        await p.keyboard.press('Escape');
        await go(p, 'bookings'); await p.click('#lane-confirmed .kc .kc-b'); await p.waitForTimeout(400);
        await p.screenshot({ path: `${QA}/admin-drawer-${scheme}.png` });
        await p.keyboard.press('Escape');
        await go(p, 'customer/C107'); await p.click('#editC'); await p.waitForTimeout(400);
        await p.screenshot({ path: `${QA}/admin-custedit-${scheme}.png` });
        await p.keyboard.press('Escape');
        await go(p, 'today'); await p.waitForTimeout(400);
        await p.screenshot({ path: `${QA}/admin-today-${scheme}.png`, fullPage: true });
        await go(p, 'customers'); await p.waitForTimeout(200);
        await p.screenshot({ path: `${QA}/admin-customers-${scheme}.png` });
        await p.click('#logout'); await p.waitForTimeout(200);
        await p.screenshot({ path: `${QA}/admin-login-${scheme}.png` });
      }
      await ctx.close();
    }
  }
  console.log('screenshots in ' + QA);
}

console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no page errors');
if (errs.length) process.exitCode = 1;
console.log(`${eng}: ${pass} passed, ${fail} failed`);
await b.close();
