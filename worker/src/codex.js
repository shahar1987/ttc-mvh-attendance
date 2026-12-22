import { privateAttendanceStats, externalFeedSummary } from "../../agents/lib/privacy.mjs";
import { notifyOwner } from "../../agents/lib/whatsapp.mjs";
export const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
export const isGoogleRequest = text => /מייל|דוא["״]?ל|יומן|ביומני|לוח שנה|ג'ימייל|ג׳ימייל|gmail|e-?mail|calendar|פגישה|פגישות|דרייב|google drive/i.test(text);
const eligible = x => x.inboxStatus === "open" && !x.silent && !x.tap && (x.handler === "codex");

export async function codexRoute(req, env, store, wa) {
  const token = /^Bearer ([A-Za-z0-9+/]{43}=)$/.exec(req.headers.get("Authorization") || "")?.[1];
  if (!token || !env.CODEX_OWNER_SHA256 || await sha256(token) !== env.CODEX_OWNER_SHA256) return json({error:"denied"},403);
  const url = new URL(req.url);
  if (req.method === "GET" && url.searchParams.has("days")) {
    const days = Number(url.searchParams.get("days"));
    if(days!==28)return json({error:"privacy: only the fixed 28-day aggregate is available"},400);
    const today=new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Jerusalem"});
    const from=new Date(Date.parse(today)-27*86400000).toISOString().slice(0,10);
    const rows=await store.where("attendance","date",from,"GREATER_THAN_OR_EQUAL");
    return json({from,today,aggregate:privateAttendanceStats(rows.filter(r=>r.date>=from&&r.date<=today))});
  }
  if(req.method==="GET"){
    const bot=await store.get("agentReports/bot");
    return json({alerts:externalFeedSummary(bot?.ownerFeed),requests:[],privacy:"identified reports remain in app",alertCount:Array.isArray(bot?.ownerFeed)?bot.ownerFeed.length:0});
  }
  if (req.method !== "POST") return json({error:"method"},405);
  const {id,answer} = await req.json().catch(()=>null) || {};
  if (typeof id !== "string" || !/^[a-z0-9]{1,16}$/.test(id) || typeof answer !== "string" || !answer.trim() || answer.length > 1800) return json({error:"format"},400);
  let item;
  const saved = await store.update("agentReports/ask_"+id, cur => {
    if (!eligible(cur)) return null;
    item = cur;
    return {inboxStatus:"done",answer,doneAt:new Date().toISOString(),answeredBy:"codex"};
  });
  if (!saved) return json({error:"not open"},409);
  const text = "📮 תשובה מ־Codex\n"+answer;
  const bot = await store.get("agentReports/bot");
  const delivery = await notifyOwner(wa,{lastOwnerMsgAt:bot?.lastOwnerMsgAt,text,template:"agent_alert",templateParam:"יש תשובה מ־Codex לבקשה שלך",key:"codex:"+id}).catch(()=>"failed");
  if (item.channel === "app" && env.COMPANY) await env.COMPANY.say({text}).catch(()=>null);
  return json({saved:true,delivery});
}
