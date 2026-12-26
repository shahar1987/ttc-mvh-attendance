import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { readFileSync } from 'node:fs';
import { makeConfig } from './prepare-protected-hosting.mjs';
import http from 'node:http';
import assert from 'node:assert/strict';
const { chromium }=createRequire(new URL('../ci/build/package.json',import.meta.url))('playwright');
const mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.png':'image/png'};
const chrome=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const browser=await chromium.launch({...(chrome?{executablePath:chrome}:{}),headless:true,args:['--disable-background-networking','--disable-sync','--disable-component-update','--no-first-run','--disable-default-apps']});
try{
for(const root of (process.argv.length>2?process.argv.slice(2):['.'])){
 const label=root;
 const config=makeConfig(join(root,'site'));
 const site=resolve(root,'site');
 const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  const file=pathname==='/'?'index.html':pathname.slice(1);
  if(!/^(index\.html|app\.js|sw\.js|manifest\.json|tailwind\.css|logo\.png|icon-192\.png|icon-512\.png|icon-512-maskable\.png)$/.test(file)){res.writeHead(404);res.end();return;}
  const headerBlocks=config.hosting.headers.filter(h=>h.source==='**'||h.source===pathname);
  for(const h of headerBlocks)for(const x of h.headers)res.setHeader(x.key,x.value);
  res.setHeader('content-type',mime[file.slice(file.lastIndexOf('.'))]);res.end(readFileSync(join(site,file)));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const context=await browser.newContext({viewport:{width:400,height:850},serviceWorkers:'block'});
 const page=await context.newPage();let signins=0, finalizes=0, blocked=0, errors=[];let failure='INVALID_VERIFICATION_CODE';
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin===origin)return route.continue();
  if(u.protocol==='https:'&&u.hostname==='identitytoolkit.googleapis.com'){
   const headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'*','content-type':'application/json'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(u.pathname.endsWith('/accounts:signInWithPassword')) {
    signins++;
    const body=route.request().postDataJSON();
    assert.equal(body.email,'synthetic@fixture.example');assert.equal(body.password,'synthetic-test-only');
    return route.fulfill({status:200,headers,body:JSON.stringify({mfaPendingCredential:'synthetic-pending',mfaInfo:[{mfaEnrollmentId:'synthetic-totp-factor',displayName:'Synthetic',totpInfo:{}}]})});
   }
   if(u.pathname.endsWith('/accounts/mfaSignIn:finalize')){
    finalizes++;return route.fulfill({status:400,headers,body:JSON.stringify({error:{code:400,message:failure,errors:[{message:failure,domain:'global',reason:'invalid'}]}})});
   }
  }
  blocked++;return route.abort('blockedbyclient');
 });
 try{
  await page.goto(origin+'/',{waitUntil:'load'});
  const user=page.locator('input[autocomplete=username]'), pw=page.locator('input[type=password]');
  await user.waitFor({timeout:20000});
  assert.equal(await page.locator('html').getAttribute('dir'),'rtl');
  assert.equal(await page.getByRole('button',{name:/Google/}).count(),1);
  console.log(label,'PASS RTL password and Google login');
  await user.fill('synthetic@fixture.example');await pw.fill('synthetic-test-only');await pw.press('Enter');
  const otp=page.locator('input[autocomplete=one-time-code]');
  await otp.waitFor({timeout:12000});
  assert.equal(signins,1); assert.equal(await page.locator('select option').count(),1);
  assert.equal(await pw.count(),0);
  console.log(label,'PASS synthetic MFA challenge transition');
  await otp.fill('abc123');
  assert.equal(await otp.inputValue(),'123');
  await otp.fill('123456');await otp.press('Enter');
  await page.locator('[role=alert]').waitFor({timeout:10000});
  assert.equal(finalizes,1);assert.equal(await otp.inputValue(),'');
  console.log(label,'PASS invalid six-digit rejection, cleared code');
  failure='INVALID_MFA_PENDING_CREDENTIAL';
  await otp.fill('123456');await otp.press('Enter');
  await pw.waitFor({timeout:10000});
  assert.equal(finalizes,2);
  console.log(label,'PASS expired challenge returns to password login');
  await pw.fill('synthetic-test-only');await pw.press('Enter');await otp.waitFor({timeout:10000});
  await page.locator('#root button').last().click({timeout:10000});await pw.waitFor({timeout:10000});assert.equal(await otp.count(),0);
  console.log(label,'PASS cancellation returns to login');
  assert.deepEqual(errors,[]);console.log(label,'PASS no browser errors; blocked non-fixture requests',blocked);
 }finally{await context.close();await new Promise(r=>server.close(r));}
}
}finally{await browser.close();}
