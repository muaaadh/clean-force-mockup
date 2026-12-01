// node refshots.mjs <url> <prefix> [w] [h]
import { chromium } from 'playwright-core';
const [url,prefix,w=1440,h=900]=process.argv.slice(2);
const b=await chromium.launch({executablePath:process.env.HOME+'/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'});
const p=await b.newPage({viewport:{width:+w,height:+h}});
await p.goto(url,{waitUntil:'networkidle',timeout:60000});await p.waitForTimeout(2500);
const H=await p.evaluate(()=>document.documentElement.scrollHeight);
let i=0;for(let y=0;y<H;y+=+h*0.9){await p.evaluate(v=>window.scrollTo(0,v),y);await p.waitForTimeout(1300);await p.screenshot({path:`${prefix}-${String(i++).padStart(2,'0')}.jpg`,type:'jpeg',quality:70});}
console.log(url,H,i);
const t=await p.evaluate(()=>document.body.innerText);require=null;
await import('fs').then(fs=>fs.writeFileSync(prefix+'.txt',t));
await b.close();
