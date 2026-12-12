// 📴 שולה בוואטסאפ כבויה לבעלים (12.12, שלום: "אני לא רוצה את שולה בוואטסאפ. מספיק לי שיש לי אותך").
// כש-OWNER_WHATSAPP = "off" (wrangler.toml), notifyOwner לא שולח לבעלים בוואטסאפ: ההודעה נכנסת ל-agentReports/bot.ownerFeed,
// וה-cron מעתיק את הרשימה ל-state של shula-tools (מפתח owner_feed). משם רוטינה ב-Claude Duet קוראת אותה עם agent_get
// ומעלה לערוץ את מה שצריך אותו. הודעות למאמנים ולהורים לא משתנות.
export const FEED_KEY = "owner_feed";
const KEEP = 60;

export async function pushOwnerFeed(store, { text, key } = {}, now = new Date()) {
  const t = String(text || "").trim();
  if (!t) return "empty";
  const item = { id: `${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`, at: now.toISOString(), key: key || "", text: t.slice(0, 3500) };
  await store.update("agentReports/bot", (cur) => ({ ownerFeed: [...(Array.isArray(cur?.ownerFeed) ? cur.ownerFeed : []), item].slice(-KEEP) }));
  return "duet";
}

export async function mirrorOwnerFeed(env, store, bot) {
  const feed = Array.isArray(bot?.ownerFeed) ? bot.ownerFeed : [];
  const last = feed.length ? feed[feed.length - 1].id : "";
  if (!env.SHULA_AGENT || !last || bot.ownerFeedMirrored === last) return "owner_feed: nothing new";
  const stub = env.SHULA_AGENT.get(env.SHULA_AGENT.idFromName("shula"));
  const res = await stub.fetch("https://agent/", { method: "POST", body: JSON.stringify({ now: Date.now(), op: "set", key: FEED_KEY, value: JSON.stringify(feed) }) });
  if (!res.ok) throw new Error(`owner_feed: shula-tools ${res.status}`);
  await store.merge("agentReports/bot", { ownerFeedMirrored: last });
  return `owner_feed: ${feed.length}`;
}
