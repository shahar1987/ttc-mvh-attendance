import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { FILES, SITE, makeConfig, verifyPublished } from './prepare-protected-hosting.mjs';
const policy="default-src 'self'; script-src 'self' '{HASH}' https://apis.google.com https://www.google.com https://www.gstatic.com; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com; manifest-src 'self'; worker-src 'self'; frame-src https://ttcmh-2a752.firebaseapp.com https://www.google.com; object-src 'none'; base-uri 'none'; form-action 'none'";
const inline="import('./app.js?v=0123abcd')";
const csp=policy.replace('{HASH}','sha256-'+createHash('sha256').update(inline).digest('base64'));
const html='<meta http-equiv="Content-Security-Policy" content="'+csp+'" /><link href="./tailwind.css?v=0123abcd"><script type="module">'+inline+'</script>';
const app='no-supported-totp-factor invalid-factor-or-code select_account auth/multi-factor-auth-required auth/invalid-multi-factor-session paymentReport sourcePaid sheetOnly';
async function useFixture(fn) {
 const root=mkdtempSync(join(tmpdir(),'protected-hosting-fixture-')); const site=join(root,'site');mkdirSync(site);
 try {
  for(const name of FILES)writeFileSync(join(site,name),'fixture');
  writeFileSync(join(site,'index.html'),html);writeFileSync(join(site,'app.js'),app);writeFileSync(join(site,'sw.js'),"const VERSION = '0123abcd';");
  return await fn(site);
 } finally {rmSync(root,{recursive:true,force:true});}
}
test('exact named hosting-only config and protected headers',()=>useFixture(site=>{
 const a=makeConfig(site);assert.deepEqual(Object.keys(a),['hosting']);assert.equal(a.hosting.site,SITE);assert.equal(a.hosting.public,'site');
 assert.deepEqual(a.hosting.headers.map(h=>h.source),['**','/','/index.html','/sw.js']);
 assert.equal(a.hosting.headers[0].headers.length,6);
 for(const h of a.hosting.headers.slice(1,3))assert.equal(h.headers[1].value,csp+"; frame-ancestors 'none'");
}));
test('no extra files',()=>useFixture(site=>{writeFileSync(join(site,'secret.txt'),'fake');assert.throws(()=>makeConfig(site),/unexpected artifact files/);}));
test('no stale CSP hash',()=>useFixture(site=>{writeFileSync(join(site,'index.html'),html.replace(inline,inline+';'));assert.throws(()=>makeConfig(site),/CSP changed/);}));
test('no missing MFA or Google path',()=>useFixture(site=>{writeFileSync(join(site,'app.js'),'old fake login');assert.throws(()=>makeConfig(site),/protected login behavior missing/);}));
test('no missing owner reconciliation',()=>useFixture(site=>{writeFileSync(join(site,'app.js'),app.replace('paymentReport','legacyReport'));assert.throws(()=>makeConfig(site),/protected login behavior missing/);}));
test('no inconsistent cache version',()=>useFixture(site=>{writeFileSync(join(site,'sw.js'),"const VERSION = '0100abcd';");assert.throws(()=>makeConfig(site),/asset\/cache version mismatch/);}));
test('no weakened CSP',()=>useFixture(site=>{writeFileSync(join(site,'index.html'),html.replace("object-src 'none'","object-src *"));assert.throws(()=>makeConfig(site),/CSP changed/);}));
test('no nested backend configuration',()=>useFixture(site=>{mkdirSync(join(site,'firebase'));assert.throws(()=>makeConfig(site),/unexpected artifact files/);}));
test('postpublish verification compares exact nine assets, root plus index headers, and cache policy',()=>useFixture(async site=>{
 const config=makeConfig(site);const seen=[];
 const fetcher=async (url,opt)=>{
  const u=new URL(url);assert.equal(u.origin,'https://'+SITE+'.web.app');assert.equal(opt.redirect,'error');seen.push(u.pathname);
  const name=u.pathname==='/'?'index.html':u.pathname.slice(1);
  const headers={};
  for(const h of config.hosting.headers.filter(h=>h.source==='**'||h.source===u.pathname))
   for(const {key,value} of h.headers)headers[key]=value;
  return new Response(readFileSync(join(site,name)),{headers});
 };
 await verifyPublished(site,config,fetcher);
 assert.equal(seen.length,10);assert(seen.includes('/')&&seen.includes('/index.html'));
}));
