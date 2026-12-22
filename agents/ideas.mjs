// 💡 סוכן הרעיונות — פעם בשבוע (ראשון בבוקר): 3 הצעות לשיפור המועדון או האפליקציה.
//
// Claude מקבל רק נתונים מצטברים (אחוזי נוכחות לפי קבוצה ויום, כמה בסכנת נשירה,
// ממצאי בודק הבאגים) — בלי שמות ובלי טלפונים.
import { privateAttendanceStats, ideasAIRequest } from "./lib/privacy.mjs";
import { firestore, loadAll, heartbeat, reportMissingKey } from "./lib/firebase.mjs";
import { analyze, addDays, israelToday, onlyHeldTrainings } from "./lib/analysis.mjs";
import { gemini } from "./lib/gemini.mjs";
import { tellOwner } from "./lib/owner.mjs";

const db = firestore();
// Gemini כשיש מפתח (חינמי, קיים ב-GitHub); אחרת Claude. כמו בסוכן הפרסום — מספיק אחד מהם.
// ANTHROPIC_API_KEY לא מוגדר ב-GitHub, ולכן בלי Gemini הסוכן נכשל כל ראשון.
// בלי אף מפתח נכשלים בקול (ריצה אדומה + הודעה לשולה) ולא "מצליחים" בשקט
if (!process.env.GEMINI_API_KEY && !process.env.ANTHROPIC_API_KEY) {
  console.error("ideas did not run: no GEMINI_API_KEY or ANTHROPIC_API_KEY (Settings → Secrets and variables → Actions)");
  await tellOwner(db, { agent: "ideas", text: "💡 סוכן הרעיונות לא רץ: חסר מפתח (GEMINI_API_KEY או ANTHROPIC_API_KEY) ב-GitHub" }).catch((e) => console.error(e.message));
  await reportMissingKey(db, "ideas", "GEMINI_API_KEY|ANTHROPIC_API_KEY").catch((e) => console.error(e.message));
  process.exit(1);
}
// Gemini קודם; אם נחסם (403 תקרת הוצאה, 429) ויש ANTHROPIC_API_KEY — Claude, במקום ריצה אדומה כל ראשון
const ask = async (request) => {
  if (!process.env.GEMINI_API_KEY) return (await import("./lib/claude.mjs")).ask(request);
  try {
    return await gemini(request);
  } catch (e) {
    if (!process.env.ANTHROPIC_API_KEY) throw e;
    console.error(`gemini failed (${e.message}), falling back to Claude`);
    return (await import("./lib/claude.mjs")).ask(request);
  }
};
const today = israelToday();
const [players, groups, rawAttendance, cancellations] = await Promise.all([
  loadAll(db, "players"),
  loadAll(db, "groups"),
  loadAll(db, "attendance", (c) => c.where("date", ">=", addDays(today, -91))),
  loadAll(db, "cancellations", (c) => c.where("date", ">=", addDays(today, -91))),
]);
// חג / אימון שבוטל לא נספר — לא באחוזי הנוכחות ולא בסיכון הנשירה
const attendance = onlyHeldTrainings(rawAttendance, cancellations, today);

const report = analyze({ players, groups, attendance, cancellations, today });
const context={activePlayers:players.filter(p=>p.isActive&&!p.deleted).length,risk:report.summary};
const stats=privateAttendanceStats(attendance,context);
const text=await ask(ideasAIRequest(attendance,context));
await db.collection("agentReports").doc("ideas").set({ date: today, createdAt: new Date().toISOString(), text, stats });
await tellOwner(db, {
  agent: "ideas",
  text: `💡 3 רעיונות לשבוע:\n${text}`,
  templateParam: "3 רעיונות חדשים לשבוע מחכים לך",
});
await heartbeat(db, "ideas");
