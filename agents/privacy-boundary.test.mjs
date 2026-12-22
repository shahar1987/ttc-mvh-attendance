import {test} from "node:test";
import assert from "node:assert/strict";
import {privateAttendanceStats,publicSchedule,publicPostMetrics,externalFeedSummary,requireApprovedAIRequest,ideasAIRequest,marketingAIRequest} from "./lib/privacy.mjs";
const sentinel="PRIVATE_FIXTURE";
const rows=Array.from({length:14},(_,i)=>({playerId:sentinel+i,name:sentinel,groupId:sentinel,status:i<7?"Present":"Absent"}));
const clean=x=>assert.ok(!JSON.stringify(x).includes(sentinel));
test("attendance drops identity and uses coarse bands",()=>{
 const s=privateAttendanceStats(rows,{activePlayers:14,risk:{atRiskHigh:3,atRiskMedium:3,text:sentinel}});
 clean(s);assert.deepEqual(s,{suppressed:false,participantBand:10,attendancePercentBand:50,activePlayerBand:10,dropoutRiskBand:5});
});
test("small/rare cells suppressed even with repeated events",()=>{
 assert.deepEqual(privateAttendanceStats(rows.slice(0,9)),{suppressed:true});
 const rare=rows.map((r,i)=>({...r,status:i===0?"Absent":"Present"}));
 for(let i=0;i<20;i++)rare.push({...rare[0]});
 assert.equal(privateAttendanceStats(rare).attendancePercentBand,null);
});
test("marketing rejects unapproved labels and never sends captions",()=>{
 assert.deepEqual(publicSchedule({1:[["מתחילים","דפנה","18:00-19:00"],[sentinel,"דפנה","18:00-19:00"]]}),{1:[["מתחילים","דפנה","18:00-19:00"]]});
 clean(publicPostMetrics([{text:sentinel,author:sentinel,likes:13}]));
 assert.throws(()=>marketingAIRequest([{date:"2026-12-01",time:"17:00",dow:2,options:[[sentinel,"דפנה","19:00-20:00"]]}],[]));
});
test("only approved immutable typed requests reach vendor",()=>{
 assert.throws(()=>requireApprovedAIRequest({user:sentinel,system:sentinel}));
 const req=ideasAIRequest(rows);clean(req);assert.equal(requireApprovedAIRequest(req),req);
 assert.throws(()=>{req.user=sentinel;},TypeError);
 const m=marketingAIRequest([{date:"2026-12-01",time:"17:00",dow:2,options:[["מתחילים","דפנה","19:00-20:00"]]}],[{text:sentinel,reach:99}]);
 clean(m);assert.equal(requireApprovedAIRequest(m),m);
});
test("alert summaries omit arbitrary keys and personal text",()=>{
 const s=externalFeedSummary([{key:"scan",text:sentinel,at:"2026-12-22T09:00:00Z"},{key:sentinel,text:sentinel,at:"2026-12-22T09:00:00Z"}],Date.parse("2026-12-22T10:00:00Z"));
 clean(s);assert.deepEqual(s.map(x=>[x.key,x.count]),[["attendance",1],["other",1]]);
});
