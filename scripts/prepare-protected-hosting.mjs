import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, lstatSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

export const SITE = 'ttc-mvh-attend-host-261222';
export const FILES = ['app.js','icon-192.png','icon-512-maskable.png','icon-512.png','index.html','logo.png','manifest.json','sw.js','tailwind.css'];
const baseCsp = "default-src 'self'; script-src 'self' '{HASH}' https://apis.google.com https://www.google.com https://www.gstatic.com; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com; manifest-src 'self'; worker-src 'self'; frame-src https://ttcmh-2a752.firebaseapp.com https://www.google.com; object-src 'none'; base-uri 'none'; form-action 'none'";
const common = { 'Referrer-Policy':'strict-origin-when-cross-origin','Strict-Transport-Security':'max-age=31536000; includeSubDomains','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','X-Robots-Tag':'noindex, nofollow, noarchive','Permissions-Policy':'camera=(), microphone=(), geolocation=()' };
const block = (source, values) => ({source,headers:Object.entries(values).map(([key,value])=>({key,value}))});
export function makeConfig(dir) {
  const names = readdirSync(dir).sort();
  assert.deepEqual(names, FILES, 'unexpected artifact files');
  for (const name of names) {
    const stat = lstatSync(join(dir,name));
    assert(stat.isFile() && stat.size > 0, 'artifact must contain only nonempty regular files');
  }
  const h = readFileSync(join(dir,'index.html'),'utf8'), sw = readFileSync(join(dir,'sw.js'),'utf8');
  const scripts = [...h.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length,1,'unexpected inline script count');
  const hash = 'sha256-'+createHash('sha256').update(scripts[0][1]).digest('base64');
  const meta = [...h.matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"\s*\/?>/g)];
  assert.equal(meta.length,1,'missing or duplicate meta CSP');
  const policy = baseCsp.replace('{HASH}',hash);
  assert.equal(meta[0][1],policy,'CSP changed; review before hosting publication');
  const version = h.match(/\.\/app\.js\?v=([0-9a-f]{8})/);
  assert(version && h.includes('./tailwind.css?v='+version[1]) && sw.includes("const VERSION = '"+version[1]+"';"),'asset/cache version mismatch');
  const app = readFileSync(join(dir,'app.js'),'utf8');
  for (const marker of ['no-supported-totp-factor','invalid-factor-or-code','select_account','auth/multi-factor-auth-required','auth/invalid-multi-factor-session','paymentReport','sourcePaid','sheetOnly']) assert(app.includes(marker),'protected login behavior missing: '+marker);
  const htmlHeaders = {'Cache-Control':'no-cache','Content-Security-Policy':policy+"; frame-ancestors 'none'"};
  return { hosting:{site:SITE,public:'site',headers:[block('**',common),block('/',htmlHeaders),block('/index.html',htmlHeaders),block('/sw.js',{'Cache-Control':'no-cache'})]} };
}
export async function verifyPublished(dir, config, fetcher=fetch) {
  const origin='https://'+SITE+'.web.app';
  const expected = config.hosting.headers.find(h=>h.source==='/').headers.find(h=>h.key==='Content-Security-Policy').value;
  for (let i=0; i<5; i++) {
    try {
      for (const path of ['', ...FILES]) {
        const name=path||'index.html';
        const expectedBytes=readFileSync(join(dir,name));
        const url=origin+'/'+path+'?artifact='+createHash('sha256').update(expectedBytes).digest('hex').slice(0,16);
        const r=await fetcher(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
        assert(r.ok,'unexpected HTTP status for '+name);
        const bytes=Buffer.from(await r.arrayBuffer());
        assert(bytes.equals(expectedBytes),'published asset mismatch: '+name);
        if(name==='index.html') {
          assert.equal(r.headers.get('content-security-policy'),expected,'published CSP mismatch');
          for(const [key,value] of Object.entries(common)) {
            if(key==='Strict-Transport-Security') { const hsts=r.headers.get(key)||''; assert(Number(hsts.match(/max-age=(\d+)/i)?.[1])>=31536000 && /includeSubDomains/i.test(hsts),'missing or insufficient HSTS'); }
            else assert.equal(r.headers.get(key),value,'missing/mismatched '+key);
          }
          assert(/no-cache/i.test(r.headers.get('cache-control')||''),'HTML cache policy mismatch');
        }
        if(name==='sw.js')assert(/no-cache/i.test(r.headers.get('cache-control')||''),'SW cache policy mismatch');
      }
      return;
    } catch(err) {
      if(i===4)throw err;
      await new Promise(r=>setTimeout(r,5000));
    }
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const root=resolve(process.argv[2]||'.');
  const config=makeConfig(join(root,'site'));
  if(process.argv[3]==='--verify-live')await verifyPublished(join(root,'site'),config);
  else writeFileSync(join(root,'firebase-hosting.generated.json'),JSON.stringify(config,null,2)+'\n');
}
