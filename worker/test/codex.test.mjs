import {codexRoute,sha256,isGoogleRequest} from "../src/codex.js";
import {waConfig,setOwnerFeed,notifyOwner} from "../../agents/lib/whatsapp.mjs";
import assert from "node:assert/strict";
import {test} from "node:test";
import {PERSONAL_SCOPE, PERSONAL_REPLIES, PERSONAL_TTL, queuePersonal} from "../src/personal.js";
const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");
const env={CODEX_OWNER_SHA256:await sha256(token),CODEX_FROM:"2026-01-01",OWNER_WHATSAPP:"off",WHATSAPP_TOKEN:"t",WHATSAPP_PHONE_ID:"p",OWNER_PHONE:"1",CODEX_PERSONAL_REQUESTS:"on"};
const wa=waConfig(env);
const req=(body,query="")=>new Request("https://test/codex"+query,{headers:{Authorization:"Bearer "+token},...(body?{method:"POST",body:JSON.stringify(body)}:{})});
test("owner scope, aggregate only, single reply and independent delivery",async()=>{
 const bot={ownerFeed:[{key:"dashboard-login",at:"2026-04-01",text:"hidden"}],lastOwnerMsgAt:new Date().toISOString()};
 const item={id:"ask_aaa",inboxStatus:"open",handler:"codex",scope:PERSONAL_SCOPE,source:"owner-wa",channel:"wa",intent:"mail-recent",at:new Date().toISOString(),request:"PRIVATE"};
 const store={get:async()=>bot,where:async c=>c==="attendance"?[{date:new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Jerusalem"}),groupId:"1",playerId:"PRIVATE",status:"Present"}]:[item,{...item,id:"ask_ccc",silent:true}],update:async(path,fn)=>{assert.equal(path,"agentReports/ask_aaa");const p=fn(item);if(p)Object.assign(item,p);return p},merge:async(path,p)=>{assert.equal(path,"agentReports/ask_aaa");Object.assign(item,p)}};
 const call=r=>codexRoute(r,env,store,wa);
 assert.equal((await call(new Request("https://test/codex"))).status,403);
 assert.equal(isGoogleRequest("מה ביומן שלי"),true);
 assert.equal(isGoogleRequest("פרסום שבועי"),false);
 const data=await (await call(req())).json();
 assert.ok(!JSON.stringify(data.alerts).includes("hidden"));assert.equal(data.requests.length,1);
 assert.ok(!JSON.stringify(data).includes("PRIVATE"));assert.equal(data.requests[0].id,"aaa");
 assert.equal((await call(req(null,"?days=32"))).status,400);
 assert.equal((await call(req(null,"?days=7"))).status,400);
 const totals=await (await call(req(null,"?days=28"))).json();
 assert.deepEqual(totals.aggregate,{suppressed:true});assert.ok(!JSON.stringify(totals).includes("PRIVATE"));
 let sent=0,feed=0;
 const realFetch=globalThis.fetch;
 try{
 setOwnerFeed(async()=>{feed++});
 globalThis.fetch=async(url,opt)=>{assert.equal(JSON.parse(opt.body).to,"1");sent++;return Response.json({messages:[{id:"ok"}]})};
 assert.equal((await call(req({id:"aaa",answer:"PRIVATE"}))).status,400);
 assert.equal(item.inboxStatus,"open");
 const body={id:"aaa",answer:PERSONAL_REPLIES[0]};
 assert.equal((await (await call(req(body))).json()).delivery,"text");
 assert.equal((await call(req(body))).status,409);
 assert.equal(sent,1);assert.equal(feed,0);assert.equal(item.delivery,"text");
 globalThis.fetch=async()=>{throw Error("offline")};
 assert.equal(await notifyOwner(wa,{text:"test"}),"duet");assert.equal(feed,1);
 }finally{globalThis.fetch=realFetch;setOwnerFeed(null)}
});

test("fixed personal intents: owner-only, no free text or attachments, deduplicated and expiring",async()=>{
 const docs=new Map();
 const writes=[];
 const store={update:async(path,fn)=>{writes.push(path);const p=fn(docs.get(path)||{},docs.has(path));if(p)docs.set(path,{...docs.get(path),...p});return p},where:async()=>[...docs].map(([path,x])=>({id:path.split("/")[1],...x})),get:async()=>({})};
 const now=Date.now();
 const message={id:"owner-message",from:"1",type:"text",text:{body:"אישי: יומן היום"}};
 for(const changed of [{from:"2"},{type:"audio"},{context:{forwarded:true}},{context:{frequently_forwarded:true}}]){
   assert.equal(await queuePersonal({...message,...changed},env,store,sha256,now),null);
 }
 assert.equal(await queuePersonal(message,{...env,CODEX_PERSONAL_REQUESTS:"off"},store,sha256,now),null);
 for(const text of ["אישי: שלח מייל", "אישי: יומן היום\nPRIVATE_FIXTURE", "אישי: חפש פרטי שחקן", "אישי: יומן היום ", "אישי: יומן היום https://example.com"]){
   assert.match(await queuePersonal({...message,text:{body:text}},env,store,sha256,now),/אפשר לשלוח/);
 }
 assert.equal(writes.length,0);
 await Promise.all([queuePersonal(message,env,store,sha256,now),queuePersonal(message,env,store,sha256,now)]);
 assert.equal(docs.size,1);
 const [path,item]=[...docs][0];
 assert.ok(writes.every(p=>p.startsWith("agentReports/ask_")));
 assert.deepEqual(Object.keys(item).sort(),["at","channel","handler","inboxStatus","intent","scope","source"].sort());
 const get=e=>codexRoute(req(),e,store,wa).then(r=>r.json());
 assert.equal((await get(env)).requests.length,1);
 assert.equal((await get({...env,CODEX_PERSONAL_REQUESTS:"off"})).requests.length,0);
 for(const patch of [{at:new Date(now-PERSONAL_TTL-1).toISOString()},{at:new Date(now+PERSONAL_TTL).toISOString()},{source:"app"},{scope:"legacy"},{intent:"unknown"},{inboxStatus:"done"},{tap:true}]){
   docs.set(path,{...item,...patch});assert.equal((await get(env)).requests.length,0);
   assert.equal((await codexRoute(req({id:path.split("ask_")[1],answer:PERSONAL_REPLIES[0]}),env,store,wa)).status,409);
 }
});

test("Remote requests are explicitly disabled and never queued",async()=>{
 const {makeInboxTools,inboxRoute}=await import("../src/inbox.js");
 const docs=[];
 const store={get:async()=>({}),merge:async(id,value)=>docs.push({id:id.split("/")[1],...value}),where:async()=>docs};
 const question="מה יש לי מחר בבוקר";
 const tools=makeInboxTools({env,store,lastOwnerText:question});
 assert.match(await tools.ask_claude({request:question,google:true}),/מטעמי פרטיות/);
 assert.equal(docs.length,0);
 const old=await inboxRoute(new Request("https://test/inbox?k=test"),{INBOX_KEY_SHA256:await sha256("test")},store,wa);
 assert.deepEqual(await old.json(),[]);
 docs.push({id:"ask_other",handler:null,request:"PRIVATE"});
 const data=await (await codexRoute(req(),env,store,wa)).json();
 assert.deepEqual(data.requests,[]);
 assert.ok(!JSON.stringify(data).includes("PRIVATE"));
});
