// 📊 הסיכום השבועי לשולה — שישי ב-08:00: נוכחות השבוע, מה חסר לסדר ואיך להשתפר.
// קריאה בלבד מ-Firestore; לא שולח שום דבר להורים. ביומן (ציבורי) מודפסים רק מספרים.
import { firestore, loadAll, heartbeat } from "./lib/firebase.mjs";
import { addDays, israelToday } from "./lib/analysis.mjs";
import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { weeklySummary, coachMessages, weeklyHealth, weeklyChanges, waitDelivery, previewField } from "./lib/weekly.mjs";
import { reportHere } from "./lib/owner.mjs";
import { waConfig, sendTemplate } from "./lib/whatsapp.mjs";

import { workingDay, localDate, requireDay } from "./lib/weekend-guard.mjs";
const db = firestore();
const today = israelToday();
const approvedDay = localDate().day;
const preview = process.env.WEEKLY_PREVIEW === "1" || !workingDay();
const last = (await db.collection("agentReports").doc("weekly").get()).data() || {};
// פעם אחת ביום, מי שלא יפעיל: ה-cron של GitHub ב-08:00 וה-worker ב-09:30 (13.12: אם ה-cron הגיע בזמן, הסיכום יצא פעמיים).
// הרצה ידנית מכוונת — WEEKLY_FORCE=1
if (!preview && last.date === today && process.env.WEEKLY_FORCE !== "1") {
  console.log("weekly: already ran today");
  process.exit(0);
}
// 13 שבועות — מספיק לסכנת נשירה (12 שבועות) ולהשוואה לחודש שלפני
const from = addDays(today, -91);
const [players, groups, attendance, cancellations, users, quiet, bot] = await Promise.all([
  loadAll(db, "players"),
  loadAll(db, "groups"),
  loadAll(db, "attendance", (c) => c.where("date", ">=", from)),
  loadAll(db, "cancellations", (c) => c.where("date", ">=", from)),
  loadAll(db, "users"),
  db.collection("agentReports").doc("coaches").get().then((s) => s.data()?.quiet || []),
  db.collection("agentReports").doc("bot").get().then((s) => s.data() || {}),
]);
const health = weeklyHealth({ groups, users, quiet, bot });

