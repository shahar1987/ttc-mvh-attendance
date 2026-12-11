// פתיחת קבוצה עם רשימת שחקנים וביטולי אימונים, מתוך הסוד IMPORT_GROUP_JSON (הריפו ציבורי: שמות וטלפונים לא עוברים בקוד או ביומן).
// נכתב למחנה האימונים חנוכה 2026 (שלום, 5.12). בטוח להריץ שוב: קבוצה לפי שם, שחקן לפי שם בקבוצה, ביטול לפי מזהה קבוע.
// IMPORT_GROUP_JSON = { group: {name, days, startTime, endTime, location, coachNames, isActive}, players: [{name, phone}],
//                       cancellations: [{groupId, dates: ["YYYY-MM-DD"], reason, note}] }  — ביטול רק ביום שהקבוצה באמת מתאמנת בו
//   FIREBASE_SERVICE_ACCOUNT=... IMPORT_GROUP_JSON=... node scripts/import_group.mjs   (אחרי `cd agents && npm ci`)
import { createRequire } from "node:module";
import { firestore, loadAll } from "../agents/lib/firebase.mjs";
import { normalizePhone, israelToday } from "../agents/lib/analysis.mjs";

const { FieldValue } = createRequire(new URL("../agents/package.json", import.meta.url))("firebase-admin/firestore");

const spec = JSON.parse(process.env.IMPORT_GROUP_JSON || "null");
if (!spec?.group?.name || !Array.isArray(spec.players)) throw new Error("missing or invalid IMPORT_GROUP_JSON");
if (spec.players.length > 40) throw new Error("refusing more than 40 players in one run");

const db = firestore();
const [groups, players, users] = await Promise.all([loadAll(db, "groups"), loadAll(db, "players"), loadAll(db, "users")]);
const today = israelToday();
const g = spec.group;

let group = groups.find((x) => !x.deleted && (x.name || "").trim() === g.name.trim());
if (!group) {
  const coachIds = users.filter((u) => (g.coachNames || []).some((n) => (u.name || "").includes(n))).map((u) => u.id);
  const doc = {
    name: g.name.trim(), location: g.location || "", days: g.days || [], startTime: g.startTime || "", endTime: g.endTime || "",
    coachIds, coachId: coachIds[0] || "", coachNames: coachIds.map((id) => users.find((u) => u.id === id).name),
    isAdultGroup: false, isActive: g.isActive !== false, createdDate: today,
  };
  const ref = await db.collection("groups").add(doc);
  group = { id: ref.id, ...doc };
  console.log(`group created, ${coachIds.length} coach(es) linked`);
} else console.log("group already exists");

let added = 0;
for (const p of spec.players) {
  const name = String(p.name || "").trim();
  if (!name || players.some((x) => x.groupId === group.id && !x.deleted && (x.name || "").trim() === name)) continue;
  await db.collection("players").add({
    name, groupId: group.id, parentName: p.parentName || "", parentPhone: p.phone ? normalizePhone(p.phone) : "",
    joinDate: today, endDate: null, isActive: true,
    welcomeSentAt: new Date().toISOString(), // כבר ילדי מועדון: בלי "ברוכים הבאים"
  });
  added++;
}

let cancelled = 0, skipped = 0;
for (const c of spec.cancellations || []) {
  const grp = groups.find((x) => x.id === c.groupId);
  for (const date of c.dates || []) {
    const dow = new Date(date + "T12:00:00Z").getUTCDay();
    if (!grp || grp.deleted || !(grp.days || []).includes(dow)) { skipped++; continue; }
    await db.collection("cancellations").doc(`${date}_${grp.id}`).set({
      date, groupId: grp.id, reason: c.reason || "חג", note: c.note || "", cancelledBy: "import_group", createdAt: FieldValue.serverTimestamp(),
    });
    cancelled++;
  }
}
console.log(`import group: ${added} players added, ${cancelled} trainings cancelled, ${skipped} cancellation dates skipped (no training that day)`);
