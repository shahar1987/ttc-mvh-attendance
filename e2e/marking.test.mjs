// בדיקה אוטומטית של מסך סימון הנוכחות, בדפדפן בגודל טלפון, מול אמולטור מקומי עם נתוני תרגול.
// לא נוגעת בפרויקט האמיתי: האפליקציה מתחברת לאמולטור רק ב-127.0.0.1 עם ?emulator (part-a.js).
// התרחיש: מאמן נכנס, רואה את הקבוצה שלו, מסמן שחקן אחד "לא הגיע", שומר —
// ובמאגר נשמרו בדיוק שלוש רשומות לפי חוזה השמירה (date_groupId_playerId, Present/Absent).
import { chromium } from 'playwright';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const PROJECT = 'demo-ttcmh';
const FS = `http://127.0.0.1:8181/v1/projects/${PROJECT}/databases/(default)/documents`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const SITE_PORT = 8090;
const OUT = path.resolve('e2e/out');
fs.mkdirSync(OUT, { recursive: true });

const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }; // עוקף חוקים, רק באמולטור
const val = (v) =>
  Array.isArray(v) ? { arrayValue: { values: v.map(val) } }
  : typeof v === 'boolean' ? { booleanValue: v }
  : typeof v === 'number' ? { integerValue: String(v) }
  : { stringValue: String(v) };
