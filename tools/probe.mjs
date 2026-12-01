import { chromium } from 'playwright-core';
const [url,js,w=1440,h=900]=process.argv.slice(2);
const b=await chromium.launch({executablePath:process.env.HOME+'/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'});
const p=await b.newPage({viewport:{width:+w,height:+h}});
p.on('pageerror',e=>console.log('pageerror',e.message));
await p.goto(url,{waitUntil:'networkidle'});await p.waitForTimeout(1500);
console.log(JSON.stringify(await p.evaluate(js),null,1));await b.close();
