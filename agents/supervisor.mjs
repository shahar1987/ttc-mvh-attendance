// 🛡️ המפקח — כל שעה בודק שכל שאר הסוכנים עובדים ושהכל מאובטח:
//   • כל סוכן רץ בזמן (סימני החיים ב-agentReports/health)
//   • בוט הוואטסאפ עונה, ואין לו שגיאות חדשות
//   • הטוקן של וואטסאפ תקף ודירוג האיכות של המספר לא אדום
//   • לא נכנסו לריפו הציבורי טלפונים או מפתחות
// מדווח לשולה רק כשמצב משתנה: בעיה חדשה, או שהכל חזר לתקין. שקט כשהכל בסדר.
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { firestore, heartbeat } from "./lib/firebase.mjs";
import { israelToday } from "./lib/analysis.mjs";
import { tellOwner } from "./lib/owner.mjs";
import { scheduleProblems } from "./lib/schedule.mjs";

const db = firestore();
const reports = db.collection("agentReports");
const health = (await reports.doc("health").get()).data() || {};
const bot = (await reports.doc("bot").get()).data() || {};
const problems = [];
const hoursAgo = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 3600000 : Infinity);

// 1. כל סוכן רץ בזמן (וגם שגיאות במשימות המתוזמנות של הבוט) — lib/schedule.mjs
problems.push(...scheduleProblems(health, bot));

// 2. הבוט
const waReady = process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID;
if (bot.workerUrl) {
  try {
    const res = await fetch(`${bot.workerUrl}/health`);
    const j = await res.json();
    if (!res.ok || !j.ok) problems.push(`בוט הוואטסאפ לא תקין: ${(j.missing || []).join(", ") || res.status}`);
    // 2026-10-25: הגיבוי היה בקוד אבל בלי מפתח ב-worker — שולה נפלה כשגוגל חסם. מתריעים לפני הנפילה הבאה
    if (j.claudeFallback === false) problems.push("הגיבוי ל-Claude כבוי: חסר ANTHROPIC_API_KEY בסודות של GitHub — כשגוגל יחסום את Gemini שולה לא תענה");
  } catch (e) {
    problems.push("בוט הוואטסאפ לא עונה");
  }
} else if (waReady) {
  problems.push("בוט הוואטסאפ עוד לא הועלה (להריץ את Agents setup)");
}
if (bot.lastError && hoursAgo(bot.lastError.at) < 1.2) problems.push(`שגיאה בבוט: ${String(bot.lastError.message).slice(0, 120)}`);

