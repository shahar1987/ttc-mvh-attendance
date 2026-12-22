import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../part-a.js',import.meta.url),'utf8').match(/async function logoutAndClearCache\(\) \{[\s\S]*?\n\}(?=\nasync function He)/)?.[0];
assert(source,'logout function exists');
const success=['signout','terminate','clear','reload'];
let passed=0;
async function check(name, opts, want){
 const trace=[], D={currentUser:{uid:'synthetic-coach'}};
 let timer;
 const scope={D,P:{},fsWaitPending:()=>opts.wait==='reject'?Promise.reject(new Error('practice rejection')):opts.wait==='throw'?(()=>{throw new Error('practice synchronous failure')})():opts.wait==='timeout'?new Promise(()=>{}):Promise.resolve(),askConfirm:async()=>{trace.push('confirm');if(opts.changed)D.currentUser={uid:'another-synthetic-user'};return opts.confirm===true;},askNotice:async()=>trace.push('notice'),R:async()=>{trace.push('signout');if(opts.signoutFailure)throw new Error('practice signout failure');},fsTerminate:async()=>trace.push('terminate'),fsClearCache:async()=>trace.push('clear'),window:{location:{reload:()=>trace.push('reload')}},console:{warn:()=>{}},setTimeout:(fn)=>{if(opts.wait==='timeout')timer=setTimeout(fn,0);return timer;},clearTimeout:(id)=>clearTimeout(id)};
 await vm.runInNewContext(source+'\nlogoutAndClearCache()',scope);
 assert.deepEqual(trace,want,name);console.log('PASS',name);passed++;
}
await check('confirmed sync signs out and clears',{},success);
await check('rejected wait + cancel preserves local writes',{wait:'reject'},['confirm']);
await check('synchronous wait failure + cancel preserves local writes',{wait:'throw'},['confirm']);
await check('timeout + cancel preserves local writes',{wait:'timeout'},['confirm']);
await check('rejected wait + explicit discard is still a deliberate choice',{wait:'reject',confirm:true},['confirm',...success]);
await check('timeout + explicit discard is deliberate',{wait:'timeout',confirm:true},['confirm',...success]);
await check('failed sign-out does not clear persistence or reload',{signoutFailure:true},['signout','notice']);
await check('changed active account during confirmation is not signed out or cleared',{wait:'reject',confirm:true,changed:true},['confirm']);
console.log(passed+' passed');
