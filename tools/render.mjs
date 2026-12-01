import { chromium } from 'playwright-core';
const b=await chromium.launch({executablePath:process.env.HOME+'/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'});
const p=await b.newPage({viewport:{width:180,height:180}});
await p.setContent(`<body style="margin:0;background:#070a36"><img src="http://localhost:8091/assets/brand/favicon.svg" style="width:180px;height:180px;display:block">`); await p.waitForTimeout(300);
await p.screenshot({path:'site/assets/brand/apple-touch-icon.png'});
const q=await b.newPage({viewport:{width:1200,height:630}});
await q.setContent(`<body style="margin:0;width:1200px;height:630px;position:relative;overflow:hidden;font-family:Figtree,system-ui">
<img src="http://localhost:8091/assets/img/hero.jpg" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 40%">
<div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(5,7,45,.92),rgba(5,7,45,.55) 55%,rgba(5,7,45,.1))"></div>
<img src="http://localhost:8091/assets/brand/logo-dark-full.svg" style="position:absolute;left:70px;top:105px;width:400px">
<div style="position:absolute;left:72px;bottom:70px;color:#fff;font:600 30px system-ui">Home and office cleaning &middot; Malé &middot; Hulhumalé &middot; Call 7800016</div></body>`);
await q.waitForTimeout(800); await q.screenshot({path:'site/assets/img/og.jpg',type:'jpeg',quality:82});
await b.close();
