// node tools/qa-v3.mjs [pages...]  screenshots light + dark, desktop + phone, into ref/qa3/
import { chromium } from 'playwright-core';
import fs from 'fs';
const B = process.env.BASE || 'http://localhost:8093/';
const out = new URL('../ref/qa3/', import.meta.url).pathname; fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' });
const pages = process.argv.slice(2).length ? process.argv.slice(2) : ['index.html', 'schedule.html', 'book.html', 'track.html', 'account.html'];
const errs = [];
for (const theme of ['light', 'dark']) for (const [vw, vh, tag] of [[1280, 900, 'd'], [390, 844, 'm']]) {
  const ctx = await b.newContext({ viewport: { width: vw, height: vh }, colorScheme: theme, deviceScaleFactor: tag === 'm' ? 2 : 1 });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(theme + ' ' + tag + ' ' + p.url() + ': ' + e.message));
  for (const pg of pages) {
    await p.goto(B + pg, { waitUntil: 'networkidle' }); await p.waitForTimeout(900);
    const sw = await p.evaluate(() => document.documentElement.scrollWidth);
    if (sw > vw) errs.push(`${theme} ${tag} ${pg}: scrollWidth ${sw}`);
    await p.screenshot({ path: `${out}${pg.replace(/[^a-z]/g, '')}-${theme}-${tag}.png`, fullPage: tag === 'd' && pg !== 'index.html' });
  }
  await ctx.close();
}
console.log(errs.length ? errs.join('\n') : 'no errors'); await b.close();
