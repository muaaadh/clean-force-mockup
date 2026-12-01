import { chromium } from 'playwright-core';
const H = process.env.HOME + '/Library/Caches/ms-playwright/', out = new URL('../ref/qa3/', import.meta.url).pathname, B = 'http://localhost:8093/';
const b = await chromium.launch({ executablePath: H + 'chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' });
for (const [w, h, t] of [[1440, 900, 'd'], [390, 844, 'm']]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce' })).newPage();
  await p.goto(B + 'services.html', { waitUntil: 'load' }); await p.waitForTimeout(900); await p.screenshot({ path: out + `v8-sv-${t}.png`, clip: { x: 0, y: 0, width: w, height: t === 'd' ? 1900 : 1700 }, fullPage: true }); console.log(t, await p.evaluate(() => document.documentElement.scrollWidth));
  await p.goto(B, { waitUntil: 'load' }); await p.waitForTimeout(900); await p.evaluate(() => document.querySelector('#price').scrollIntoView()); await p.click('#cSvc [data-s=sofa]'); await p.waitForTimeout(900); await p.screenshot({ path: out + `v8-pick-${t}.png` });
  await p.evaluate(() => document.querySelector('#prices').scrollIntoView()); await p.waitForTimeout(400); await p.screenshot({ path: out + `v8-grid-${t}.png` });
}
await b.close();
