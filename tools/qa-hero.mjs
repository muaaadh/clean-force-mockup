import { chromium, webkit } from 'playwright-core';
const H = process.env.HOME + '/Library/Caches/ms-playwright/', out = new URL('../ref/qa3/', import.meta.url).pathname, B = process.env.BASE || 'http://localhost:8093/';
for (const eng of ['chromium', 'webkit']) {
  const b = eng === 'webkit' ? await webkit.launch({ executablePath: H + 'webkit-2370/pw_run.sh' }) : await chromium.launch({ executablePath: H + 'chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' });
  for (const [w, h, s, t] of [[1440, 900, 'light', 'd'], [390, 844, 'dark', 'm']]) {
    const p = await (await b.newContext({ viewport: { width: w, height: h }, colorScheme: s })).newPage(); await p.goto(B, { waitUntil: 'load' }); await p.waitForTimeout(2600); await p.screenshot({ path: out + `hero-${eng}-${t}.png` });
    await p.evaluate(() => document.querySelector('#work').scrollIntoView({ behavior: 'instant' })); await p.waitForTimeout(2500); await p.screenshot({ path: out + `work-${eng}-${t}.png` });
    console.log(eng, t, await p.evaluate(() => [...document.querySelectorAll('.vid video')].map(v => (v.paused ? 'paused' : 'playing') + ':' + v.readyState + ':' + v.videoWidth).join(' ') + ' sw ' + document.documentElement.scrollWidth));
  }
  await b.close();
}
