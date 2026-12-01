// node tools/qa-shots.mjs  -> ref/qa/*.png (desktop + phone) of every page and portal state
import { chromium } from 'playwright-core';
const B = process.env.BASE || 'http://localhost:8091/', O = new URL('../ref/qa/', import.meta.url).pathname;
const br = await chromium.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' });
const errs = [];
async function run(name, w, h, fn) {
  const ctx = await br.newContext({ viewport: { width: w, height: h } }); const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(name + ': ' + e.message));
  const shot = async (n, full) => { await p.waitForTimeout(900); await p.evaluate(() => document.querySelectorAll('[data-reveal],[data-mask],[data-split],[data-pimg]').forEach(e => e.classList.add('in'))); await p.waitForTimeout(400); await p.screenshot({ path: O + name + '-' + n + '.png', fullPage: !!full }); };
  await fn(p, shot); await ctx.close();
}
for (const [tag, w, h] of [['d', 1440, 900], ['m', 390, 844]]) {
  await run(tag, w, h, async (p, shot) => {
    await p.goto(B + 'book.html?service=deep', { waitUntil: 'networkidle' }); await shot('book1', true);
    await p.click(tag === 'm' ? '#mNext' : '#next'); await p.click('#dayPick label.chip-o >> nth=0'); await shot('book2', true);
    await p.locator('#slotPick label.chip-o:has(input:not([disabled]))').first().click(); await p.click(tag === 'm' ? '#mNext' : '#next');
    await p.fill('[name=name]', 'Mariyam Test'); await p.fill('[name=phone]', '7600001'); await p.fill('[name=address]', 'Hiya Tower 9, Flat 10-01'); await p.click('label.pick:has(input[value=transfer])'); await shot('book3', true);
    await p.click(tag === 'm' ? '#mNext' : '#next'); await p.waitForSelector('.done-box'); await shot('book4', true);
    await p.click('text=Track it'); await p.waitForLoadState('networkidle'); await shot('track', true);
    await p.goto(B + 'account.html', { waitUntil: 'networkidle' }); await shot('acct0');
    await p.fill('[name=phone]', '7771234'); await p.click('#f1 button[type=submit]'); await p.fill('[name=code]', '1234'); await p.click('#f2 button[type=submit]'); await p.waitForSelector('.hrow');
    await p.locator('.hrow:has(.badge.paid) > button').first().click(); await shot('acct1', true);
    await p.goto(B + 'admin/', { waitUntil: 'networkidle' }); await shot('admin0');
    await p.click('#loginForm button'); await p.waitForSelector('#app:not([hidden])'); await shot('admin-today', true);
    for (const v of ['bookings', 'teams', 'sales', 'prices']) { await p.evaluate(x => location.hash = x, v); await shot('admin-' + v); }
    await p.evaluate(() => location.hash = 'customer/C100'); await shot('admin-cust', true);
    await p.evaluate(() => location.hash = 'today'); await p.waitForTimeout(300); await p.locator('[data-open]').first().click(); await shot('admin-drawer');
  });
}
await run('m', 390, 844, async (p, shot) => { await p.goto(B, { waitUntil: 'networkidle' }); await shot('home', true); });
console.log(errs.length ? errs.join('\n') : 'no page errors'); await br.close();
