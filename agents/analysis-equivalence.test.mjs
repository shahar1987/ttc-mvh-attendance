// שקילות מול האפליקציה: הפונקציות absenceAlerts / lastTwoAbsences נשלפות
// כמו שהן מ-part-a.js (מקור האמת לפי CLAUDE.md) ורצות על אותם נתונים כמו analyze של הסוכן.
// אם מישהו ישנה את האפליקציה בלי לשנות את agents/lib/analysis.mjs (או להפך) — הבדיקה הזו תיכשל.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { analyze, addDays } from "./lib/analysis.mjs";

const APP = new URL("../part-a.js", import.meta.url);

// שולף את גוף הפונקציה לפי ספירת סוגריים מסולסלים
function extract(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} not found in part-a.js`);
  let i = src.indexOf("{", start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) break;
  }
  return src.slice(start, i + 1);
}

function appFunctions(today) {
  const src = readFileSync(APP, "utf8");
  const code = ["onlyHeldTrainings", "skipAbsenceMsg", "lastTwoAbsences", "absenceAlerts"].map((n) => extract(src, n)).join("\n");
  // E() באפליקציה מחזיר את התאריך של היום; groupCoachLabel לא משנה את הרשימה
  return new Function("E", "groupCoachLabel", `${code}\nreturn { onlyHeldTrainings, absenceAlerts };`)(() => today, () => null);
}

const today = "2026-09-30";
const d = (n) => addDays(today, -n);
const groups = [{ id: "g1", name: "ילדים א" }, { id: "g2", name: "מבוגרים" }, { id: "g3", name: "נבחרת" }];
const P = (id, extra = {}) => ({ id, name: `שחקן ${id}`, groupId: "g1", isActive: true, parentPhone: "050-1234567", ...extra });
const A = (playerId, date, status, extra = {}) => ({ playerId, date, status, groupId: "g1", ...extra });

const players = [
  P("single"),
  P("twoInARow", { joinDate: d(5) }),
  P("repeat3"), // שלוש היעדרויות: התראה על שתיים, השלישית בודדת
  P("handled", { alertHandledDate: d(3) }),
  P("handledOld", { alertHandledDate: d(9) }),
  P("moved", { groupId: "g2", joinDate: d(3) }), // עבר קבוצה — ההיעדרות נשארת בקבוצה הישנה
  P("sameDay"), // נוכח ונעדר באותו יום בשתי קבוצות
  P("inactive", { isActive: false }),
  P("deleted", { deleted: true }),
  P("sent"),
  P("todayAbs", { joinDate: d(2) }), // חדש — בלי joinDate הוא "כמעט לא מגיע" מול שאר הנתונים
  P("todayPlusOld"), // היום + אתמול: היום לא נספר בהתראה
  P("old"), // מחוץ לחלון השבוע
  P("presentLast"),
  P("anchor", { isActive: false }), // מישהו הגיע ב-d(5), כדי שהיום הזה ייחשב אימון שהתקיים
];
const attendance0 = [
  A("single", d(1), "Absent"), A("single", d(4), "Present"),
  A("twoInARow", d(1), "Absent"), A("twoInARow", d(3), "Absent"), A("twoInARow", d(5), "Present"),
  A("repeat3", d(1), "Absent"), A("repeat3", d(3), "Absent"), A("repeat3", d(5), "Absent"),
  A("handled", d(1), "Absent"), A("handled", d(3), "Absent"),
  A("handledOld", d(2), "Absent"), A("handledOld", d(4), "Absent"), A("handledOld", d(6), "Present"),
  A("moved", d(2), "Absent", { groupId: "g1" }), A("moved", d(1), "Present", { groupId: "g2" }),
  A("sameDay", d(2), "Absent"), A("sameDay", d(2), "Present", { groupId: "g3" }), A("sameDay", d(4), "Absent"),
  A("inactive", d(1), "Absent"), A("deleted", d(1), "Absent"),
  A("sent", d(1), "Absent", { msgSentAt: "x" }),
  A("todayAbs", today, "Absent"), A("todayAbs", d(2), "Present"),
  A("todayPlusOld", today, "Absent"), A("todayPlusOld", d(1), "Absent"), A("todayPlusOld", d(3), "Present"),
  A("old", d(8), "Absent"), A("old", d(10), "Present"),
  A("anchor", d(5), "Present"),
  A("presentLast", d(1), "Present"), A("presentLast", d(3), "Absent"), A("presentLast", d(5), "Absent"),
];

test("agent pending list == app (absenceAlerts)", { skip: !existsSync(APP) && "part-a.js not found" }, () => {
  const app = appFunctions(today);
  // באפליקציה ההתראות רצות על statAtt, שכבר עבר onlyHeldTrainings
  const attendance = app.onlyHeldTrainings(attendance0);
  const appRepeat = app.absenceAlerts(players, groups, attendance, null).map((x) => `repeat:${x.dates[0]}:${x.player.id}:${x.dates.join(",")}`);
  const agent = analyze({ players, groups, attendance: attendance0, today }).pending.map((x) => `repeat:${x.date}:${x.playerId}:${x.dates.join(",")}`);
  assert.deepEqual([...agent].sort(), [...appRepeat].sort());
  assert.ok(agent.includes(`repeat:${d(1)}:twoInARow:${d(1)},${d(3)}`), "the fixture has a repeat");
});

// הכללים המשותפים שהועתקו מ-part-a.js לסוכנים: אותה תשובה על אותם קלטים
function appHelpers() {
  const src = readFileSync(APP, "utf8");
  const list = (name) => {
    const start = src.indexOf(`var ${name} = [`);
    assert.ok(start >= 0, `${name} not found in part-a.js`);
    return src.slice(start, src.indexOf("];", start) + 2);
  };
  const names = ["normalizePhone", "isValidPhone", "isAdultGroup", "guessGender", "playerGender", "skipAbsenceMsg"];
  const code = [list("maleNameExceptions"), list("femaleNameHints"), ...names.map((n) => extract(src, n))].join("\n");
  return new Function(`${code}\nreturn { ${names.join(", ")} };`)();
}

test("shared rules == app (phone, adult group, gender, skip message)", { skip: !existsSync(APP) && "part-a.js not found" }, async () => {
  const app = appHelpers();
  const agent = { ...(await import("./lib/analysis.mjs")), ...(await import("./lib/gender.mjs")) };
  const phones = ["050-1234567", "00972501234567", "501234567", "04-8123456", "1234", "", null, "972-050-1234567"];
  for (const v of phones) {
    assert.equal(agent.normalizePhone(v), app.normalizePhone(v), `normalizePhone(${v})`);
    assert.equal(agent.isValidPhone(v), app.isValidPhone(v), `isValidPhone(${v})`);
  }
  const groupsIn = [null, { name: "מבוגרים מתקדמים" }, { name: "ילדים א" }, { name: "סגל" }, { name: "ילדים", isAdultGroup: true }, { name: "בוגרים", isAdultGroup: false }];
  for (const g of groupsIn) assert.equal(agent.isAdultGroup(g), app.isAdultGroup(g), `isAdultGroup(${JSON.stringify(g)})`);
  const namesIn = ["נועה כהן", "משה לוי", "דניאל", "יעל", "אריה", "שירה", "עומר", "", "  רות  בן דוד"];
  for (const n of namesIn) {
    assert.equal(agent.guessGender(n), app.guessGender(n), `guessGender(${n})`);
    assert.equal(agent.playerGender({ name: n }), app.playerGender({ name: n }), `playerGender(${n})`);
  }
  assert.equal(agent.playerGender({ name: "יעל", gender: "m" }), app.playerGender({ name: "יעל", gender: "m" }));
  const att = [A("p1", d(1), "Present", { groupId: "g2" }), A("p2", d(1), "Absent"), A("p3", d(1), "Absent", { excused: true })];
  for (const [p, g] of [[P("p1"), "g1"], [P("p2"), "g1"], [P("p3"), "g1"], [P("p4", { groupId: "g2" }), "g1"]])
    assert.equal(agent.skipAbsenceMsg(p, g, att, d(1)), app.skipAbsenceMsg(p, g, att, d(1)), `skipAbsenceMsg(${p.id})`);
});
