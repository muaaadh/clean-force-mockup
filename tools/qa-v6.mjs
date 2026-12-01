import { chromium } from 'playwright-core';
const H = process.env.HOME + '/Library/Caches/ms-playwright/', out = new URL('../ref/qa3/', import.meta.url).pathname, B = 'http://localhost:8093/';
const b = await chromium.launch({ executablePath: H + 'chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' });
for (const [w, h, s, t] of [[1440, 900, 'light', 'd'], [390, 844, 'dark', 'm']]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h }, colorScheme: s, reducedMotion: 'reduce' })).newPage(); await p.goto(B, { waitUntil: 'load' }); await p.waitForTimeout(800);
  for (const id of ['prices', 'why-us', 'how']) { await p.evaluate(i => document.querySelector('#' + i).scrollIntoView(), id); await p.waitForTimeout(500); await p.screenshot({ path: out + `v6-${id}-${t}.png` }); }
  await p.goto(B + 'account.html?next=book.html'); await p.fill('#f1 [name=email]', 'aishath@example.com'); await p.fill('#f1 [name=pass]', 'demo1234'); await p.click('#f1 button[type=submit]'); await p.waitForSelector('#svcPick .box'); await p.waitForTimeout(500); await p.screenshot({ path: out + `v6-book-${t}.png` });
  await p.goto(B + 'account.html'); await p.waitForSelector('.visit'); await p.screenshot({ path: out + `v6-acct-${t}.png` });
  console.log(t, await p.evaluate(() => document.documentElement.scrollWidth));
  await p.goto(B + 'admin/'); await p.click('#loginForm button'); await p.waitForSelector('#app:not([hidden])'); for (const v of ['bookings', 'teams', 'crews']) { await p.evaluate(x => location.hash = x, v); await p.waitForTimeout(400); await p.screenshot({ path: out + `v6-${v}-${t}.png` }); }
}
await b.close();
