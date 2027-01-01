// 🤖 שליחה אוטומטית מהמספר של שלום (28.10, שלום: "מישהו לא יגיע לאימון, שולחים לו הודעה להורים... שלא תהיה תלויה בי").
// שלום בחר (5.11): הודעה אחרי שתי היעדרויות ברצף (הנוסח של "שני האימונים האחרונים"), וברוך הבא למצטרף חדש.
// 24.11 שלום: "אני רוצה שמי שלא מגיע יקבל הודעת וואטסאפ" — כל היעדרות מקבלת הודעה אחת: השנייה ברצף בנוסח "שני האימונים",
// כל השאר בנוסח "לא ראינו היום". רק בשליחה האוטומטית; במסכי המאמנים נשאר מה שהוחלט ב-5.11.
// השליחה עצמה ב-shahar1987/wa-sender (מכשיר מקושר למספר שלו). הקוד כאן מחבר בין השניים, בלי סוכן AI בדרך
// (3.11: סוכן שמשגר את השליחה נעצר אצל מנגנון הבטיחות שלו כשאין אישור באותה ריצה, אז לפעמים יצא ולפעמים לא):
//   run                                 — ב-agents.yml: Firestore ← plan ← wa-sender ← יומן ← סימון באפליקציה ← דיווח לשלום.
//   plan <backupDir> [today] [sentLog]  — מגיבוי: מה לשלוח (JSON ל-stdout). לבדיקה ידנית בסנדבוקס.
//   mark                                — ב-Actions (autosend-mark.yml): MARKS=מפתחות שנשלחו → מסמן באפליקציה,
//                                         בדיוק כמו כשמאמן שולח (msgSentAt / alertHandledDate), כדי שלא יציקו למאמנים.
// הריפו ציבורי: mark מדפיס רק מספרים, והמפתחות הם מזהים בלבד.
import { readFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { analyze, addDays, israelToday, hebrewDay, isAdultGroup, isValidPhone, normalizePhone, onlyHeldTrainings, withoutSilentGroups, skipAbsenceMsg, whenText } from "./lib/analysis.mjs";
import { absenceTemplate, renderTemplate, CLUB } from "./templates.mjs";
import { knownGender, playerGender } from "./lib/gender.mjs";

export const CUTOFF = "2026-10-28"; // לא שולחים על מה שקרה לפני שהאוטומציה הופעלה
export const TRIAL_FROM = "2026-11-26"; // 26.11 שלום: הודעה למי שבא לאימון ניסיון. לא שולחים למי שכבר היה בניסיון לפני כן
export const SINGLE_FROM = "2026-11-24"; // הודעה על היעדרות אחת: רק מהיום שזה הופעל מחדש, בלי לשלוח על היעדרויות ישנות
const SINGLE_DAYS = 2; // נוכחות שסומנה באיחור (עד יומיים) עדיין מקבלת הודעה
const KEY = /^(absence|repeat|welcome|trial):\d{4}-\d{2}-\d{2}:[A-Za-z0-9]{1,40}:[A-Za-z0-9_]{1,40}$/;

import { localDate, workingDay, allowedDay, requireDay } from "./lib/weekend-guard.mjs";
const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
function daysText(days) {
  const d = [...new Set(days || [])].filter((x) => x >= 0 && x <= 6).sort().map((x) => DAYS[x]);
  return d.length ? `בימי ${d.length > 1 ? d.slice(0, -1).join(", ") + " ו" + d.at(-1) : d[0]}` : "";
}

export function welcomeText(p, g) {
  // השם נכתב ע"י מאמן ונשלח מהמספר של הבעלים: בלי קישורים וכתובות מייל בטקסט
  const plain = (s) => String(s || "").replace(/\S*(:\/\/|www\.|@)\S*/gi, "").replace(/\s+/g, " ").trim();
  const name = plain(p.name), first = name.split(/\s+/)[0];
  const parent = plain(p.parentName).split(/\s+/)[0];
  const gender = knownGender(p);
  const when = [daysText(g.days), g.startTime && `ב-${g.startTime}`].filter(Boolean).join(" ");
  const sched = when ? `האימונים ${when}.\n` : "";
  const end = `כל שאלה, אפשר לכתוב לי כאן.\nנתראה באימון!\nשלום, ${CLUB}`;
  return isAdultGroup(g)
    ? `היי ${first}, ברוכים הבאים למועדון! 🏓\nשמחים שהצטרפת לקבוצת ${plain(g.name)}, והשולחן כבר מחכה לך.\n${sched}${end}`
    : `היי${parent ? " " + parent : ""}, איזה כיף! 🏓\n${gender ? `שמחים ש${name} ${gender === "f" ? "הצטרפה" : "הצטרף"} לקבוצת ${plain(g.name)}, והשולחן כבר מחכה ${gender === "f" ? "לה" : "לו"}` : `שמחים לקבל את ${name} לקבוצת ${plain(g.name)}, והשולחן כבר מחכה`}.\n${sched}${end}`;
}

// 26.11 שלום אישר את הנוסח. נשלח פעם אחת, בערב של היום שבו נכנס למערכת כ"באימון ניסיון".
// אין שם הורה באפליקציה, אז להורה בלי שם. נכנס בלילה ונשלח רק למחרת: בלי "היום".
export function trialText(p, g, sameDay = true) {
  const first = (p.name || "").trim().split(/\s+/)[0];
  const day = sameDay ? " היום" : "";
  const end = `שאלות על הימים, השעות או ההרשמה? אני כאן בוואטסאפ.\nשלום\n${CLUB} ע"ש רוני גלבוע`;
  if (isAdultGroup(g)) return `היי ${first} 🏓\nשמח שהגעת${day} לאימון ניסיון!\nמקווה שנהנית. נתראה באימון הבא!\n${end}`;
  const gender = knownGender(p);
  const enjoyed = gender ? `ש${first} ${gender === "f" ? "נהנתה" : "נהנה"}` : "שנהניתם";
  return `היי 🏓\nשמחים שהגעתם${day} לאימון ניסיון!\nמקווים ${enjoyed}. נתראה באימון הבא!\n${end}`;
}

// 13.12 (בדיקת אבטחה): שמות שמאמן כותב (ילד, הורה, קבוצה) נכנסים להודעות שיוצאות מהמספר של שלום.
// כל הודעה עוברת כאן לפני השליחה: בלי קישורים, כתובות מייל או דומיינים, גם אם הוכנסו לשם הקבוצה. ירידות שורה נשמרות.
const LINKISH = /\S*(?::\/\/|www\.|@)\S*|\S+\.(?:com|net|org|io|me|ly|app|link|site|xyz|info|co(?:\.il)?|il)(?:\/\S*)?(?=\s|$)/gi;
export const noLinks = (s) => String(s || "").replace(LINKISH, "").replace(/[ \t]{2,}/g, " ").replace(/ +\n/g, "\n").trim();

const rows = (o) => Object.entries(o || {}).map(([id, v]) => ({ id, ...v }));

// data: {players, groups, attendance, cancellations} כמערכים. sent: מפתחות שכבר יצאו (יומן wa-sender).
export function plan(data, today, sent = new Set()) {
  const share = phoneSharing(data.players, data.attendance);
  data = withoutSilentGroups(data);
  const { players, groups } = data;
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const messages = [], noPhone = [];
  // 24.11 שלום: מי שקיבל הודעה על שני אימונים נפרדים ועדיין לא חזר — לא שולחים לו שוב, ומעדכנים את שלום (פעם אחת).
  // אין לנו דרך לדעת אם ענה בוואטסאפ, אז "לא עונה" = לא הגיע מאז. חוזר לאימון — הספירה מתאפסת.
  const lastCame = new Map();
  for (const a of onlyHeldTrainings(data.attendance, data.cancellations, addDays(today, 1)))
    if (a.status === "Present" && a.date <= today && !(lastCame.get(a.playerId) >= a.date)) lastCame.set(a.playerId, a.date);
  const msgsSince = (pid) => [...sent].filter((k) => { const [kind, date, , id] = k.split(":"); return id === pid && (kind === "absence" || kind === "repeat") && date > (lastCame.get(pid) || "") && !sent.has(`blocked:${k}`); }); // חסומה = לא יצאה, לא נספרת
  const stopped = [], stopKeys = [];
  const add = (key, phone, text, who) => {
    if (sent.has(key)) return;
    const [kind, , , pid] = key.split(":");
    if (kind === "absence" || kind === "repeat") {
      const prior = msgsSince(pid);
      if (prior.length >= 2) {
        const sk = `stop:${prior.map((k) => k.split(":")[1]).sort().at(-1)}:${pid}`;
        if (!sent.has(sk) && !stopKeys.includes(sk)) { stopKeys.push(sk); stopped.push(who); }
        return;
      }
    }
    if (!phone) return noPhone.push(who);
    messages.push({ key, to: phone, text: noLinks(text), who });
  };
  // analyze לא סופר את היום בשתי היעדרויות (באפליקציה האימון עוד רץ); השליחה בערב, אז היום כבר נספר: כך ההודעה יוצאת באותו ערב, ומי שחזר היום לא מקבל
  const covered = new Set();
  // 13.12: מה שיוצא על היעדרות — לפי השחקן עצמו. אותו אדם שסומן "הגיע" ברשומה אחרת באותו יום: לא שולחים.
  // טלפון של אדם אחר (שני שחקנים באותה קבוצה עם אותו מספר): נוסח בגוף שלישי עם שם השחקן, לא "לא הגעת".
  const absenceMsg = (it) => {
    if (share.cameAs(it.playerId, it.date)) return;
    const others = share.others(it.playerId);
    const t = absenceTemplate(others.length ? { ...it, adult: false, genderKnown: false } : it);
    add(`${it.kind}:${it.date}:${it.groupId}:${it.playerId}`, it.phone, renderTemplate(t.name, t.params), share.who(it.playerId, it.playerName));
  };
  for (const it of analyze({ ...data, today: addDays(today, 1) }).pending) {
    if (it.date < CUTOFF) continue;
    if (sent.has(`repeat:${it.dates[1]}:${it.groupId}:${it.playerId}`)) continue; // השלישית ברצף: כבר נשלחה על שתיים, הודעה הבאה אחרי עוד שתיים
    absenceMsg(it);
    covered.add(`${it.date}:${it.groupId}:${it.playerId}`);
  }
  for (const it of singleAbsences(data, today)) {
    if (covered.has(`${it.date}:${it.groupId}:${it.playerId}`)) continue; // השנייה ברצף כבר קיבלה את הנוסח של שני האימונים
    if (sent.has(`repeat:${it.date}:${it.groupId}:${it.playerId}`)) continue;
    absenceMsg({ ...it, kind: "absence" });
  }
  const forPhone = (p, g) => (share.others(p.id).length ? { ...g, isAdultGroup: false } : g); // טלפון של מישהו אחר: לא פונים לשחקן בגוף שני
  for (const p of players) {
    const g = groupById.get(p.groupId);
    if (!g || g.deleted || !p.isActive || p.deleted || p.trial || p.welcomeSentAt) continue; // בניסיון: ברוך הבא רק כשעובר לקבוצה (שלום, 8.11)
    const since = p.registeredAt || p.joinDate; // מי שיצא מניסיון: מהיום שעבר לקבוצה, גם אם התחיל לפני CUTOFF
    if (!since || since < CUTOFF || since > today) continue;
    add(`welcome:${since}:${g.id}:${p.id}`, isValidPhone(p.parentPhone) ? normalizePhone(p.parentPhone) : "", welcomeText(p, forPhone(p, g)), share.who(p.id, (p.name || "").trim()));
  }
  for (const p of players) {
    const g = groupById.get(p.groupId), since = p.joinDate;
    if (!g || g.deleted || !p.isActive || p.deleted || !p.trial || p.trialMsgSentAt) continue;
    if (!since || since < TRIAL_FROM || since < addDays(today, -1) || since > today) continue; // רק מי שנכנס היום או אתמול בלילה
    add(`trial:${since}:${g.id}:${p.id}`, isValidPhone(p.parentPhone) ? normalizePhone(p.parentPhone) : "", trialText(p, forPhone(p, g), since === today), share.who(p.id, (p.name || "").trim()));
  }
  return { today, messages, noPhone, stopped, stopKeys };
}

// 13.12 שלום: "סימנתי שהוא הגיע לאימון היום, ושלחת לו הודעה שהוא לא היה". שחקן שני נוסף לאותה קבוצה עם הטלפון של הראשון,
// סומן "לא הגיע", וההודעה "שלום <השני>, ראינו שלא הגעת" יצאה לטלפון של הראשון, שהגיע. אותו אדם = אותו טלפון ואותו שם (בכל סדר מילים,
// כמו "כהן נועם" ו"נועם כהן" במחנה ובקבוצה). שם אחר על אותו טלפון = אדם אחר (אחים, הורה וילד).
const nameKey = (s) => String(s || "").replace(/[׳״'"`]/g, "").trim().split(/\s+/).filter(Boolean).sort().join(" ");
export function phoneSharing(players = [], attendance = []) {
  const byPhone = new Map(), byId = new Map();
  for (const p of players) {
    if (!p.isActive || p.deleted || !isValidPhone(p.parentPhone)) continue;
    const ph = normalizePhone(p.parentPhone), rec = { id: p.id, name: (p.name || "").trim(), key: nameKey(p.name), ph };
    byId.set(p.id, rec);
    byPhone.set(ph, [...(byPhone.get(ph) || []), rec]);
  }
  const came = new Set(attendance.filter((a) => a.status === "Present").map((a) => `${a.playerId}:${a.date}`));
  const others = (id) => {
    const me = byId.get(id);
    if (!me || !me.key) return [];
    return [...new Set((byPhone.get(me.ph) || []).filter((r) => r.key && r.key !== me.key).map((r) => r.name))];
  };
  return {
    others,
    // אותו אדם ברשומה אחרת (קבוצה נוספת, מחנה) סומן "הגיע" באותו יום
    cameAs: (id, date) => {
      const me = byId.get(id);
      return !!me && !!me.key && (byPhone.get(me.ph) || []).some((r) => r.id !== id && r.key === me.key && came.has(`${r.id}:${date}`));
    },
    who: (id, name) => { const o = others(id); return o.length ? `${name} (טלפון משותף עם ${o.join(", ")})` : name; },
  };
}

// היעדרות אחת שעוד לא קיבלה הודעה: אימון שהתקיים (מישהו סומן "הגיע", לא בוטל), לא מוצדקת, המאמן לא שלח כבר,
// השחקן פעיל ולא בניסיון, ולא יום שהוא בכלל לא מתאמן בו (skipAbsenceMsg, כמו באפליקציה)
export function singleAbsences({ players, groups, attendance, cancellations }, today) {
  const att = onlyHeldTrainings(attendance, cancellations, addDays(today, 1)).filter((a) => !a.excused);
  const pById = new Map(players.map((p) => [p.id, p])), gById = new Map(groups.map((g) => [g.id, g]));
  const from = [SINGLE_FROM, addDays(today, -SINGLE_DAYS)].sort().at(-1);
  const out = [];
  for (const a of att) {
    if (a.status !== "Absent" || a.msgSentAt || !a.groupId || !a.date || a.date < from || a.date > today) continue;
    const p = pById.get(a.playerId), g = gById.get(a.groupId);
    if (!p || !p.isActive || p.deleted || p.trial || !g || g.deleted) continue;
    if (att.some((x) => x.playerId === p.id && x.date === a.date && x.status === "Present")) continue; // הגיע לקבוצה אחרת באותו יום
    if (p.alertHandledDate && p.alertHandledDate >= a.date) continue;
    if (skipAbsenceMsg(p, a.groupId, att, a.date)) continue;
    out.push({
      kind: "absence", date: a.date, playerId: p.id, playerName: (p.name || "").trim(), groupId: g.id, groupName: g.name || "",
      adult: isAdultGroup(g), gender: playerGender(p), genderKnown: !!knownGender(p),
      phone: isValidPhone(p.parentPhone) ? normalizePhone(p.parentPhone) : "", whenText: whenText(a.date, today),
    });
  }
  return out;
}

export function parseMarks(raw) {
  const keys = String(raw || "").split(",").map((s) => s.trim()).filter(Boolean);
  const bad = keys.filter((k) => !KEY.test(k));
  if (bad.length) throw new Error(`${bad.length} מפתחות לא תקינים`);
  return keys.map((k) => { const [kind, date, groupId, playerId] = k.split(":"); return { kind, date, groupId, playerId }; });
}

// כמו markHandled ב-worker/src/tools.js: "נשלח" רק על רשומה קיימת שעדיין Absent, ו-alertHandledDate רק קדימה
async function mark(db, m, now) {
  const pref = db.collection("players").doc(m.playerId);
  if (m.kind === "trial") return pref.set({ trialMsgSentAt: now }, { merge: true }).then(() => "ok");
  if (m.kind === "welcome") return pref.set({ welcomeSentAt: now }, { merge: true }).then(() => "ok");
  if (m.kind === "absence") {
    const aref = db.collection("attendance").doc(`${m.date}_${m.groupId}_${m.playerId}`);
    const ok = await db.runTransaction(async (tx) => {
      const a = await tx.get(aref);
      if (!a.exists || a.data().status !== "Absent") return false;
      tx.update(aref, { msgSentAt: now, msgSentBy: "auto-send" });
      return true;
    });
    if (!ok) return "skipped";
  }
  await db.runTransaction(async (tx) => {
    const p = await tx.get(pref);
    const cur = p.exists && p.data().alertHandledDate;
    if (p.exists && !(cur && cur >= m.date)) tx.update(pref, { alertHandledDate: m.date });
  });
  return "ok";
}

export const LIMIT = 25; // יותר מזה ביום אחד = כנראה נוכחות נשמרה לא נכון, אז מחכים לשלום
const KIND = { absence: "לא הגיע/ה", repeat: "שתי היעדרויות", welcome: "ברוך הבא", trial: "אימון ניסיון" };

// חלוקה להודעות עד 3000 תווים, בגבול של פריט
export function chunks(items, max = 3000) {
  const out = [];
  for (const it of items) {
    if (out.length && out.at(-1).length + it.length + 2 <= max) out[out.length - 1] += `\n\n${it}`;
    else out.push(it);
  }
  return out;
}

// io: send(messages) → {sent:[keys], failed:[{key,reason}]}, log(keys), mark(keys), tell(text), hold().
// נזרק מ-send = לא ידוע מה יצא (אין תוצאה מהשולח) אם err.unknown; אחרת שום דבר לא יצא.
export async function deliver({ today, messages, noPhone = [], noPhoneTold, requested, held, stopped = [], stopKeys = [] }, io) {
  // The caller validates runtime before connecting; optional send mutation gate rechecks at dispatch.
  if (stopped.length) {
    await io.tell(`🔕 קיבלו כבר שתי הודעות על שני אימונים נפרדים ועדיין לא חזרו, אז לא נשלחה להם הודעה נוספת: ${stopped.join(", ")}. כדאי לדבר איתם ישירות.`);
    await io.log(stopKeys);
  }
  if (noPhone.length && !noPhoneTold) {
    await io.tell(`📇 אין טלפון באפליקציה ל: ${noPhone.join(", ")}. אפשר לכתוב לשולה: הטלפון של <שם> ואת המספר`);
    await io.log([`nophone:${today}`]);
  }
  if (!messages.length) {
    if (requested) await io.tell("אין כרגע הודעות שמחכות לשליחה");
    return { ok: true, sent: 0 };
  }
  if (messages.length > LIMIT && !(requested && held === today)) {
    if (held !== today) {
      await io.hold();
      await io.tell(`⚠️ ${messages.length} הודעות מחכות, יותר מהרגיל, ולא נשלחו. אולי נוכחות נשמרה לא נכון. אם הכל תקין, תכתוב לשולה: שלחי את ההודעות`);
    }
    return { ok: true, sent: 0, held: true };
  }
  if (held === today && !requested) return { ok: true, sent: 0, held: true }; // מחכה להחלטה שלו
  let res;
  try {
    res = await io.send(messages);
  } catch (e) {
    if (e.unknown) await io.hold(); // אולי יצא: לא שולחים שוב בלי החלטה שלו
    await io.tell(`⚠️ ההודעות להורים לא יצאו: ${e.message}`);
    return { ok: false, sent: 0, note: e.message };
  }
  const byKey = new Map(messages.map((m) => [m.key, m]));
  const notes = [];
  // 25.11 שלום: "להפסיק לשלוח לו הודעות למספר הזה" — הרשימה אצל השולח (ריפו פרטי). הודעה שנחסמה שם נכנסת ליומן כדי שלא תנוסה שוב,
  // לא מסומנת באפליקציה כ"נשלח" ולא מדווחת ככישלון.
  const blocked = res.blocked || [];
  if (blocked.length) await io.log(blocked.flatMap((k) => [k, `blocked:${k}`]));
  if (!res.sent.length && !res.failed.length && blocked.length) return { ok: true, sent: 0 };
  if (res.sent.length) {
    await io.log(res.sent); // קודם היומן: הוא מה שמונע שליחה כפולה גם אם הסימון נופל
    await io.mark(res.sent).catch(() => notes.push("⚠️ לא סומן באפליקציה"));
  }
  const items = res.sent.map((k) => `${byKey.get(k)?.who} (${KIND[k.split(":")[0]]}):\n${byKey.get(k)?.text}`);
  const failed = res.failed.map((f) => `לא יצא: ${byKey.get(f.key)?.who} — ${f.reason}`);
  for (const t of chunks([`נשלחו ${res.sent.length} הודעות:`, ...items, ...failed, ...notes])) await io.tell(t);
  return { ok: !failed.length, sent: res.sent.length, note: failed[0] };
}

const WA_API = "https://api.github.com/repos/shahar1987/wa-sender";
export function waSender(token, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), approvedDay = localDate().day) {
  const api = (path, init = {}) => fetch(`${WA_API}/${path}`, { ...init, headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "ttc-autosend", "content-type": "application/json" } });
  const read = async (path) => {
    const r = await api(`contents/${path}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`wa-sender ${path}: ${r.status}`);
    const j = await r.json();
    return { sha: j.sha, json: JSON.parse(Buffer.from(j.content, "base64").toString("utf8")) };
  };
  return {
    log: async () => (await read("pending/auto-log.json"))?.json || [],
    async append(keys) {
      const at = new Date().toISOString();
      for (let i = 0; ; i++) {
        const cur = await read("pending/auto-log.json");
        const content = Buffer.from(JSON.stringify([...(cur?.json || []), ...keys.map((key) => ({ key, at }))], null, 1)).toString("base64");
        const r = await api("contents/pending/auto-log.json", { method: "PUT", body: JSON.stringify({ message: `autosend: ${keys.length} ביומן`, content, sha: cur?.sha }) });
        if (r.ok) return;
        if (i >= 2) throw new Error(`יומן wa-sender: ${r.status}`);
      }
    },
    async send(messages) {
      requireDay(approvedDay);
      const id = randomUUID();
      const list = messages.map(({ key, to, text }) => ({ key, to, text }));
      const r = await api("actions/workflows/wa.yml/dispatches", { method: "POST", body: JSON.stringify({ ref: "main", inputs: { mode: "batch", messages: JSON.stringify(list), result: id, business_date: approvedDay } }) });
      if (r.status !== 204) throw new Error(`הפעלת השולח נכשלה (${r.status})`);
      let readErr = null; // 11.12: קריאה שנכשלה הייתה נבלעת, ואחרי 35 דקות נשאר רק "לא החזיר תוצאה" בלי הסיבה
      for (let i = 0; i < 210; i++) { // עד 35 דקות: התור של wa משותף, ובין הודעות יש הפרש אקראי של 20-60 שניות
        await sleep(10000);
        const res = (await read("pending/last-result.json").then((r) => ((readErr = null), r), (e) => ((readErr = e), null)))?.json;
        if (res?.id === id) {
          if (res.error && !res.sent?.length) throw new Error(res.error);
          return res;
        }
      }
      throw Object.assign(new Error(`השולח לא החזיר תוצאה תוך 35 דקות${readErr ? ` (קריאת התוצאה נכשלה: ${readErr.message})` : ""}`), { unknown: true });
    },
  };
}

const israelHour = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "numeric", hourCycle: "h23" }).format(new Date()));

async function run() {
  const requested = process.env.AUTOSEND_REQUESTED === "1";
  const approvedDay = localDate().day;
  if (!workingDay() || (requested && !allowedDay(process.env.AUTOSEND_APPROVED_DAY))) return console.log("autosend: weekend or missing fresh manual approval; no send");
  if (!requested && (israelHour() < 20 || israelHour() > 22)) return console.log("autosend: outside the evening window");
  if (requested && (israelHour() < 8 || israelHour() > 22)) return console.log("autosend: no messages to parents at night, even on request"); // הרצה חוזרת אוטומטית לא תשלח ב-4 בבוקר
  const [{ firestore, loadAll }, { tellOwner }] = await Promise.all([import("./lib/firebase.mjs"), import("./lib/owner.mjs")]);
  const db = firestore(), botRef = db.collection("agentReports").doc("bot");
  const tell = (text) => tellOwner(db, { agent: "autosend", text });
  const finish = async (ok, note = "") => {
    if (!requested) return;
    const open = await db.collection("agentReports").where("tap", "==", "הודעות עכשיו").get();
    for (const d of open.docs) if (d.data().inboxStatus === "waiting") await d.ref.set({ inboxStatus: ok ? "done" : "failed", note, doneAt: new Date().toISOString() }, { merge: true });
  };
  const stamp = new Date().toISOString();
  const locked = await db.runTransaction(async (tx) => { // ריצה מתוזמנת ובקשה מיידית לא שולחות במקביל
    const at = (await tx.get(botRef)).data()?.autosendLock;
    if (at && Date.now() - Date.parse(at) < 40 * 60 * 1000) return true;
    tx.set(botRef, { autosendLock: stamp }, { merge: true });
    return false;
  });
  if (locked) return console.log("autosend: another run is active");
  try {
    if (!process.env.WA_SENDER_TOKEN) throw new Error("חסר הסוד WA_SENDER_TOKEN בגיטהאב");
    const wa = waSender(process.env.WA_SENDER_TOKEN, undefined, approvedDay);
    const today = israelToday();
    const [players, groups, attendance, cancellations, log, bot] = await Promise.all([...["players", "groups", "attendance", "cancellations"].map((n) => loadAll(db, n)), wa.log(), botRef.get()]);
    const sent = new Set(log.map((x) => x.key));
    const p = plan({ players, groups, attendance, cancellations }, today, sent);
    const res = await deliver({ ...p, noPhoneTold: sent.has(`nophone:${today}`), requested, held: bot.data()?.autosendHeld }, {
      send: wa.send, log: wa.append, tell,
      hold: () => botRef.set({ autosendHeld: today }, { merge: true }),
      mark: async (keys) => { const now = new Date().toISOString(); for (const m of parseMarks(keys.filter((k) => KEY.test(k)).join(","))) await mark(db, m, now); }, // מפתח פגום אחד לא עוצר את סימון השאר
    });
    console.log(`::notice title=autosend::${res.sent} נשלחו${res.held ? ", מחכה לשלום" : ""}`); // רק מספרים: הריפו ציבורי
    await finish(res.ok, res.note);
  } catch (e) {
    // 11.12: גם כשההודעה לשלום על הכישלון עצמה נכשלת — משאירים סימן ביומן (בלי תוכן, הריפו ציבורי)
    await tell(`⚠️ ההודעות להורים לא יצאו: ${e.message}`).catch((x) => console.log(`::warning title=autosend::ההודעה לשלום על הכישלון לא נשלחה (${x.code || x.name})`));
    await finish(false, e.message).catch((x) => console.log(`::warning title=autosend::סימון הבקשה ככישלון נכשל (${x.code || x.name})`));
    throw e;
  } finally {
    await botRef.set({ autosendLock: null }, { merge: true });
  }
}

async function main() {
  const [cmd, dir, todayArg, sentLog] = process.argv.slice(2);
  if (cmd === "plan") {
    const load = (n) => rows(JSON.parse(readFileSync(`${dir}/${n}.json`, "utf8")));
    const sent = new Set(sentLog && existsSync(sentLog) ? JSON.parse(readFileSync(sentLog, "utf8")).map((x) => x.key) : []);
    const data = { players: load("players"), groups: load("groups"), attendance: load("attendance"), cancellations: load("cancellations") };
    console.log(JSON.stringify(plan(data, todayArg || israelToday(), sent), null, 1));
  } else if (cmd === "run") {
    await run();
  } else if (cmd === "mark") {
    const marks = parseMarks(process.env.MARKS);
    const { firestore } = await import("./lib/firebase.mjs");
    const db = firestore(), now = new Date().toISOString();
    const res = { ok: 0, skipped: 0 };
    for (const m of marks) res[await mark(db, m, now)]++;
    console.log(`::notice title=סומן::${res.ok} סומנו, ${res.skipped} דולגו (סומנו בינתיים כנוכח או לא קיימים)`);
  } else throw new Error("usage: autosend.mjs run | plan <dir> [today] [sentLog] | mark");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