const { text: summary, counts } = weeklySummary({ players, groups, attendance, cancellations, today });
// הודעה לכל מדריך על הקבוצה שלו. נכנסת לתור של ה-worker, שמוציא אחת אחרי השנייה ומעדכן את הבעלים כשהמדריך קרא (watchReads)
const coaches = coachMessages({ players, groups, users, attendance, cancellations, today, quiet });
const at = new Date().toISOString();
const items = coaches.map((c) => ({ id: randomUUID(), from: "weekly-coach", key: "weekly-coach", at, to: c.phone, who: c.name, uid: c.uid, text: c.text, template: "club_message", templateParam: c.param }));
// preview: ההודעות למדריכים מגיעות רק לבעלים (בדיווח ב-Claude Duet), לבדיקה, ואף מדריך לא מקבל כלום
const previews = preview ? coaches.map((c) => `👀 תצוגה מקדימה — כך ${c.name} יקבל:\n\n${c.text}`) : [];
// שליחה ישירה מ-GitHub כשיש סודות וואטסאפ — לא תלויה בשרת של שולה (30.10: תור ארוך תקע את השרת). מזהה ההודעה
// נרשם ב-bot.readWatch, וכך ה-worker עדיין מעדכן את הבעלים "קרא". בלי סודות — דרך התור, כמו קודם.
const wa = waConfig(process.env);
const direct = { sent: [], failed: [] };
if (!preview && items.length && wa) {
  const watch = {};
  for (const c of coaches) {
    try {
      requireDay(approvedDay);
      const wamid = await sendTemplate(wa, c.phone, "club_message", [c.param], "he", c.name);
      if (wamid) watch[wamid] = { who: c.name, what: "הסיכום השבועי", at: new Date().toISOString() };
      direct.sent.push(c.name);
    } catch (e) {
      direct.failed.push(`${c.name} (${String(e.message).replace(/\d{7,}/g, "#").slice(0, 120)})`);
    }
  }
  if (Object.keys(watch).length) await db.collection("agentReports").doc("bot").set({ readWatch: watch }, { merge: true });
  console.log(`::notice::weekly direct sent=${direct.sent.length} failed=${direct.failed.length}`);
} else if (!preview && items.length) { requireDay(approvedDay); await db.collection("agentReports").doc("bot").set({ outboxQueue: FieldValue.arrayUnion(...items) }, { merge: true }); }
// מה השתנה מול השבוע שעבר (בפעם הראשונה אין עם מה להשוות)
const nowFacts = Object.fromEntries(coaches.map((c) => [c.uid, { name: c.name, facts: c.facts }]));
const changes = last.coachFacts ? weeklyChanges(last.coachFacts, nowFacts) : [];
const changed = changes.length ? `\n\n🔄 מה השתנה אצל המדריכים מהשבוע שעבר:\n${changes.map((x) => `• ${x}`).join("\n")}` : "";
const check = health.problems.length || health.notes.length ? `\n\n🩺 בדיקת המערכת:\n${[...health.problems.map((x) => `❗ ${x}`), ...health.notes.map((x) => `• ${x}`)].join("\n")}` : "\n\n🩺 בדיקת המערכת: הכל תקין";
const text = (preview ? `${summary}\n\n👀 זו תצוגה מקדימה — לא נשלח כלום למדריכים.` : coaches.length ? `${summary}\n\n📨 נשלח סיכום שבועי ל-${coaches.length} מדריכים: ${coaches.map((c) => c.name).join(", ")}. אישור מסירה יגיע כאן כשכל ההודעות יצאו.` : summary) + changed + check;
console.log(`::notice::weekly coaches=${coaches.length} problems=${health.problems.length} notes=${health.notes.length} preview=${preview}`);
console.log(`weekly: ${JSON.stringify(counts)}, coaches queued: ${items.length}`);
// הרשומה הזו היא של שליחה אמיתית בלבד: תצוגה מקדימה לא כותבת אותה, כדי שלא תסמן "כבר רץ היום" ולא תדרוס את הסיכום שנשלח
if (!preview) await db.collection("agentReports").doc("weekly").set({ date: today, createdAt: new Date().toISOString(), text, counts, coachFacts: nowFacts }, { merge: true });
// 11.12 (שלום: "להעביר לכאן"): הדיווחים לבעלים לא נשלחים יותר בוואטסאפ — נשמרים ומגיעים ל-Claude Duet (reportHere).
// ההודעות למדריכים ממשיכות לצאת בוואטסאפ כרגיל.
const run = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null;
// תצוגה מקדימה לא דורסת דיווח של שליחה אמיתית מאותו יום (previewField)
const field = preview ? previewField(bot.weeklyReport, today) : "weeklyReport";
const report = (status, delivery, note = "") => reportHere(db, { field, date: today, status, text: [text, ...previews, note].filter(Boolean).join("\n\n"), delivery, run });
const queued = !preview && items.length && !wa;
await report(preview ? "preview" : queued ? "pending" : "ok", queued ? { sent: 0, left: items.length } : null);

// אישור מסירה: ה-worker מוציא את התור כל רבע שעה (הודעה אחת למדריך בכל ריצה). מחכים כל עוד התור מתקדם (waitDelivery), ומודיעים לבעלים בכל מקרה —
// "נשלח" או "לא יצא", כדי שלא יהיה ניחוש.
if (!preview && items.length && wa) {
  const note = direct.failed.length ? `❗ הסיכום השבועי למדריכים: נשלח ל-${direct.sent.length}. לא נשלח ל: ${direct.failed.join(", ")}` : `✅ הסיכום השבועי נשלח ישירות לכל ${direct.sent.length} המדריכים: ${direct.sent.join(", ")}.`;
  await report(direct.failed.length ? "failed" : "ok", { sent: direct.sent.length, left: direct.failed.length }, note);
} else if (!preview && items.length) {
  const ids = new Set(items.map((x) => x.id));
  const read = async () => (await db.collection("agentReports").doc("bot").get()).data()?.outboxQueue || [];
  const { sent, left, errored, stalled } = await waitDelivery({ ids, read });
  console.log(`::notice::weekly delivery sent=${sent} left=${left} errored=${errored} stalled=${stalled}`);
  const note = !left
    ? `✅ הסיכום השבועי נשלח לכל ${sent} המדריכים.`
    : stalled
      ? `❗ הסיכום השבועי למדריכים: ${sent} יצאו, ${left} לא יצאו${errored ? " — השליחה נכשלה, השרת ינסה שוב" : " — התור לא זז יותר מחצי שעה"}. אבדוק את זה.`
      : `⏳ הסיכום השבועי למדריכים: ${sent} יצאו, ${left} עוד בתור ויוצאות ברבע השעה הקרוב (הודעה אחת בכל רבע שעה).`;
  // תקלה במסירה לא מכשילה את הריצה: הדיווח (status failed) מגיע ל-Claude Duet כהתראה דחופה, בלי "נכשל ב-GitHub" בוואטסאפ
  await report(stalled ? "failed" : left ? "pending" : "ok", { sent, left }, note);
}
await heartbeat(db, "weekly");
