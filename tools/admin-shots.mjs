import { chromium } from 'playwright-core';
const out=process.argv[2]; const w=+(process.argv[3]||1440);
const b=await chromium.launch({executablePath:process.env.HOME+'/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'});
const p=await b.newPage({viewport:{width:w,height:900}});
const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/404/.test(m.text()))errs.push(m.text())});
await p.goto('http://localhost:8091/admin/',{waitUntil:'networkidle'});
await p.click('#loginForm button');
for (const h of ['today','bookings','customers','customer/C100','sales','teams','prices']) {
  await p.evaluate(x=>location.hash=x,h); await p.waitForTimeout(500);
  await p.screenshot({path:`${out}/adm-${h.replace('/','-')}.png`,fullPage:true});
}
await p.evaluate(()=>location.hash='bookings'); await p.waitForTimeout(300);
await p.click('tbody tr.click'); await p.waitForTimeout(400);
await p.screenshot({path:`${out}/adm-drawer.png`});
await p.keyboard.press('Escape');
await p.click('#newBtn'); await p.fill('#nf [name=phone]','7771234'); await p.waitForTimeout(300);
await p.screenshot({path:`${out}/adm-new.png`});
console.log(errs.join('\n')||'no errors'); await b.close();
