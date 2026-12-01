// node shot.mjs <url> <out.png> [w] [h] [full=0|1] [scrollY] [webkit]
import { chromium, webkit } from 'playwright-core';
const [url,out,w=1440,h=900,full='0',sy='0',eng='']=process.argv.slice(2);
const b = eng==='webkit' ? await webkit.launch({executablePath:process.env.HOME+'/Library/Caches/ms-playwright/webkit-2370/pw_run.sh'}) : await chromium.launch({executablePath:process.env.HOME+'/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'});
const p=await b.newPage({viewport:{width:+w,height:+h},deviceScaleFactor:1});
const errs=[];p.on('pageerror',e=>errs.push('pageerror: '+e.message));p.on('console',m=>{if(m.type()==='error')errs.push('console: '+m.text())});
await p.goto(url,{waitUntil:'networkidle'});
if(+sy){await p.evaluate(y=>window.scrollTo(0,y),+sy);}
if(process.env.ALLIN){for(let y=0;y<await p.evaluate(()=>document.body.scrollHeight);y+=500){await p.evaluate(v=>window.scrollTo(0,v),y);await p.waitForTimeout(120);}await p.evaluate(()=>window.scrollTo(0,0));await p.evaluate(()=>{document.querySelectorAll('[data-reveal],[data-mask],[data-split]').forEach(e=>e.classList.add('in'))});}
await p.waitForTimeout(1600);
await p.screenshot({path:out,fullPage:full==='1'});
if(errs.length)console.log(errs.join('\n'));await b.close();
