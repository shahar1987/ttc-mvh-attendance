// 📥 אישורים מ-Claude Duet לסריקה היומית (13.12, שלום: "לבנות"). מאז ששולה בוואטסאפ כבויה לבעלים (ownerFeed.js),
// "אשר ר1" ו"טופל 2" מהדוח היומי לא הגיעו לשום מקום. עכשיו: אחרי ה"כן" של שלום ב-Claude Duet, סשן שם כותב את
// הפקודה ל-state של shula-tools (מפתח owner_inbox), וכל רבע שעה, בריצת cron נפרדת (OWNER_INBOX_CRON ב-index.js), ה-worker מבצע אותה ומחזיר את התוצאה ל-owner_feed.
//
// מה נתמך, ותו לא: "אשר ר1,ר2" / "דחה ר3" (resolve_registration), "טופל 1,2" (skip_messages)
// ו"דשבורד" — קישור כניסה חד-פעמי לדשבורד הפרסום (15.12, שלום: "לבנות כניסה מכאן"). אין כאן שליחת
// הודעות לאף אחד. כל פקודה נושאת את תאריך הדוח שממנו נלקחו המספרים, ואם בינתיים רץ דוח חדש — לא מבצעים,
// כי ר1 של היום יכול להיות ילד אחר מחר. פקודה ישנה מ-48 שעות או כזו שכבר בוצעה — מדלגים.
import { makeTools } from "./tools.js";
import { pushOwnerFeed } from "./ownerFeed.js";
import { dashboardLoginUrl } from "./dashboard.js";

export const INBOX_KEY = "owner_inbox";
const MAX_AGE_MS = 48 * 3600 * 1000;
// קישור כניסה מבקשים כשרוצים להיכנס עכשיו. בקשה שחיכתה יותר משעתיים כבר לא רלוונטית — לא מוציאים קישור
const LOGIN_MAX_AGE_MS = 2 * 3600 * 1000;
export const LOGIN_FEED_KEY = "dashboard-login";
const KEEP_DONE = 100;

const nums = (s) => (String(s).match(/\d+/g) || []).map(Number).filter((n) => n > 0 && n < 100);

// מפרש פקודה אחת. מחזיר null כשהיא לא מאחת הצורות הנתמכות
export function parseCommand(text) {
  const t = String(text || "").trim().replace(/\s+/g, " ");
  if (/^(כניסה ל)?דשבורד( הפרסום)?$/.test(t)) return { tool: "dashboard_login", args: {}, text: t };
  let m = t.match(/^(אשר|דחה) (ר ?\d+(?: ?, ?ר? ?\d+)*)$/);
  if (m) return { tool: "resolve_registration", args: { numbers: nums(m[2]), approve: m[1] === "אשר" }, text: t };
  m = t.match(/^טופל (\d+(?: ?, ?\d+)*)$/);
  if (m) return { tool: "skip_messages", args: { numbers: nums(m[1]) }, text: t };
  return null;
}

async function readInbox(env) {
  const stub = env.SHULA_AGENT.get(env.SHULA_AGENT.idFromName("shula"));
  const res = await stub.fetch("https://agent/", { method: "POST", body: JSON.stringify({ now: Date.now(), op: "get", key: INBOX_KEY }) });
  if (!res.ok) throw new Error(`owner_inbox: shula-tools ${res.status}`);
  const raw = await res.json();
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function runOwnerInbox(env, store, bot, now = Date.now(), tools = makeTools) {
  if (!env.SHULA_AGENT) return "owner_inbox: no binding";
  const done = new Set(Array.isArray(bot?.ownerInboxDone) ? bot.ownerInboxDone : []);
  const todo = (await readInbox(env)).filter((c) => c && c.id && !done.has(String(c.id)));
  if (!todo.length) return "owner_inbox: 0";
  // מסמנים כבוצע לפני הביצוע: ריצה שנופלת באמצע לא תחזור על אותה פקודה בכל רבע שעה (13.12)
  for (const c of todo) done.add(String(c.id));
  await store.merge("agentReports/bot", { ownerInboxDone: [...done].slice(-KEEP_DONE) });
  const latest = (await store.get("agentReports/latest")) || {};
  const out = [];
  let login = null;
  for (const c of todo) {
    const id = String(c.id);
    const cmd = parseCommand(c.text);
    let result;
    if (cmd?.tool === "dashboard_login") {
      // קישור אחד לכל ריצה גם אם נשלחו כמה בקשות: מפתח חדש מבטל את הקודם
      if (!(now - Date.parse(c.at || 0) < LOGIN_MAX_AGE_MS)) out.push(`${cmd.text}\nלא בוצע: הבקשה חיכתה יותר משעתיים. אפשר לבקש שוב.`);
      else if (!env.PUBLIC_URL) out.push(`${cmd.text}\nלא בוצע: חסרה כתובת השרת (PUBLIC_URL).`);
      else login ||= await dashboardLoginUrl(store, env.PUBLIC_URL);
      continue;
    }
    if (!cmd) result = "לא בוצע: אפשר רק \"אשר ר1\", \"דחה ר1\", \"טופל 1\" או \"דשבורד\".";
    else if (!(now - Date.parse(c.at || 0) < MAX_AGE_MS)) result = "לא בוצע: הבקשה ישנה מיומיים.";
    else if (!c.reportDate || c.reportDate !== latest.date) result = "לא בוצע: הדוח היומי התחלף מאז, והמספרים כבר לא אותם מספרים.";
    else {
      // lastOwnerText = הפקודה עצמה, כך שהשער של המספרים (inOwnerText) עובר רק על מה שכתוב בה
      const t = tools({ env, store, wa: null, lastOwnerText: cmd.text, turn: `inbox:${id}` });
      result = await t[cmd.tool](cmd.args).catch((e) => `נכשל: ${e.message}`);
    }
    out.push(`${String(c.text || "").slice(0, 60)}\n${result}`);
  }
  if (login) await pushOwnerFeed(store, { key: LOGIN_FEED_KEY, text: `📊 קישור כניסה לדשבורד הפרסום (לכניסה אחת, תקף 30 דקות). אחרי הכניסה הדפדפן זוכר אותך 14 יום:\n${login}` });
  if (out.length) await pushOwnerFeed(store, { key: "inbox", text: `📥 *ביצעתי מה שאישרת:*\n${out.join("\n\n")}` });
  return `owner_inbox: ${todo.length}`;
}