const fields = (o) => ({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)])) });
async function put(docPath, data) {
  const r = await fetch(`${FS}/${docPath}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify(fields(data)) });
  if (!r.ok) throw new Error(`seed ${docPath}: ${r.status} ${await r.text()}`);
}
async function list(coll) {
  const r = await fetch(`${FS}/${coll}?pageSize=100`, { headers: OWNER });
  const j = await r.json();
  return (j.documents || []).map((d) => ({
    id: d.name.split('/').pop(),
    ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, Object.values(v)[0]])),
  }));
}

// --- נתוני תרגול ---
const EMAIL = 'coach@e2e.test', PASSWORD = 'e2e-practice-only';
const signup = await fetch(`${AUTH}/accounts:signUp?key=e2e`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD, returnSecureToken: true }),
}).then((r) => r.json());
if (!signup.localId) throw new Error('auth emulator signUp failed: ' + JSON.stringify(signup));
const UID = signup.localId;
await put(`users/${UID}`, { role: 'Coach', name: 'מאמן תרגול' });
await put('groups/gE2E', { name: 'קבוצת תרגול', coachId: UID, coachIds: [UID], days: [0, 1, 2, 3, 4, 5, 6] });
await put('groups/gOther', { name: 'קבוצה של מאמן אחר', coachId: 'otherCoach', coachIds: ['otherCoach'], days: [0, 1, 2, 3, 4, 5, 6] });
await put('players/other', { name: 'שחקן מחוץ לקבוצה', groupId: 'gOther', isActive: true });
const PLAYERS = { pA: 'שחקן תרגול א', pB: 'שחקן תרגול ב', pC: 'שחקן תרגול ג' };
for (const [id, name] of Object.entries(PLAYERS)) await put(`players/${id}`, { name, groupId: 'gE2E', isActive: true });

// --- שרת סטטי לעותק הבדיקה ---
const server = process.env.E2E_PYTHON_SERVER
  ? spawn('python3', ['-m', 'http.server', String(SITE_PORT), '--bind', '127.0.0.1', '--directory', 'e2e/site'], { stdio: 'ignore' })
  : spawn('e2e/node_modules/.bin/http-server', ['e2e/site', '-p', String(SITE_PORT), '-a', '127.0.0.1', '--silent', '-c-1'], { stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 2500));

const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  locale: 'he-IL', timezoneId: 'Asia/Jerusalem', serviceWorkers: 'block',
});
await context.addInitScript(() => {
  localStorage.setItem('authMigrated', '1');
  localStorage.setItem('oldCacheCleared', '1');
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
page.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url().slice(0, 120) + ' ' + (r.failure()?.errorText || '')));
page.on('dialog', (d) => d.dismiss()); // האפליקציה לא אמורה לפתוח חלונות דפדפן

let failed = false;
const step = async (name, fn) => {
  if (failed) return;
  try { await fn(); console.log('  ✔ ' + name); }
  catch (e) {
    failed = true;
    console.log('  ✘ ' + name + '\n      ' + String(e.message).split('\n')[0]);
    await page.screenshot({ path: `${OUT}/failure.png`, fullPage: true }).catch(() => {});
    const text = await page.locator('body').innerText().catch(() => '');
    fs.writeFileSync(`${OUT}/failure.txt`, text);
    console.log('--- מה שהיה על המסך ---\n' + text.slice(0, 1500));
    if (errors.length) console.log('--- שגיאות בדפדפן ---\n' + errors.join('\n'));
  }
};

let t0;
await step('מסך הכניסה עולה', async () => {
  await page.goto(`http://127.0.0.1:${SITE_PORT}/index.html?emulator=1`, { waitUntil: 'load' });
  await page.getByPlaceholder('טלפון או אימייל').waitFor({ timeout: 20000 });
});
await step('המאמן נכנס עם אימייל וסיסמה', async () => {
  await page.getByPlaceholder('טלפון או אימייל').fill(EMAIL);
  await page.getByPlaceholder('סיסמה').fill(PASSWORD);
  t0 = Date.now();
  await page.getByRole('button', { name: 'התחברות', exact: true }).click();
});
await step('השחקנים של הקבוצה מופיעים', async () => {
  const first = page.getByRole('button', { name: PLAYERS.pA });
  try { await first.first().waitFor({ timeout: 15000 }); }
  catch {
    // אם המאמן לא נוחת ישר על הסימון — נכנסים דרך התפריט והקבוצה
    await page.getByText('מילוי נוכחות').first().click().catch(() => {});
    await page.getByText('קבוצת תרגול').first().click().catch(() => {});
    await first.first().waitFor({ timeout: 15000 });
  }
  console.log(`      (מהלחיצה על התחברות עד רשימת השחקנים: ${((Date.now() - t0) / 1000).toFixed(1)} שניות)`);
  await page.screenshot({ path: `${OUT}/marking.png`, fullPage: true });
});
await step('נתוני הקבוצה האחרת אינם מוצגים למאמן', async () => {
  if (await page.getByText('קבוצה של מאמן אחר', { exact: true }).count()) throw new Error('other group rendered');
  if (await page.getByText('שחקן מחוץ לקבוצה', { exact: true }).count()) throw new Error('other player rendered');
});
await step('כולם מתחילים כ"הגיעו"', async () => {
  await page.getByRole('button', { name: 'כולם הגיעו · שמירה' }).waitFor({ timeout: 10000 });
});
await step('נגיעה אחת מסמנת "לא הגיע"', async () => {
  await page.getByRole('button', { name: PLAYERS.pB }).first().click();
  await page.getByRole('button', { name: 'שמירה · 2 הגיעו, 1 חסרים' }).waitFor({ timeout: 5000 });
});
await step('שמירה מסתיימת', async () => {
  await page.getByRole('button', { name: 'שמירה · 2 הגיעו, 1 חסרים' }).click();
  await page.getByText(/נשמר להיום ✓|נשמר ✓/).first().waitFor({ timeout: 15000 });
  await page.screenshot({ path: `${OUT}/saved.png`, fullPage: true });
});
await step('במאגר נשמרו שלוש רשומות לפי חוזה השמירה', async () => {
  let recs = [];
  for (let i = 0; i < 20 && recs.length < 3; i++) {
    recs = (await list('attendance')).filter((r) => r.groupId === 'gE2E');
    if (recs.length < 3) await new Promise((r) => setTimeout(r, 500));
  }
  const byPlayer = Object.fromEntries(recs.map((r) => [r.playerId, r]));
  const want = { pA: 'Present', pB: 'Absent', pC: 'Present' };
  if (recs.length !== 3) throw new Error(`נמצאו ${recs.length} רשומות במקום 3`);
  for (const [pid, status] of Object.entries(want)) {
    const r = byPlayer[pid];
    if (!r) throw new Error(`אין רשומה ל-${pid}`);
    if (r.status !== status) throw new Error(`${pid}: ${r.status} במקום ${status}`);
    if (r.id !== `${r.date}_gE2E_${pid}`) throw new Error(`מזהה לא לפי החוזה: ${r.id}`);
  }
});
await step('בלי שגיאות בדפדפן', async () => {
  const real = errors.filter((e) => /^(pageerror|error):/.test(e) && !/messaging|notification|service ?worker|favicon/i.test(e));
  if (real.length) throw new Error(real.join(' | '));
});

await browser.close();
server.kill();
console.log(failed ? '\nהבדיקה נכשלה' : '\nהבדיקה עברה');
process.exit(failed ? 1 : 0);
