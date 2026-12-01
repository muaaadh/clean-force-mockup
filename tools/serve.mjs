// tiny static server: node serve.mjs <root> <port>
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root=path.resolve(process.argv[2]||'.'), port=+process.argv[3]||8091;
const T={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.json':'application/json','.woff2':'font/woff2','.ico':'image/x-icon','.webmanifest':'application/manifest+json'};
http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p.endsWith('/'))p+='index.html';const f=path.join(root,p);if(!f.startsWith(root))return r.writeHead(403).end();
fs.readFile(f,(e,b)=>{if(e){r.writeHead(404);return r.end('404')}r.writeHead(200,{'content-type':T[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});r.end(b)})}).listen(port,()=>console.log('serving',root,'on',port));
