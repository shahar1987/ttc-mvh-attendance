// Owner-approved, read-only requests. Never export incoming free text, history,
// attachments or club records: only these fixed intents cross the boundary.
export const PERSONAL_SCOPE = "owner-personal-read-v1";
export const PERSONAL_TTL = 24 * 60 * 60 * 1000;
export const PERSONAL_INTENTS = Object.freeze({
  "calendar-today": { command: "יומן היום", service: "calendar", request: "בדוק את הפגישות האישיות שלי היום ביומן. השמט אירועי מועדון, פרטי שחקנים וקטינים." },
  "calendar-tomorrow": { command: "יומן מחר", service: "calendar", request: "בדוק את הפגישות האישיות שלי מחר ביומן. השמט אירועי מועדון, פרטי שחקנים וקטינים." },
  "calendar-week": { command: "יומן השבוע", service: "calendar", request: "בדוק את הפגישות האישיות שלי בשבעת הימים הקרובים. השמט אירועי מועדון, פרטי שחקנים וקטינים." },
  "mail-unread": { command: "מיילים שלא נקראו", service: "gmail", request: "בדוק מיילים אישיים שלא נקראו משבעת הימים האחרונים, עד עשר תוצאות. השמט תכתובות מועדון, פרטי שחקנים וקטינים." },
  "mail-recent": { command: "מיילים אחרונים", service: "gmail", request: "בדוק מיילים אישיים מיממה אחרונה, עד עשר תוצאות. השמט תכתובות מועדון, פרטי שחקנים וקטינים." },
  "drive-recent": { command: "דרייב אחרונים", service: "drive", request: "בדוק קבצים אישיים שלי שעודכנו בשבעת הימים האחרונים, עד עשר תוצאות. השמט קבצי מועדון, פרטי שחקנים וקטינים." },
});
export const PERSONAL_REPLIES = Object.freeze([
  "החיפוש הושלם. הסיכום זמין ב־Codex.",
  "לא נמצאו תוצאות אישיות מתאימות.",
  "החיבור לשירות דורש התחברות מחדש.",
  "נדרש אישור פרטני כאן לפני המשך.",
]);
export const personalEnabled = env => env.CODEX_PERSONAL_REQUESTS === "on";
export const personalOpen = (item, now = Date.now()) => {
  const at = Date.parse(item?.at);
  return !!item && item.scope === PERSONAL_SCOPE && item.source === "owner-wa"
    && item.handler === "codex" && item.channel === "wa" && item.inboxStatus === "open"
    && !item.silent && !item.tap && Object.hasOwn(PERSONAL_INTENTS, item.intent)
    && Number.isFinite(at) && at <= now && now - at < PERSONAL_TTL;
};
export const personalView = item => ({
  id: item.id.slice(4), at: item.at, scope: PERSONAL_SCOPE, intent: item.intent,
  service: PERSONAL_INTENTS[item.intent].service,
  request: PERSONAL_INTENTS[item.intent].request,
});
export async function queuePersonal(m, env, store, digest, now = Date.now()) {
  const owner = String(env.OWNER_PHONE || "").replace(/\D/g, "");
  if (!personalEnabled(env) || !owner || m.from !== owner || m.type !== "text"
      || m.context?.forwarded || m.context?.frequently_forwarded) return null;
  const text = m.text?.body;
  if (typeof text !== "string" || !/^אישי(?:\s*:|$)/u.test(text)) return null;
  const command = text.replace(/^אישי\s*:\s*/u, "");
  const match = Object.entries(PERSONAL_INTENTS).find(([, value]) => value.command === command);
  if (!match) return "אפשר לשלוח אחת מהפקודות הבאות:\n" + Object.values(PERSONAL_INTENTS).map(x => "אישי: " + x.command).join("\n");
  if (typeof m.id !== "string" || !m.id || m.id.length > 256) return null;
  const id = (await digest(m.id)).slice(0, 16);
  const saved = await store.update("agentReports/ask_" + id, (cur, exists) => {
    if (exists || cur.scope || cur.inboxStatus) return null;
    return { scope: PERSONAL_SCOPE, source: "owner-wa", handler: "codex", channel: "wa",
      intent: match[0], at: new Date(now).toISOString(), inboxStatus: "open" };
  });
  return saved ? "הבקשה האישית נקלטה לבדיקה ב־Codex. הסיכום יופיע שם; הודעת מצב תגיע לכאן." : "הבקשה הזאת כבר נקלטה.";
}
