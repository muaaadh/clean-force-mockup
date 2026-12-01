// screenshots of signed-in portal and booking steps 2-3, light + dark, desktop + phone -> ref/qa3/
import { chromium } from 'playwright-core';
const B = process.env.BASE || 'http://localhost:8093/', out = new URL('../ref/qa3/', import.meta.url).pathname;
const b = await chromium.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' });
const errs = [];
for (const theme of ['light', 'dark']) for (const [vw, vh, tag] of [[1280, 900, 'd'], [390, 844, 'm']]) {
  const ctx = await b.newContext({ viewport: { width: vw, height: vh }, colorScheme: theme, reducedMotion: 'reduce', deviceScaleFactor: tag === 'm' ? 2 : 1 });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(B + 'account.html', { waitUntil: 'networkidle' });
  await p.screenshot({ path: `${out}portal-signin-${theme}-${tag}.png` });
  await p.click('[data-tab=up]'); await p.screenshot({ path: `${out}portal-signup-${theme}-${tag}.png`, fullPage: true });
  await p.click('[data-tab=in]');
  await p.fill('#f1 [name=email]', 'aishath@example.com'); await p.click('#f1 button[type=submit]'); await p.fill('[name=code]', '1234'); await p.click('#f2 button[type=submit]'); await p.waitForSelector('.hrow');
  await p.waitForTimeout(400);
  const sw = await p.evaluate(() => document.documentElement.scrollWidth); if (sw > vw) errs.push(`portal ${theme} ${tag} scrollWidth ${sw}`);
  await p.screenshot({ path: `${out}portal-in-${theme}-${tag}.png`, fullPage: true });
  await p.click('[data-act=move]'); await p.waitForTimeout(300); await p.screenshot({ path: `${out}portal-move-${theme}-${tag}.png` }); await p.keyboard.press('Escape');
  await p.goto(B + 'book.html', { waitUntil: 'networkidle' }); await p.click(tag === 'm' ? '#mNext' : '#next'); await p.waitForTimeout(300);
  await p.locator('#calPick .day:is(.d-open,.d-some)').nth(1).click(); await p.locator('#calPick .tm:is(.t-open,.t-few)').first().click();
  await p.screenshot({ path: `${out}book2-${theme}-${tag}.png`, fullPage: tag === 'd' });
  await p.click(tag === 'm' ? '#mNext' : '#next'); await p.waitForTimeout(200); await p.screenshot({ path: `${out}book3-${theme}-${tag}.png`, fullPage: tag === 'd' });
  const sw2 = await p.evaluate(() => document.documentElement.scrollWidth); if (sw2 > vw) errs.push(`book ${theme} ${tag} scrollWidth ${sw2}`);
  await ctx.close();
}
console.log(errs.length ? errs.join('\n') : 'no errors'); await b.close();
