// 📥 הדיווח של הסוכן השבועי ל-Claude Duet (11.12, שלום: "להעביר לכאן"). הסוכן שומר אותו ב-agentReports/bot.weeklyReport
// במקום לשלוח בוואטסאפ, וה-worker מעתיק כל גרסה חדשה ל-state של shula-tools (מפתח weekly_report). משם סבב הבוקר
// וסיכום הערב ב-Claude Duet קוראים אותו עם agent_get. SHULA_AGENT הוא ה-Durable Object של shula-tools (wrangler.toml).
export const WEEKLY_KEY = "weekly_report";

export async function mirrorWeekly(env, store, bot) {
  const r = bot?.weeklyReport;
  if (!env.SHULA_AGENT || bot.weeklyMirrored === "privacy-v2:"+(r?.at||"")) return "weekly_report: nothing new";
  const stub = env.SHULA_AGENT.get(env.SHULA_AGENT.idFromName("shula"));
  const value=JSON.stringify({status:r?"available-in-app":"not-available",text:"הדוח המזוהה זמין במערכת המועדון בלבד."});
  const res = await stub.fetch("https://agent/", { method: "POST", body: JSON.stringify({ now: Date.now(), op: "set", key: WEEKLY_KEY, value }) });
  if (!res.ok) throw new Error(`weekly_report: shula-tools ${res.status}`);
  await store.merge("agentReports/bot", { weeklyMirrored:"privacy-v2:"+(r?.at||"") });
  return "weekly_report: privacy summary";
}
