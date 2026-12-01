import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' });
const out = new URL('../ref/qa3/', import.meta.url).pathname;
for (const [w, h, scheme, tag] of [[1440, 900, 'light', 'd'], [390, 844, 'dark', 'm']]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h }, colorScheme: scheme })).newPage();
  await p.goto('http://localhost:8093/admin/'); await p.click('#loginForm button'); await p.waitForSelector('#app:not([hidden])');
  for (const v of ['bookings', 'sales', 'expenses', 'invoices']) { await p.evaluate(x => location.hash = x, v); await p.waitForTimeout(500); const sw = await p.evaluate(() => document.documentElement.scrollWidth); if (sw > w) console.log('WIDE', v, tag, sw); await p.screenshot({ path: `${out}bk-${v}-${tag}.png` }); }
  await p.click('[data-doc]'); await p.waitForTimeout(400); await p.screenshot({ path: `${out}bk-doc-${tag}.png` });
}
await b.close();
