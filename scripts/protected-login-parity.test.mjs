import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { getTotpChallenge } from '../totp-login.mjs';
const src=readFileSync(new URL('../part-a.js',import.meta.url),'utf8');
const from=src.indexOf('function matchingGoogleStaffProfile('), to=src.indexOf('\nfunction Ye()',from);
assert(from>=0&&to>from);
const match=vm.runInNewContext(src.slice(from,to)+'\nmatchingGoogleStaffProfile');
const profile={id:'synthetic-uid',role:'Coach',email:'Coach@synthetic.example'};
const user={uid:'synthetic-uid',email:'coach@synthetic.example',emailVerified:true};
const claims={email:'coach@synthetic.example',email_verified:true};
test('Google profile binds UID, recognized role and verified matching emails',()=>{
 assert(match(user,claims,profile));
 assert(match(user,claims,{...profile,role:'Admin'}));
 assert(match(user,claims,{...profile,role:'Viewer'}));
 assert(!match(user,claims,{...profile,id:'other'}));
 assert(!match(user,claims,{...profile,role:'unknown'}));
 assert(!match({...user,emailVerified:false},claims,profile));
 assert(!match(user,{...claims,email_verified:false},profile));
 assert(!match(user,{...claims,email:'other@synthetic.example'},profile));
 assert(!match(user,claims,{...profile,email:'other@synthetic.example'}));
 assert(!match(user,claims,null));
});
test('protected TOTP sign-in adapter accepts only selected allowed TOTP and six digits',async()=>{
 let resolutions=0;
 const sdk={
   getMultiFactorResolver(_auth,_err){return {hints:[{factorId:'phone',uid:'fake-phone'},{factorId:'totp',uid:'fake-totp'}],
    resolveSignIn(assertion){resolutions++;assert.deepEqual(assertion,{id:'fake-totp',code:'123456'});return 'ok';}}},
   TotpMultiFactorGenerator:{FACTOR_ID:'totp',assertionForSignIn:(id,code)=>({id,code})}
 };
 assert.equal(getTotpChallenge({}, {code:'auth/other'},sdk),null);
 const challenge=getTotpChallenge({}, {code:'auth/multi-factor-auth-required'},sdk);
 assert.deepEqual(challenge.factors.map(f=>f.id),['fake-totp']);
 await assert.rejects(challenge.verify('fake-phone','123456'),/invalid-factor/);
 await assert.rejects(challenge.verify('fake-totp','12345'),/invalid-factor/);
 assert.equal(resolutions,0);
 assert.equal(await challenge.verify('fake-totp','123456'),'ok');
 assert.equal(resolutions,1);
 assert.throws(()=>getTotpChallenge({}, {code:'auth/multi-factor-auth-required'},{...sdk,getMultiFactorResolver(){return {hints:[{factorId:'phone'}]}}}),/no-supported-totp-factor/);
});
test('password and Google sign-in both handle MFA, prevent concurrent resolution and handle expiry',()=>{
 const begin=src.indexOf('function tt() {'), end=src.indexOf('\nfunction ',begin+1), login=src.slice(begin,end);
 assert(login.includes('await Ue(D, loginIdToEmail(t), a)'));
 assert(login.includes('await attendanceGooglePopup(D, provider)'));
 assert.equal(login.match(/if\(beginMfa\(x\)\)return;/g)?.length,2);
 assert(login.includes('verifying.current=true')&&login.includes('verifying.current=false'));
 assert(login.includes('auth/invalid-multi-factor-session')&&login.includes('setMfa(null)'));
});
test('attendance cache code preserves default/sibling credentials and never clears shared pending cache',()=>{
 const start=src.indexOf('// Preserve sibling apps'), end=src.indexOf('\n} catch {}',start);
 assert(start>=0&&end>start);
 const code=src.slice(start,end+'\n} catch {}'.length);
 const keys=['firebase:authUser:test:[DEFAULT]','firebase:authUser:test:tournaments','firebase:authUser:test:attendance'];
 const good=JSON.stringify({providerData:[{providerId:'google.com'}]});
 const map=new Map(keys.map(k=>[k,good]));
 const storage={getItem:k=>map.get(k),removeItem:k=>map.delete(k)};
 vm.runInNewContext(code,{B:{apiKey:'test'},AN:'attendance',localStorage:storage});
 assert.equal(map.size,3);
 map.set(keys[2],JSON.stringify({providerData:[{providerId:'anonymous'}]}));
 vm.runInNewContext(code,{B:{apiKey:'test'},AN:'attendance',localStorage:storage});
 assert.equal(map.size,2);assert(map.has(keys[0])&&map.has(keys[1]));
 assert(!src.includes('localStorage.removeItem(k + "[DEFAULT]")'));
 assert(!src.includes('oldCacheCleared'));
});
