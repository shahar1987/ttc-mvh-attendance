import {codexRoute,sha256,isGoogleRequest} from "../src/codex.js";
import {waConfig,setOwnerFeed,notifyOwner} from "../../agents/lib/whatsapp.mjs";
import assert from "node:assert/strict";
import {test} from "node:test";
const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");
const env={CODEX_OWNER_SHA256:await sha256(token),CODEX_FROM:"2026-01-01",OWNER_WHATSAPP:"off",WHATSAPP_TOKEN:"t",WHATSAPP_PHONE_ID:"p",OWNER_PHONE:"1"};
const wa=waConfig(env);
const req=(body,query="")=>new Request("https://test/codex"+query,{headers:{Authorization:"Bearer "+token},...(body?{method:"POST",body:JSON.stringify(body)}:{})});
test("owner scope, aggregate only, single reply and independent delivery",async()=>{
 const bot={ownerFeed:[{key:"dashboard-login",at:"2026-04-01",text:"hidden"}],lastOwnerMsgAt:new Date().toISOString()};
 const item={id:"ask_aaa",inboxStatus:"open",handler:"codex",request:"בדוק את המייל"};
 const store={get:async()=>bot,where:async c=>c==="attendance"?[{date:new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Jerusalem"}),groupId:"1",playerId:"PRIVATE",status:"Present"}]:[item,{...item,id:"ask_ccc",silent:true}],list:async()=>[{id:"1",name:"G"}],update:async(path,fn)=>{assert.equal(path,"agentReports/ask_aaa");const p=fn(item);if(p)Object.assign(item,p);return p}};
 const call=r=>codexRoute(r,env,store,wa);
 assert.equal((await call(new Request("https://test/codex"))).status,403);
 assert.equal(isGoogleRequest("מה ביומן שלי"),true);
 assert.equal(isGoogleRequest("פרסום שבועי"),false);
 const data=await (await call(req())).json();
 assert.ok(!JSON.stringify(data.alerts).includes("hidden"));assert.equal(data.requests.length,0);
 assert.equal((await call(req(null,"?days=32"))).status,400);
 assert.equal((await call(req(null,"?days=7"))).status,400);
 const totals=await (await call(req(null,"?days=28"))).json();
 assert.deepEqual(totals.aggregate,{suppressed:true});assert.ok(!JSON.stringify(totals).includes("PRIVATE"));
 let sent=0,feed=0;
 const realFetch=globalThis.fetch;
 try{
 setOwnerFeed(async()=>{feed++});
 globalThis.fetch=async(url,opt)=>{assert.equal(JSON.parse(opt.body).to,"1");sent++;return Response.json({messages:[{id:"ok"}]})};
 const body={id:"aaa",answer:"answer"};
 assert.equal((await (await call(req(body))).json()).delivery,"text");
 assert.equal((await call(req(body))).status,409);
 assert.equal(sent,1);assert.equal(feed,1);
 globalThis.fetch=async()=>{throw Error("offline")};
 assert.equal(await notifyOwner(wa,{text:"test"}),"feed-only");assert.equal(feed,2);
 }finally{globalThis.fetch=realFetch;setOwnerFeed(null)}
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
