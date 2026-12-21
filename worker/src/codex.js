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
    if (!Number.isInteger(days) || days < 1 || days > 31) return json({error:"days"},400);
    const today = new Date().toLocaleDateString("sv-SE", {timeZone:"Asia/Jerusalem"});
    const from = new Date(Date.parse(today) - (days - 1)*86400000).toISOString().slice(0,10);
    const [rows, groups] = await Promise.all([store.where("attendance","date",from,"GREATER_THAN_OR_EQUAL"),store.list("groups")]);
    const names = new Map(groups.map(g => [g.id,g.name]));
    const totals = new Map();
    for (const { date, groupId, status } of rows) {
      if (!date || date > today || !["Present","Absent"].includes(status)) continue;
      const key = date + "/" + groupId;
      if (!totals.has(key)) totals.set(key,{date,group:names.get(groupId)||groupId,Present:0,Absent:0});
      totals.get(key)[status]++;
    }
    return json({from,today,totals:[...totals.values()]});
  }
  if (req.method === "GET") {
    const [bot, open] = await Promise.all([store.get("agentReports/bot"), store.where("agentReports","inboxStatus","open")]);
    const alerts = (bot?.ownerFeed || []).filter(x => x.key !== "dashboard-login" && Date.parse(x.at) >= Date.parse(env.CODEX_FROM)).map(({id,at,key,text}) => ({id,at,key,text}));
    const requests = open.filter(x => eligible(x) && /^ask_[a-z0-9]{1,16}$/.test(x.id)).map(({id,at,request}) => ({id:id.slice(4),at,request}));
    return json({alerts,requests});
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
