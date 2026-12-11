import { test } from "node:test";
import assert from "node:assert/strict";
import { weeklySummary, previewField } from "./lib/weekly.mjs";

// שישי 30.10.2026; השבוע = ראשון 25.10 עד היום
const today = "2026-10-30";
const groups = [
  { id: "a", name: "קבוצה א", days: [0, 4] }, // ראשון+חמישי
  { id: "b", name: "קבוצה ב", days: [1] }, // שני
];
const players = [
  { id: "p1", name: "שחקן 1", groupId: "a", isActive: true, parentPhone: "0521234567" },
  { id: "p2", name: "שחקן 2", groupId: "a", isActive: true, parentPhone: "", notPaying: true },
  { id: "q1", name: "שחקן 3", groupId: "b", isActive: true, parentPhone: "0527654321" },
  { id: "t", name: "ניסיון", groupId: "a", isActive: true, trial: true },
];
const A = (date, groupId, playerId, status) => ({ date, groupId, playerId, status, msgSentAt: "x" });
// חודש קודם: קבוצה א מלאה; השבוע ראשון רק חצי, וחמישי לא סומן. קבוצה ב: שני סומן.
const att = [];
for (const d of ["2026-10-04", "2026-10-08", "2026-10-11", "2026-10-15", "2026-10-18", "2026-10-22"])
  att.push(A(d, "a", "p1", "Present"), A(d, "a", "p2", "Present"));
att.push(A("2026-10-25", "a", "p1", "Present"), A("2026-10-25", "a", "p2", "Absent"));
att.push(A("2026-10-26", "b", "q1", "Present"), A("2026-10-19", "b", "q1", "Present"));

test("weekly summary: what to fix and how to improve", () => {
  const { text, counts } = weeklySummary({ players, groups, attendance: att, cancellations: [], today });
  assert.match(text, /קבוצה א: 50% \(↓50\)/);
  assert.match(text, /קבוצה ב: 100%/);
  assert.match(text, /לא סומנה בהם נוכחות: קבוצה א \(חמישי\)/);
  assert.match(text, /בלי טלפון תקין באפליקציה: שחקן 2/);
  assert.match(text, /1 מסומנים כלא משלמים/);
  assert.match(text, /📉 קבוצה א: 50% השבוע מול 100%/);
  assert.doesNotMatch(text, /ניסיון/);
  assert.equal(counts.unmarked, 1);
});

test("weekly summary: a cancelled training is not 'unmarked'", () => {
  const { counts } = weeklySummary({ players, groups, attendance: att, cancellations: [{ date: "2026-10-29", groupId: "a" }], today });
  assert.equal(counts.unmarked, 0);
});

test("weekly summary: nothing to fix", () => {
  const ok = players.filter((p) => p.id === "q1");
  const { text } = weeklySummary({ players: ok, groups: [groups[1]], attendance: att.filter((a) => a.groupId === "b"), cancellations: [], today });
  assert.match(text, /הכל מסודר השבוע/);
});

import { coachMessages } from "./lib/weekly.mjs";
test("coach messages: only the coach's own group, readable and one-line", () => {
  const g2 = [{ ...groups[0], coachId: "c1" }, { ...groups[1], coachId: "c2" }];
  const users = [
    { id: "c1", name: "מדריך א", phone: "0521111111" },
    { id: "c2", name: "מדריך ב", phone: "0521112222" },
    { id: "c3", name: "בלי קבוצה", phone: "0500000003" },
    { id: "adm", name: "מנהל", role: "admin", phone: "0500000004" },
  ];
  g2[1].coachIds = ["adm"];
  const msgs = coachMessages({ players, groups: g2, users, attendance: att, cancellations: [], today, quiet: ["c2"] });
  assert.deepEqual(msgs.map((m) => m.uid), ["c1"]); // c2 quiet, c3 no group, admin skipped
  const m = msgs[0];
  assert.equal(m.phone, "972521111111");
  assert.match(m.text, /\*קבוצה א — נוכחות השבוע 50%\*/);
  assert.match(m.text, /לא מולאה נוכחות: יום חמישי/);
  assert.match(m.text, /חסר טלפון: שחקן 2/);
  assert.match(m.text, /לא סומנו ימי אימון: שחקן 1, שחקן 2/);
  assert.doesNotMatch(m.text, /שחקן 3|ניסיון/);
  assert.doesNotMatch(m.param, /\n/);
  const ok = coachMessages({ players: [], groups: g2, users, attendance: [], cancellations: [{ date: "2026-10-25", groupId: "a" }, { date: "2026-10-29", groupId: "a" }], today });
  assert.match(ok.find((x) => x.uid === "c1").text, /הכל מסודר/);
});

