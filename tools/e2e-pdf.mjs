// node tools/e2e-pdf.mjs [webkit]   downloads every kind of PDF in the demo, reads them back with pdftotext
import { chromium, webkit } from 'playwright-core';
import { execFileSync } from 'child_process';
import fs from 'fs';
const eng = process.argv[2] || 'chromium', H = process.env.HOME + '/Library/Caches/ms-playwright/';
const b = eng === 'webkit' ? await webkit.launch({ executablePath: H + 'webkit-2370/pw_run.sh' }) : await chromium.launch({ executablePath: H + 'chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' });
const B = process.env.BASE || 'http://localhost:8093/', out = new URL('../ref/qa3/', import.meta.url).pathname; fs.mkdirSync(out, { recursive: true });
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true })).newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
async function pdf(sel) { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.click(sel)]); const f = out + eng + '-' + d.suggestedFilename(); await d.saveAs(f); return { name: d.suggestedFilename(), text: execFileSync('pdftotext', ['-layout', f, '-']).toString(), pages: +/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [f]).toString())[1] }; }
const go = async v => { await p.evaluate(x => location.hash = x, v); await p.waitForTimeout(250); };
await p.goto(B + 'admin/', { waitUntil: 'load' }); await p.click('#loginForm button'); await p.waitForSelector('#app:not([hidden])');
await go('quotes'); await p.click('#newDoc'); await p.fill('#df [name=name]', 'Aishath Shifa');
await p.fill('.dl [data-k=d]', 'Sofa cleaning, 5 seats'); await p.fill('.dl [data-k=p]', '700'); await p.click('#dAdd'); await p.locator('.dl [data-k=d]').nth(1).fill('Café chairs in Malé'); await p.locator('.dl [data-k=q]').nth(1).fill('12'); await p.locator('.dl [data-k=p]').nth(1).fill('50'); await p.fill('#df [name=discount]', '100'); await p.fill('#df [name=notes]', 'Includes stain treatment.'); await p.click('#sv'); await p.waitForSelector('#dDl');
let r = await pdf('#dDl'); ok(/^Clean-Force-Q-\d+\.pdf$/.test(r.name) && /Quotation/.test(r.text) && /1,200 MVR/.test(r.text) && /Malé/.test(r.text) && /Includes stain/.test(r.text) && /Aishath Shifa/.test(r.text), 'quote PDF: ' + r.name);
await p.click('[data-dst=sent]'); await p.waitForTimeout(200); await p.click('#dInv'); await p.click('#sv'); await p.waitForSelector('#dPaid');
r = await pdf('#dDl'); ok(/Invoice/.test(r.text) && /Bank transfer/.test(r.text) && /7730000123456/.test(r.text) && !/PAID/.test(r.text), 'unpaid invoice PDF: ' + r.name);
await p.selectOption('#dM', 'transfer'); await p.click('#dPaid'); await p.waitForTimeout(300); r = await pdf('#dDl'); ok(/PAID/.test(r.text) && /Balance\s+0 MVR/.test(r.text), 'paid invoice PDF says PAID, balance 0');
await p.keyboard.press('Escape'); await go('bookings'); await p.click('#lane-new .kc .kc-b'); await p.waitForSelector('#bInv'); await p.click('#bInv'); await p.waitForSelector('#dDl'); r = await pdf('#dDl'); ok(/CF-\d+/.test(r.text) && /Invoice/.test(r.text), 'booking invoice PDF: ' + r.name);
await p.keyboard.press('Escape'); await go('quotes'); await p.click('#newDoc'); await p.fill('#df [name=name]', 'Long Lodge'); for (let i = 0; i < 44; i++) { if (i) await p.click('#dAdd'); await p.locator('.dl [data-k=d]').nth(i).fill('Line ' + (i + 1)); await p.locator('.dl [data-k=p]').nth(i).fill('10'); } await p.click('#sv'); await p.waitForSelector('#dDl'); r = await pdf('#dDl'); ok(r.pages >= 2 && /Line 44/.test(r.text) && /440 MVR/.test(r.text), 'a long quote runs to ' + r.pages + ' pages');
await p.keyboard.press('Escape'); for (const k of ['day', 'month', 'quarter', 'year']) { await go('sales'); await p.click('[data-per=' + k + ']'); const net = await p.textContent('#kNet'); r = await pdf('#pdfR'); ok(/Sales report/.test(r.text) && r.text.includes(net), k + ' sales report PDF, ' + r.pages + ' pages, profit ' + net); }
await go('expenses'); r = await pdf('#pdfR'); ok(/Expenses/.test(r.text) && /Salaries/.test(r.text), 'expenses report PDF');
await p.goto(B + 'account.html', { waitUntil: 'load' }); await p.fill('#f1 [name=email]', 'aishath@example.com'); await p.fill('#f1 [name=pass]', 'demo1234'); await p.click('#f1 button[type=submit]'); await p.waitForSelector('.hrow');
ok(await p.locator('#myDocs li').count() >= 2, 'customer sees their quote and invoice'); r = await pdf('#myDocs [data-act=pdf]'); ok(/Aishath Shifa/.test(r.text), 'customer downloads ' + r.name);
await p.locator('.hrow:has(.badge.paid) > button').first().click(); await p.click('.hrow .exp [data-act=receipt]'); r = await pdf('#dPdf'); ok(/Receipt/.test(r.text) && /PAID/.test(r.text), 'customer downloads a receipt: ' + r.name);
console.log(errs.length ? 'ERRORS ' + errs.join('\n') : 'no page errors'); await b.close();
