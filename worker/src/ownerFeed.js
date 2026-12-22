// 📴 שולה בוואטסאפ כבויה לבעלים (12.12, שלום: "אני לא רוצה את שולה בוואטסאפ. מספיק לי שיש לי אותך").
// כש-OWNER_WHATSAPP = "off" (wrangler.toml), notifyOwner לא שולח לבעלים בוואטסאפ: ההודעה נכנסת ל-agentReports/bot.ownerFeed,
// וה-cron מעתיק את הרשימה ל-state של shula-tools (מפתח owner_feed). משם רוטינה ב-Claude Duet קוראת אותה עם agent_get
// ומעלה לערוץ את מה שצריך אותו. הודעות למאמנים ולהורים לא משתנות.
import { externalFeedSummary } from "../../agents/lib/privacy.mjs";
export const FEED_KEY = "owner_feed";
const KEEP = 60;

// meta (אופציונלי): נתון מובנה קטן שמאפשר לשרת לבטל התראה שכבר לא נכונה. היום רק attendance: {date, groups}
const cleanMeta = (m) => {
  if (!m || typeof m !== "object") return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(m.date) ? m.date : null;
  const groups = Array.isArray(m.groups) ? m.groups.filter((g) => /^[\w-]{1,60}$/.test(String(g))).slice(0, 50) : [];
  return date && groups.length ? { date, groups } : null;
};

export async function pushOwnerFeed(store, { text, key, meta } = {}, now = new Date()) {
  const t = String(text || "").trim();
  if (!t) return "empty";
  const m = cleanMeta(meta);
  const item = { id: `${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`, at: now.toISOString(), key: key || "", text: t.slice(0, 3500), ...(m ? { meta: m } : {}) };
  await store.update("agentReports/bot", (cur) => ({ ownerFeed: [...(Array.isArray(cur?.ownerFeed) ? cur.ownerFeed : []), item].slice(-KEEP) }));
  return "duet";
}

// ⏰ התראת "נוכחות שלא מולאה" שהמאמן כבר מילא אחריה: יוצאת מהרשימה לפני שהיא מגיעה ל-Claude Duet
// (13.12, שלום: "אתה לא מעודכן, אבל הוא מילא" — הרוטינה מעבירה כל שעתיים, והמאמן הספיק למלא).
export async function pruneFilledAttendance(store, bot) {
  const feed = Array.isArray(bot?.ownerFeed) ? bot.ownerFeed : [];
  const open = feed.filter((x) => x.key === "attendance" && x.meta?.date && x.meta.groups?.length);
  if (!open.length) return { bot, removed: 0 };
  const filled = new Map();
  for (const date of [...new Set(open.map((x) => x.meta.date))]) filled.set(date, new Set((await store.where("attendance", "date", date)).map((a) => a.groupId)));
  const drop = new Set(open.filter((x) => x.meta.groups.every((g) => filled.get(x.meta.date).has(g))).map((x) => x.id));
  if (!drop.size) return { bot, removed: 0 };
  let next = feed;
  await store.update("agentReports/bot", (cur) => {
    next = (Array.isArray(cur?.ownerFeed) ? cur.ownerFeed : []).filter((x) => !drop.has(x.id));
    return { ownerFeed: next };
  });
  return { bot: { ...bot, ownerFeed: next }, removed: drop.size };
}

// חתימה קצרה של הרשימה: משתנה גם כשפריט יוצא מהאמצע, לא רק כשנוסף פריט בסוף
const feedSig = (feed) => {
  let h = 5381;
  for (const ch of feed.map((x) => x.id).join(",")) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return `${feed.length}:${h.toString(36)}`;
};

export async function mirrorOwnerFeed(env, store, bot) {
  const feed = Array.isArray(bot?.ownerFeed) ? bot.ownerFeed : [];
  const safe=externalFeedSummary(feed);
  const last="privacy-v3:"+JSON.stringify(safe.map(x=>[x.key,x.count]));
  if (!env.SHULA_AGENT || !last || bot.ownerFeedMirrored === last) return "owner_feed: nothing new";
  const stub = env.SHULA_AGENT.get(env.SHULA_AGENT.idFromName("shula"));
  const res = await stub.fetch("https://agent/", { method: "POST", body: JSON.stringify({ now: Date.now(), op: "set", key: FEED_KEY, value: JSON.stringify(safe) }) });
  if (!res.ok) throw new Error(`owner_feed: shula-tools ${res.status}`);
  await store.merge("agentReports/bot", { ownerFeedMirrored: last });
  return `owner_feed: ${safe.length}`;
}