import { weeklyHealth } from "./lib/weekly.mjs";
test("weekly health: finds what would stop a coach getting the message", () => {
  const now = new Date("2026-10-30T12:00:00Z");
  const g = [
    { id: "a", name: "א", coachId: "c1" },
    { id: "b", name: "ב" },
    { id: "c", name: "ג", coachIds: ["c2", "c3"] },
    { id: "d", name: "ד", coachId: "adm" },
  ];
  const users = [
    { id: "c1", name: "מדריך 1", phone: "0521234567" },
    { id: "c2", name: "מדריך 2", phone: "" },
    { id: "c3", name: "מדריך 3", phone: "0527654321" },
    { id: "adm", name: "מנהל", role: "admin" },
  ];
  const bot = {
    lastCronError: { at: "2026-10-30T11:30:00Z", message: "boom" },
    outboxQueue: [{ at: "2026-10-30T09:00:00Z" }, { at: "2026-10-30T11:55:00Z" }],
    failLog: [{ who: "מדריך 1", at: "2026-10-28T10:00:00Z" }, { who: "x", at: "2026-10-01T10:00:00Z" }],
  };
  const h = weeklyHealth({ groups: g, users, quiet: ["c3"], bot, now });
  assert.deepEqual(h.problems, [
    "לקבוצה ב לא משויך מדריך באפליקציה",
    "למדריך מדריך 2 (ג) אין טלפון תקין באפליקציה",
    "השרת של שולה נכשל בשעה האחרונה: boom",
    "1 הודעות תקועות בתור יותר משעה — השרת של שולה לא מוציא אותן",
    "1 הודעות לא נמסרו בשבוע האחרון (מדריך 1)",
  ]);
  assert.deepEqual(h.notes, ["מדריך 3 מושתק — לא יקבל הודעות", "ד: רק אתה מדריך — הנתונים שלה בסיכום שלך"]);
  assert.deepEqual(weeklyHealth({ groups: [g[0]], users, bot: {}, now }), { problems: [], notes: [] });
  assert.deepEqual(weeklyHealth({ groups: [g[0]], users, quiet: ["c1"], bot: {}, now }).problems, ["לקבוצה א אין מדריך פעיל שמקבל הודעות — לשייך מדריך באפליקציה"]);
});

import { weeklyChanges } from "./lib/weekly.mjs";
test("weekly changes: fixed, new and changed per coach", () => {
  const prev = { c1: { name: "דני", facts: ["א: חסר טלפון: x, y", "א: לא מולאה נוכחות: יום שני"] }, c2: { name: "רון", facts: [] } };
  const now = { c1: { name: "דני", facts: ["א: חסר טלפון: x"] }, c2: { name: "רון", facts: ["ב: הרבה חיסורים: z (3 היעדרויות ברצף)"] } };
  assert.deepEqual(weeklyChanges(prev, now), [
    "✅ דני סידר: א: לא מולאה נוכחות",
    "🔄 השתנה אצל דני: א: חסר טלפון: x",
    "🆕 חדש אצל רון: ב: הרבה חיסורים: z (3 היעדרויות ברצף)",
  ]);
  assert.deepEqual(weeklyChanges(now, now), []);
});

