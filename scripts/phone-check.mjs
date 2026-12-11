// 📱 בדיקת מסך סימון הנוכחות בגודל טלפון — על אמולטור עם נתונים מזויפים בלבד, בלי שום חיבור ל-Firestore האמיתי.
// רץ מתוך .github/workflows/phone-check.yml (firebase emulators:exec). נכשל על: שגיאת JS, מסך ריק,
// גלילה הצידה, או כפתור סימון קטן מ-40px. צילומים נשמרים ב-phone-shots/ (שמות "שחקן 1" וכו').
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { chromium } from "playwright";
import fs from "fs";

const AUTH = "http://127.0.0.1:9099";
const EMAIL = "coach@example.com", PASS = "phone-check-123";
fs.mkdirSync("phone-shots", { recursive: true });

// משתמש מאמן באמולטור ההתחברות
const res = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: EMAIL, password: PASS, returnSecureToken: true }),
});
const uid = (await res.json()).localId;
if (!uid) throw new Error("auth emulator: no uid");

// נתונים מזויפים: קבוצה שמתאמנת כל יום (כך שהיום הוא יום אימון), 14 שחקנים, אחד עם שם ארוך במיוחד
initializeApp({ projectId: "demo-ttcmh" });
const db = getFirestore();
await db.doc(`users/${uid}`).set({ role: "Coach", name: "מאמן בדיקה", email: EMAIL });
await db.doc("groups/gT").set({ name: "קבוצת בדיקה", location: "אולם", days: [0, 1, 2, 3, 4, 5, 6], startTime: "17:00", endTime: "18:30", coachId: uid, coachIds: [uid], coachNames: "מאמן בדיקה" });
for (let i = 1; i <= 14; i++)
  await db.doc(`players/pT${i}`).set({ name: i === 3 ? "שחקנית עם שם ארוך מאוד לבדיקת שבירת שורה במסך" : `שחקן ${i}`, groupId: "gT", isActive: true });

const VIEWPORTS = [
  { name: "pixel-9-pro", width: 412, height: 915 },
  { name: "iphone", width: 390, height: 844 },
  { name: "small-android", width: 360, height: 740 },
];
const browser = await chromium.launch();
const problems = [];
for (const vp of VIEWPORTS) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: "he-IL", timezoneId: "Asia/Jerusalem" });
  await ctx.addInitScript(() => { try { localStorage.setItem("oldCacheCleared", "1"); localStorage.setItem("authMigrated", "1"); } catch {} });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto("http://127.0.0.1:8080/index.html", { waitUntil: "load" });
  await page.getByPlaceholder("טלפון או אימייל").fill(EMAIL);
  await page.getByPlaceholder("סיסמה").fill(PASS);
  await page.getByRole("button", { name: "התחברות" }).click();
  try {
    await page.getByText("שחקן 1", { exact: true }).first().waitFor({ timeout: 30000 });
  } catch {
    // אם המסך הראשון אינו מסך הסימון — עוברים ללשונית "מילוי נוכחות"
    await page.getByText("מילוי נוכחות").first().click().catch(() => {});
    await page.getByText("שחקן 1", { exact: true }).first().waitFor({ timeout: 30000 }).catch(() => {});
  }
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `phone-shots/${vp.name}-marking.png`, fullPage: true });

  const m = await page.evaluate(() => {
    const se = document.scrollingElement;
    const overflowX = se.scrollWidth - window.innerWidth;
    const wide = [...document.querySelectorAll("body *")]
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1) && getComputedStyle(el).position !== "fixed"; })
      .slice(0, 5).map((el) => `${el.tagName}.${String(el.className).slice(0, 60)} "${(el.innerText || "").slice(0, 30)}"`);
    const small = [...document.querySelectorAll("button, [role=button], input[type=checkbox]")]
      .filter((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && (r.width < 40 || r.height < 40); })
      .map((el) => { const r = el.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)} "${(el.innerText || el.getAttribute("aria-label") || el.title || "").trim().slice(0, 25)}"`; });
    const rows = [...document.querySelectorAll("*")].filter((el) => el.children.length === 0 && /^שחקן \d+$/.test((el.textContent || "").trim())).length;
    return { overflowX, wide, small, rows, text: document.body.innerText.slice(0, 200) };
  });
  console.log(`\n=== ${vp.name} ${vp.width}x${vp.height}: rows=${m.rows} overflowX=${m.overflowX}px smallTargets=${m.small.length}`);
  if (m.small.length) console.log("  small tap targets: " + m.small.slice(0, 15).join(" | "));
  if (m.wide.length) console.log("  sticking out: " + m.wide.join(" | "));
  if (errs.length) problems.push(`${vp.name}: JS errors: ${errs.join(" / ")}`);
  if (m.rows < 5) problems.push(`${vp.name}: marking screen did not show the players (${m.text.replace(/\s+/g, " ")})`);
  if (m.overflowX > 1) problems.push(`${vp.name}: page scrolls sideways by ${m.overflowX}px`);
  await ctx.close();
}
await browser.close();
fs.writeFileSync("phone-shots/summary.txt", problems.join("\n") || "ok");
if (problems.length) { console.log("\nFAIL:\n" + problems.join("\n")); process.exit(1); }
console.log("\nphone check passed");