// 3. וואטסאפ
if (waReady) {
  const res = await fetch(
    `https://graph.facebook.com/v24.0/${process.env.WHATSAPP_PHONE_ID}?fields=quality_rating,verified_name`,
    { headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` } },
  );
  const j = await res.json().catch(() => ({}));
  if (!res.ok) problems.push(`הטוקן של וואטסאפ לא עובד (${j.error?.message || res.status})`);
  else if (j.quality_rating === "RED") problems.push("דירוג האיכות של מספר המועדון בוואטסאפ ירד לאדום — יותר מדי אנשים חוסמים");
}

// 3ב. שולח ההודעות מהמספר של הבעלים (wa-sender, מכשיר מקושר): 3.12 שולה שלחה אותו לבדוק בטלפון, כי אף אחד לא בדק.
//     שתי ריצות אחרונות שנכשלו = כנראה נותק. המצב נשמר ב-bot.waSender ושולה עונה ממנו.
if (process.env.WA_SENDER_TOKEN) {
  const r = await fetch("https://api.github.com/repos/shahar1987/wa-sender/actions/runs?per_page=10&status=completed", {
    headers: { authorization: `Bearer ${process.env.WA_SENDER_TOKEN}`, accept: "application/vnd.github+json", "user-agent": "ttc-supervisor" },
  }).catch(() => null);
  // 11.12: כשהבדיקה עצמה לא עבדה המפקח היה ממשיך בשקט, ואף אחד לא ידע שהשולח לא נבדק.
  // טוקן שלא עובד (401/403/404) = המפקח עיוור לשולח עד שמתקנים, ולכן זו בעיה. תקלת רשת רגעית — רק ביומן
  if (r && [401, 403, 404].includes(r.status)) problems.push(`אי אפשר לבדוק את שולח ההודעות (wa-sender): הטוקן WA_SENDER_TOKEN לא עובד (${r.status})`);
  else if (!r?.ok) console.log(`::warning title=supervisor::wa-sender check skipped (${r?.status || "network"})`);
  const runs = r?.ok ? ((await r.json()).workflow_runs || []).filter((x) => x.conclusion !== "cancelled") : null;
  if (runs?.length) {
    const lastOk = runs.find((x) => x.conclusion === "success")?.updated_at || bot.waSender?.lastOk || null;
    const down = runs.slice(0, 2).length === 2 && runs.slice(0, 2).every((x) => x.conclusion === "failure");
    if (down) problems.push("שולח ההודעות מהמספר שלך (wa-sender) נכשל פעמיים ברצף — כנראה התנתק ממכשירים מקושרים וצריך לחבר מחדש");
    await reports.doc("bot").set({ waSender: { ok: !down, checkedAt: new Date().toISOString(), lastOk } }, { merge: true });
  }
}

// 4. אבטחה: טלפונים או מפתחות חדשים בריפו הציבורי
const grep = (re, exclude = "") => {
  try {
    return execSync(`git grep -n -I -E '${re}' -- . ${exclude}`, { encoding: "utf8", maxBuffer: 1 << 26, cwd: fileURLToPath(new URL("..", import.meta.url)) })
      .split("\n")
      .filter(Boolean);
  } catch (e) {
    if (e.status === 1 && !e.stdout) return []; // git grep מחזיר 1 כשאין התאמות
    problems.push("סריקת האבטחה של הריפו לא רצה (git grep נכשל) — אין לדעת אם נכנסו טלפונים או מפתחות");
    return [];
  }
};
const PLACEHOLDER = /05[0-9]-?1234567|972501234567|05000000|9725X/;
// קבצי בדיקה משתמשים במספרים מומצאים בלבד, ולכן לא נסרקים לטלפונים
const phones = grep("(^|[^0-9])(05[0-9]-?[0-9]{3}-?[0-9]{4}|9725[0-9]{8})([^0-9]|$)", "':!.claude/' ':!*.test.mjs' ':!rules-tests/'").filter((l) => !PLACEHOLDER.test(l));
const secrets = grep("sk-ant-[A-Za-z0-9_-]{10}|(^|[^A-Za-z0-9+/])EAA[A-Za-z0-9]{40}|-----BEGIN ([A-Z]+ )?PRIVATE KEY-{5}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50,}"); // {5} ולא חמישה מקפים — כדי שהשורה הזו לא תתפוס את עצמה. התחילית מדלגת על EAA באמצע base64 (אייקונים)
const fingerprint = (lines) => lines.map((l) => createHash("sha256").update(l.replace(/^[^:]+:\d+:/, "")).digest("hex").slice(0, 16));
const sec = (await reports.doc("security").get()).data();
const phoneFp = fingerprint(phones);
if (!sec) {
  // ריצה ראשונה: מה שכבר בריפו הוא נקודת הבסיס; מתריעים רק על חדש
  await reports.doc("security").set({ phoneBaseline: phoneFp, at: new Date().toISOString() });
} else {
  const base = new Set(sec.phoneBaseline || []);
  const fresh = phoneFp.filter((f) => !base.has(f)).length;
  if (fresh) problems.push(`נכנסו לריפו הציבורי ${fresh} מספרי טלפון חדשים`);
}
if (secrets.length) problems.push(`נמצא מפתח סודי בקוד הציבורי (${secrets.length} מקומות) — צריך להחליף אותו מיד`);

// דיווח רק כשהמצב משתנה
const key = problems.join("|");
const sup = health.supervisor || {};
console.log(`problems: ${problems.length}`);
if (key !== (sup.key || "")) {
  if (problems.length) {
    await tellOwner(db, {
      agent: "supervisor",
      text: ["🛡️ המפקח מצא בעיות:", ...problems.map((p) => `• ${p}`)].join("\n"),
      templateParam: problems[0],
    });
  } else if (sup.key) {
    await tellOwner(db, { agent: "supervisor", text: "✅ המפקח: כל הסוכנים חזרו לעבוד כרגיל.", templateParam: "כל הסוכנים חזרו לעבוד כרגיל" });
  }
}
// בוט למטה = גם ההתראה בוואטסאפ לא תצא (היא עוברת דרכו). לכן הריצה נכשלת, ו-GitHub שולח לבעלים מייל על ריצה שנכשלה.
if (problems.some((p) => p.startsWith("בוט הוואטסאפ"))) {
  console.error("::error::בוט הוואטסאפ (שולה) לא עונה — ההתראה בוואטסאפ לא תגיע, לכן הריצה נכשלת כדי שיישלח מייל");
  process.exitCode = 1;
}
// cronErrorAt — כדי שבריצה הבאה אפשר יהיה לזהות שגיאת cron חוזרת (lib/schedule.mjs)
await heartbeat(db, "supervisor", { key, problems, day: israelToday(), cronErrorAt: bot.lastCronError?.at || null });