test("coach messages: shows whether a player with many absences was contacted", () => {
  const g = [{ id: "a", name: "קבוצה א", days: [0, 4], coachId: "c1" }];
  const users = [{ id: "c1", name: "מדריך", phone: "0521234567" }];
  const ps = [
    { id: "x", name: "שחקן x", groupId: "a", isActive: true, parentPhone: "0527654321", trainingDays: [0] },
    { id: "y", name: "שחקן y", groupId: "a", isActive: true, parentPhone: "0521112222", trainingDays: [0] },
  ];
  const att2 = [];
  for (const d of ["2026-10-15", "2026-10-18", "2026-10-22", "2026-10-25", "2026-10-29"]) {
    att2.push({ date: d, groupId: "a", playerId: "x", status: "Absent", ...(d === "2026-10-25" ? { msgSentAt: "t" } : {}) });
    att2.push({ date: d, groupId: "a", playerId: "y", status: "Absent" });
    att2.push({ date: d, groupId: "a", playerId: "z", status: "Present" });
  }
  const [m] = coachMessages({ players: [...ps, { id: "z", name: "z", groupId: "a", isActive: true, parentPhone: "0500000001", trainingDays: [0] }], groups: g, users, attendance: att2, cancellations: [], today });
  assert.match(m.text, /שחקן x \(\d+ היעדרויות ברצף, נוצר קשר ✓\)/);
  assert.match(m.text, /שחקן y \(\d+ היעדרויות ברצף, עוד לא נוצר קשר\)/);
});

// ⏳ אישור מסירה (11.12): הודעה שיוצאת אחרי 50 דקות היא לא תקלה כל עוד התור זז
import { waitDelivery } from "./lib/weekly.mjs";
const fakeClock = (queueAt) => {
  let t = 0;
  return { now: () => t, sleep: async (ms) => void (t += ms), read: async () => queueAt(t / 60_000) };
};
test("waitDelivery: כל ההודעות יצאו — לא תקלה", async () => {
  const ids = new Set(["a", "b", "c"]);
  const all = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const c = fakeClock((m) => all.slice(Math.min(3, Math.floor(m / 15))));
  const r = await waitDelivery({ ids, ...c });
  assert.deepEqual(r, { sent: 3, left: 0, errored: 0, stalled: false });
});
test("waitDelivery: התור זז לאט ונשארה אחת בתקרה — לא תקלה", async () => {
  const ids = new Set(["a", "b", "c"]);
  const all = [{ id: "a" }, { id: "b" }, { id: "c" }];
  // ריצה של ה-worker החמיצה: יוצאות ב-15, 30, 60
  const c = fakeClock((m) => all.slice((m >= 15) + (m >= 30) + (m >= 60)));
  const r = await waitDelivery({ ids, ...c });
  assert.equal(r.left, 1);
  assert.equal(r.stalled, false);
});
test("waitDelivery: התור לא זז 35 דקות — תקלה", async () => {
  const ids = new Set(["a", "b"]);
  const c = fakeClock(() => [{ id: "a" }, { id: "b" }, { id: "other" }]);
  const r = await waitDelivery({ ids, ...c });
  assert.equal(r.sent, 0);
  assert.equal(r.stalled, true);
});
test("waitDelivery: שליחה שנכשלה (attempts) — תקלה מיד", async () => {
  const ids = new Set(["a"]);
  const c = fakeClock((m) => [{ id: "a", attempts: m >= 15 ? 1 : 0 }]);
  const r = await waitDelivery({ ids, ...c });
  assert.equal(r.errored, 1);
  assert.equal(r.stalled, true);
});

test("weekly preview: never overwrites today's real report", () => {
  const today = "2026-12-11";
  assert.equal(previewField({ date: today, status: "ok" }, today), "weeklyPreview");
  assert.equal(previewField({ date: today, status: "pending" }, today), "weeklyPreview");
  assert.equal(previewField({ date: today, status: "failed" }, today), "weeklyPreview");
  assert.equal(previewField({ date: today, status: "preview" }, today), "weeklyReport");
  assert.equal(previewField({ date: "2026-12-04", status: "ok" }, today), "weeklyReport");
  assert.equal(previewField(undefined, today), "weeklyReport");
});
