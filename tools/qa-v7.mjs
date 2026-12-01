import { chromium, webkit } from 'playwright-core';
const H = process.env.HOME + '/Library/Caches/ms-playwright/', out = new URL('../ref/qa3/', import.meta.url).pathname, B = process.env.BASE || 'http://localhost:8093/';
for (const eng of process.env.ENG ? [process.env.ENG] : ['chromium']) {
const b = eng === 'webkit' ? await webkit.launch({ executablePath: H + 'webkit-2370/pw_run.sh' }) : await chromium.launch({ executablePath: H + 'chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' });
for (const [w, h, s, t] of [[1440, 900, 'light', 'd'], [1920, 1080, 'light', 'w'], [390, 844, 'dark', 'm']]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h }, colorScheme: s })).newPage(); await p.goto(B, { waitUntil: 'load' }); await p.waitForTimeout(2500); await p.screenshot({ path: out + `v7-hero-${t}.png` });
  await p.evaluate(() => document.querySelector('#film').scrollIntoView({ behavior: 'instant' })); await p.waitForTimeout(1500); await p.screenshot({ path: out + `v7-film-${t}.png` });
  await p.click('#filmPlay'); await p.waitForTimeout(2500); console.log(eng, t, await p.evaluate(() => { const v = document.querySelector('#filmV'); return JSON.stringify({ t: v.currentTime, paused: v.paused, muted: v.muted, dur: v.duration, sw: document.documentElement.scrollWidth }); }));
}
await b.close(); }
