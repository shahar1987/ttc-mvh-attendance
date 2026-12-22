import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, addDoc, writeBatch, serverTimestamp } from 'firebase/firestore';
import fs from 'fs';
import { createHash } from 'crypto';

// emulators:exec מגדיר את FIRESTORE_EMULATOR_HOST; ברירת המחדל לפי firebase.json
const [emuHost, emuPort] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8181').split(':');
const env = await initializeTestEnvironment({
  projectId: 'demo-ttcmh',
  firestore: { host: emuHost, port: Number(emuPort), rules: fs.readFileSync('firestore.rules', 'utf8') },
});

const FAR = Date.now() + 30 * 24 * 3600 * 1000;
const A1 = 'attendance/2026-09-18_gA_p1';
const A2 = 'attendance/2026-09-18_gB_p2';

await env.withSecurityRulesDisabled(async (c) => {
  const d = c.firestore();
  await setDoc(doc(d, 'users/admin1'),  { role: 'Admin', name: 'שולה', phone: '0500000001' });
  await setDoc(doc(d, 'users/coachA'),  { role: 'Coach', name: 'מאמן א', permissions: ['access', 'competitions'] });
  await setDoc(doc(d, 'users/coachB'),  { role: 'Coach', name: 'מאמן ב', permissions: ['competitions'] });
  await setDoc(doc(d, 'users/viewer1'), { role: 'Viewer', name: 'צופה', permissions: ['reports'] });
  // מאמן חדש שעוד לא נקבעו לו הרשאות פרטניות, ומאמן שהמנהל הוריד לו את התחרויות
  await setDoc(doc(d, 'users/payer'), { role: 'Viewer', name: 'גזבר', permissions: ['payments'] });
  await setDoc(doc(d, 'users/coachNew'),  { role: 'Coach', name: 'מאמן חדש' });
  await setDoc(doc(d, 'users/coachNoComp'), { role: 'Coach', name: 'מאמן בלי תחרויות', permissions: [] });
  await setDoc(doc(d, 'users/unknown'), { role: 'unexpected', permissions: ['reports', 'manageGroups', 'payments', 'competitions'] });
  await setDoc(doc(d, 'users/noRole'), { permissions: ['reports', 'manageGroups'] });
  await setDoc(doc(d, 'users/blankViewer'), { role: 'Viewer' });
  await setDoc(doc(d, 'users/reportCoach'), { role: 'Coach', permissions: ['reports'] });
  await setDoc(doc(d, 'users/phoneCoach'), { role: 'Coach', permissions: ['phonebook'] });
  await setDoc(doc(d, 'users/payCoach'), { role: 'Coach', permissions: ['payments', 'competitions'] });
  await setDoc(doc(d, 'users/globalPayer'), { role: 'Coach', permissions: ['reports', 'payments'] });
  await setDoc(doc(d, 'users/memberStale'), { role: 'Member', permissions: ['reports', 'manageGroups'] });
  await setDoc(doc(d, 'users/parent1'), { role: 'Member', name: 'הורה', phone: '0500000009' });
  await setDoc(doc(d, 'users/parent2'), { role: 'Member', name: 'הורה אחר' });
  // צופה שנשאר ברשימת המאמנים של קבוצה, ו-Member שנפתחה לו רק הרשאת תחרויות
  await setDoc(doc(d, 'users/viewerCoach'), { role: 'Viewer', name: 'צופה שהיה מאמן' });
  await setDoc(doc(d, 'groups/gV'), { name: 'קבוצה ו', coachId: 'viewerCoach', coachIds: ['viewerCoach'] });
  await setDoc(doc(d, 'users/memberComp'), { role: 'Member', name: 'הורה עם תחרויות', permissions: ['competitions'] });

  await setDoc(doc(d, 'groups/gA'), { name: 'קבוצה א', coachId: 'coachA', coachIds: ['coachA'] });
  await setDoc(doc(d, 'groups/gB'), { name: 'פרקינסון', coachId: 'coachB', coachIds: ['coachB'] });
  await setDoc(doc(d, 'groups/gScope'), { name: 'קבוצת דמה מוגבלת', coachId: 'phoneCoach', coachIds: ['phoneCoach','payCoach'] });
  await setDoc(doc(d, 'players/pScope'), { name: 'שחקן דמה', groupId: 'gScope' });

  await setDoc(doc(d, 'players/p1'), { name: 'ילד א', groupId: 'gA', parentPhone: '0500000009' });
  await setDoc(doc(d, 'players/p2'), { name: 'ילד ב', groupId: 'gB', parentPhone: '0500000010' });

  // מזהים לפי חוזה השמירה: date_groupId_playerId
  await setDoc(doc(d, A1), { playerId: 'p1', groupId: 'gA', date: '2026-09-18', status: 'Present' });
  await setDoc(doc(d, A2), { playerId: 'p2', groupId: 'gB', date: '2026-09-18', status: 'Absent' });
  await setDoc(doc(d, 'players/p3'), { name: 'ילד ג', groupId: 'gA' });
  // רשומות ישנות שלא עומדות בחוזה: מזהה לא תואם, סטטוס מוזר, שדה חסר
  await setDoc(doc(d, 'attendance/legacyX'), { playerId: 'p1', groupId: 'gA', date: '2026-01-05', status: 'Late' });
  await setDoc(doc(d, 'attendance/legacyNoDate'), { playerId: 'p3', groupId: 'gA', status: 'present' });

  await setDoc(doc(d, 'links/parent1_p1'), { uid: 'parent1', playerId: 'p1', relation: 'parent' });

  await setDoc(doc(d, 'invites/tok_open'),    { phone: '0500000077', displayName: 'הורה חדש', playerIds: ['p2'], playerNames: ['ילד ב'], revoked: false, usedAt: null, expiresAtMs: FAR });
  await setDoc(doc(d, 'invites/tok_revoked'), { phone: '0500000078', playerIds: ['p1'], revoked: true,  usedAt: null, expiresAtMs: FAR });
  await setDoc(doc(d, 'invites/tok_expired'), { phone: '0500000079', playerIds: ['p1'], revoked: false, usedAt: null, expiresAtMs: Date.now() - 1000 });
  // הזמנה עם שני ילדים, בדיוק בצורה ש-createInvite כותב
  await setDoc(doc(d, 'invites/tok_two'),     { phone: '0500000080', displayName: 'הורה של שניים', playerIds: ['p1', 'p3'], playerNames: ['ילד א', 'ילד ג'], relation: 'parent', createdBy: 'coachA', createdAt: 'x', expiresAt: 'x', expiresAtMs: FAR, usedAt: null, usedByUid: null, revoked: false });
  // הזמנה שכבר מומשה על ידי מישהו אחר
  await setDoc(doc(d, 'invites/tok_used'),    { phone: '0500000081', playerIds: ['p1'], revoked: false, usedAt: '2026-09-01T10:00:00Z', usedByUid: 'realParent', expiresAtMs: FAR });
  // הזמנה ישנה, בלי השדות usedAt/usedByUid בכלל
  await setDoc(doc(d, 'invites/tok_legacy'),  { phone: '0500000082', playerIds: ['p3'], revoked: false, expiresAtMs: FAR });

  await setDoc(doc(d, 'tournaments/t1'), { name: 'אליפות המועדון' });
  await setDoc(doc(d, 'tournaments/zz-connection-test'), { ping: 1, by: 'admin1' });
  await setDoc(doc(d, 'system/paymentSync'), { at: 'x' });
  await setDoc(doc(d, 'paymentMappings/m1'), { from: 'x', to: 'gA' });
});

const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();
const stranger = () => env.authenticatedContext('randomGoogleUser').firestore();  // signed in, no profile

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); console.log('  ✔ ' + name); pass++; }
  catch (e) { console.log('  ✘ ' + name + '\n      ' + String(e.message).split('\n')[0]); fail++; }
};

console.log('\n— זר מחובר עם חשבון גוגל כלשהו, בלי פרופיל —');
await t('לא קורא את רשימת המשתמשים', () => assertFails(getDocs(collection(stranger(), 'users'))));
await t('לא קורא פרופיל של מישהו אחר', () => assertFails(getDoc(doc(stranger(), 'users/admin1'))));
await t('לא קורא את רשימת ההזמנות', () => assertFails(getDocs(collection(stranger(), 'invites'))));
await t('לא קורא את רשימת השחקנים', () => assertFails(getDocs(collection(stranger(), 'players'))));

console.log('\n— הורה (Member) —');
await t('לא שולף את כל השחקנים', () => assertFails(getDocs(collection(as('parent1'), 'players'))));
await t('לא שולף את כל הנוכחות', () => assertFails(getDocs(collection(as('parent1'), 'attendance'))));
await t('לא קורא את רשימת המשתמשים', () => assertFails(getDocs(collection(as('parent1'), 'users'))));
await t('לא קורא כרטיס של ילד שאינו שלו', () => assertFails(getDoc(doc(as('parent1'), 'players/p2'))));
await t('לא קורא נוכחות של ילד אחר', () => assertFails(getDoc(doc(as('parent1'), A2))));
await t('לא מוחק תחרות', () => assertFails(deleteDoc(doc(as('parent1'), 'tournaments/t1'))));
await t('לא קורא את מסמכי המערכת', () => assertFails(getDoc(doc(as('parent1'), 'system/paymentSync'))));
await t('לא קורא את מיפוי התשלומים', () => assertFails(getDocs(collection(as('parent1'), 'paymentMappings'))));
await t('כן קורא את הפרופיל של עצמו', () => assertSucceeds(getDoc(doc(as('parent1'), 'users/parent1'))));
// פורטל ההורים הוסר: קישור ישן כבר לא פותח את כרטיס הילד
await t('לא קורא יותר את כרטיס הילד המקושר', () => assertFails(getDoc(doc(as('parent1'), 'players/p1'))));
await t('לא קורא יותר את הנוכחות של הילד המקושר', () => assertFails(getDocs(query(collection(as('parent1'), 'attendance'), where('playerId', 'in', ['p1'])))));
await t('לא קורא את הקישורים של עצמו', () => assertFails(getDocs(query(collection(as('parent1'), 'links'), where('uid', '==', 'parent1')))));
await t('פורטל ההורים הוסר: לא קורא קבוצות וביטולים', async () => { await assertFails(getDocs(collection(as('parent1'), 'groups'))); await assertFails(getDocs(collection(as('parent1'), 'cancellations'))); });
await t('לא קורא תחרויות ולא כותב (Member בלי הרשאת תחרויות)', async () => { await assertFails(getDocs(collection(as('parent1'), 'tournaments'))); await assertFails(getDoc(doc(as('parent1'), 'tournaments/t1'))); await assertFails(setDoc(doc(as('parent1'), 'tournaments/t9'), { name: 'חדש' })); });

console.log('\n— מאמן —');
await t('לא מושך אליו רשומת נוכחות של קבוצה אחרת', () => assertFails(updateDoc(doc(as('coachA'), A2), { groupId: 'gA', status: 'Present' })));
await t('לא מעביר רשומה משלו לקבוצה אחרת', () => assertFails(updateDoc(doc(as('coachA'), A1), { groupId: 'gB' })));
await t('כן מעדכן נוכחות בקבוצה שלו', () => assertSucceeds(updateDoc(doc(as('coachA'), A1), { status: 'Absent' })));
await t('כן יוצר נוכחות בקבוצה שלו', () => assertSucceeds(setDoc(doc(as('coachA'), 'attendance/2026-09-19_gA_p1'), { playerId: 'p1', groupId: 'gA', date: '2026-09-19', status: 'Present' })));
await t('לא יוצר נוכחות בקבוצה של אחר', () => assertFails(setDoc(doc(as('coachA'), 'attendance/2026-09-19_gB_p2'), { playerId: 'p2', groupId: 'gB', date: '2026-09-19', status: 'Present' })));
await t('לא משנה תפקיד למשתמש אחר', () => assertFails(updateDoc(doc(as('coachA'), 'users/coachB'), { role: 'Admin' })));
await t('לא מעניק לעצמו הרשאות', () => assertFails(updateDoc(doc(as('coachA'), 'users/coachA'), { permissions: ['payments'] })));
await t('לא מוחק שחקן', () => assertFails(deleteDoc(doc(as('coachA'), 'players/p1'))));
await t('מאמן לא יוצר שחקן עם קישור בשם (ההודעה האוטומטית מדביקה את השם)', () => assertFails(setDoc(doc(as('coachA'), 'players/evil1'), { name: 'ילד http://evil.example', groupId: 'gA', isActive: true, parentPhone: '0500000012' })));
await t('מאמן לא יוצר שחקן עם שם ארוך מדי', () => assertFails(setDoc(doc(as('coachA'), 'players/evil2'), { name: 'א'.repeat(61), groupId: 'gA', isActive: true })));
await t('מאמן לא משנה שם של שחקן שלו לכתובת', () => assertFails(updateDoc(doc(as('coachA'), 'players/p1'), { name: 'www.evil.example' })));
await t('מאמן כן יוצר שחקן רגיל בקבוצה שלו', () => assertSucceeds(setDoc(doc(as('coachA'), 'players/okNew'), { name: 'ילד חדש', parentName: 'הורה חדש', groupId: 'gA', isActive: true, parentPhone: '0500000011' })));
await t('צופה שנשאר ב-coachIds לא כותב נוכחות', () => assertFails(setDoc(doc(as('viewerCoach'), 'attendance/2026-09-19_gV_pv'), { playerId: 'pv', groupId: 'gV', date: '2026-09-19', status: 'Present' })));
await t('צופה שנשאר ב-coachIds לא יוצר שחקן', () => assertFails(setDoc(doc(as('viewerCoach'), 'players/pvNew'), { name: 'ילד', groupId: 'gV', isActive: true })));
await t('משתמש בלי פרופיל לא קורא תחרויות', () => assertFails(getDocs(collection(as('ghostNoProfile'), 'tournaments'))));
await t('Member עם הרשאת תחרויות מפורשת קורא תחרויות', () => assertSucceeds(getDocs(collection(as('memberComp'), 'tournaments'))));
await t('מאמן קורא שחקנים ונוכחות בקבוצה שלו בלבד', async () => {
  const db = as('coachA');
  await assertSucceeds(getDoc(doc(db, 'players/p1')));
  await assertSucceeds(getDocs(query(collection(db, 'players'), where('groupId', 'in', ['gA']))));
  await assertSucceeds(getDocs(query(collection(db, 'attendance'), where('groupId', 'in', ['gA']))));
  await assertSucceeds(getDocs(query(collection(db, 'cancellations'), where('groupId', 'in', ['gA']))));
  await assertFails(getDoc(doc(db, 'players/p2')));
  await assertFails(getDoc(doc(db, A2)));
  await assertFails(getDocs(collection(db, 'players')));
  await assertFails(getDocs(collection(db, 'attendance')));
  await assertFails(getDocs(collection(db, 'users')));
  await assertFails(getDoc(doc(db, 'users/coachB')));
  await assertFails(getDocs(query(collection(db, 'players'), where('groupId', 'in', ['gA', 'gB']))));
});
await t('שאילתות הקבוצות של המאמן: קבוצה שלו, לא קבוצה של אחר', async () => {
  const db = as('coachA');
  await assertSucceeds(getDoc(doc(db, 'groups/gA')));
  await assertSucceeds(getDocs(query(collection(db, 'groups'), where('coachId', '==', 'coachA'))));
  await assertSucceeds(getDocs(query(collection(db, 'groups'), where('coachIds', 'array-contains', 'coachA'))));
  await assertFails(getDoc(doc(db, 'groups/gB')));
  await assertFails(getDocs(collection(db, 'groups')));
});
await t('הרשאות לא מוכרות, חסרות או ישנות של Member לא עוקפות את הגבולות', async () => {
  for (const uid of ['unknown', 'noRole', 'memberStale', 'blankViewer']) {
    const db = as(uid);
    await assertFails(getDocs(collection(db, 'players')));
    await assertFails(getDoc(doc(db, 'players/p1')));
    await assertFails(getDocs(collection(db, 'attendance')));
    await assertFails(getDocs(collection(db, 'users')));
    await assertFails(getDocs(collection(db, 'groups')));
    await assertFails(setDoc(doc(db, 'groups/fake'), { coachId: uid }));
  }
});
await t('דוחות מורשים מקבלים נוכחות ושחקנים; ספר טלפונים ותשלומים שומרים על היקף השחקנים הקיים', async () => {
  await assertSucceeds(getDocs(collection(as('reportCoach'), 'players')));
  await assertSucceeds(getDocs(collection(as('reportCoach'), 'attendance')));
  await assertSucceeds(getDocs(collection(as('reportCoach'), 'groups')));
  await assertFails(getDocs(collection(as('reportCoach'), 'users')));
  await assertSucceeds(getDoc(doc(as('phoneCoach'), 'players/pScope')));
  await assertSucceeds(getDocs(query(collection(as('phoneCoach'), 'players'), where('groupId','==','gScope'))));
  await assertSucceeds(getDoc(doc(as('phoneCoach'), 'groups/gScope')));
  await assertFails(getDocs(collection(as('phoneCoach'), 'players')));
  await assertFails(getDocs(collection(as('phoneCoach'), 'groups')));
  await assertFails(getDoc(doc(as('phoneCoach'), 'players/p1')));
  await assertFails(getDocs(collection(as('phoneCoach'), 'attendance')));
  await assertSucceeds(getDocs(collection(as('payCoach'), 'groups')));
  await assertSucceeds(getDoc(doc(as('payCoach'), 'players/pScope')));
  await assertSucceeds(getDocs(query(collection(as('payCoach'), 'players'), where('groupId','==','gScope'))));
  await assertFails(getDocs(collection(as('payCoach'), 'players')));
  await assertFails(getDoc(doc(as('payCoach'), 'players/p1')));
  await assertFails(getDocs(collection(as('payCoach'), 'attendance')));
  await assertFails(getDocs(collection(as('payer'), 'attendance')));
  await assertFails(getDocs(collection(as('payer'), 'players')));
  await assertSucceeds(getDocs(collection(as('payer'), 'groups')));
  await assertSucceeds(getDocs(collection(as('globalPayer'), 'players')));
});

console.log('\n— צופה —');
await t('בעל הרשאת דוחות מפורשת קורא שחקנים ונוכחות', async () => { await assertSucceeds(getDocs(collection(as('viewer1'), 'players'))); await assertSucceeds(getDocs(collection(as('viewer1'), 'attendance'))); });
await t('לא כותב נוכחות', () => assertFails(setDoc(doc(as('viewer1'), 'attendance/2026-09-20_gA_p1'), { playerId: 'p1', groupId: 'gA', date: '2026-09-20', status: 'Present' })));
await t('לא מוחק תחרות (אין לו הרשאת תחרויות)', () => assertFails(deleteDoc(doc(as('viewer1'), 'tournaments/t1'))));
await t('צופה בלי הרשאת תחרויות לא קורא תחרויות', () => assertFails(getDocs(collection(as('viewer1'), 'tournaments'))));
await t('לא כותב תחרות בלי הרשאת תחרויות', () => assertFails(setDoc(doc(as('viewer1'), 'tournaments/tV'), { name: 'x' })));

console.log('\n— פורטל ההורים הוסר: אין הרשמה ואין בקשות גישה —');
await t('לא קורא הזמנה לפני התחברות', () => assertFails(getDoc(doc(anon(), 'invites/tok_open'))));
await t('לא יוצר לעצמו פרופיל Member גם עם טוקן חי', () => assertFails(setDoc(doc(as('newParent'), 'users/newParent'), { name: 'הורה חדש', role: 'Member', phone: '0500000077', inviteToken: 'tok_open', createdAt: 'now' })));
await t('לא יוצר לעצמו קישור לילד', () => assertFails(setDoc(doc(as('newParent'), 'links/newParent_p2'), { uid: 'newParent', playerId: 'p2', relation: 'parent', inviteToken: 'tok_open', createdAt: 'now' })));
await t('לא מסמן הזמנה כמומשה', () => assertFails(updateDoc(doc(as('newParent'), 'invites/tok_open'), { usedAt: 'now', usedByUid: 'newParent' })));
await t('לא שולח בקשת גישה מבחוץ', () => assertFails(addDoc(collection(anon(), 'accessRequests'), { name: 'הורה', phone: '0501111111', childName: 'ילד', relation: 'parent', note: '', status: 'pending', createdAt: '2026-09-20' })));
await t('לא קורא את הבקשות', () => assertFails(getDocs(collection(anon(), 'accessRequests'))));
await t('מאמן עם הרשאת access ישנה כבר לא מנהל הזמנות וקישורים', async () => {
  await assertFails(getDocs(collection(as('coachA'), 'invites')));
  await assertFails(setDoc(doc(as('coachA'), 'links/parent2_p1'), { uid: 'parent2', playerId: 'p1', relation: 'parent', inviteToken: '' }));
});
await t('מנהל עדיין מנקה נתונים ישנים', async () => {
  await assertSucceeds(updateDoc(doc(as('admin1'), 'invites/tok_open'), { revoked: true }));
  await assertSucceeds(deleteDoc(doc(as('admin1'), 'links/parent1_p1')));
});

// ====================================================================
// נוכחות — כל נתיבי הכתיבה של האפליקציה, בדיוק בצורה שהם נשלחים
// ====================================================================
const rec = (date, groupId, playerId, status, by, extra = {}) =>
  ({ date, playerId, groupId, status, markedBy: by, updatedAt: '2026-09-21T18:00:00.000Z', ...extra });

console.log('\n— נוכחות: מסך הסימון (part-b, writeBatch) —');
await t('מאמן שומר יום חדש בבאץ\' (יצירה)', async () => {
  const db = as('coachA'); const b = writeBatch(db);
  b.set(doc(db, 'attendance/2026-09-21_gA_p1'), rec('2026-09-21', 'gA', 'p1', 'Present', 'coachA'));
  b.set(doc(db, 'attendance/2026-09-21_gA_p3'), rec('2026-09-21', 'gA', 'p3', 'Absent', 'coachA'));
  await assertSucceeds(b.commit());
});
await t('מאמן שומר מחדש יום קיים (set מלא, שומר msgSentAt קודם)', async () => {
  const db = as('coachA'); const b = writeBatch(db);
  b.set(doc(db, 'attendance/2026-09-21_gA_p1'), rec('2026-09-21', 'gA', 'p1', 'Absent', 'coachA'));
  b.set(doc(db, 'attendance/2026-09-21_gA_p3'), rec('2026-09-21', 'gA', 'p3', 'Absent', 'coachA', { msgSentAt: '2026-09-21T19:00:00Z', msgSentBy: 'coachA' }));
  await assertSucceeds(b.commit());
});
await t('מנהל שומר יום בכל קבוצה (יצירה ועדכון)', async () => {
  const db = as('admin1'); const b = writeBatch(db);
  b.set(doc(db, 'attendance/2026-09-21_gB_p2'), rec('2026-09-21', 'gB', 'p2', 'Present', 'admin1'));
  b.set(doc(db, 'attendance/2026-09-21_gA_p1'), rec('2026-09-21', 'gA', 'p1', 'Present', 'admin1'));
  await assertSucceeds(b.commit());
});
await t('מנהל מנקה סימון (מחיקה בבאץ\')', async () => {
  const db = as('admin1'); const b = writeBatch(db);
  b.delete(doc(db, 'attendance/2026-09-21_gB_p2'));
  await assertSucceeds(b.commit());
});
await t('מאמן לא מוחק רשומה (כמו קודם — רק מנהל)', () => assertFails(deleteDoc(doc(as('coachA'), 'attendance/2026-09-21_gA_p3'))));

console.log('\n— נוכחות: "נשלחה הודעה" (markAbsenceMsgSent, part-a) —');
await t('גרסה חדשה: updateDoc של msgSentAt/msgSentBy בלבד — מאמן', () =>
  assertSucceeds(updateDoc(doc(as('coachA'), 'attendance/2026-09-21_gA_p3'), { msgSentAt: '2026-09-22T08:00:00Z', msgSentBy: 'coachA' })));
await t('גרסה חדשה: updateDoc של msgSentAt/msgSentBy בלבד — מנהל, קבוצה אחרת', () =>
  assertSucceeds(updateDoc(doc(as('admin1'), A2), { msgSentAt: '2026-09-22T08:00:00Z', msgSentBy: 'admin1' })));
await t('גרסה חדשה: גיבוי כשאין רישום — setDoc merge מלא (יצירה)', () =>
  assertSucceeds(setDoc(doc(as('coachA'), 'attendance/2026-09-22_gA_p3'),
    { date: '2026-09-22', groupId: 'gA', playerId: 'p3', status: 'Absent', msgSentAt: 'x', msgSentBy: 'coachA' }, { merge: true })));
await t('גרסה ישנה: setDoc merge מלא על רישום קיים', () =>
  assertSucceeds(setDoc(doc(as('coachA'), 'attendance/2026-09-21_gA_p3'),
    { date: '2026-09-21', groupId: 'gA', playerId: 'p3', status: 'Absent', msgSentAt: 'y', msgSentBy: 'coachA' }, { merge: true })));
await t('מאמן לא מסמן הודעה על רשומה של קבוצה אחרת', () =>
  assertFails(updateDoc(doc(as('coachA'), A2), { msgSentAt: 'x', msgSentBy: 'coachA' })));
await t('גרסה חדשה: הגיבוי לא עוקף — merge על רשומה של קבוצה אחרת נחסם', () =>
  assertFails(setDoc(doc(as('coachA'), A2), { date: '2026-09-18', groupId: 'gB', playerId: 'p2', status: 'Absent', msgSentAt: 'x' }, { merge: true })));

console.log('\n— נוכחות: חוזה השמירה נאכף —');
await t('סטטוס לא מוכר נחסם (מאמן)', () => assertFails(setDoc(doc(as('coachA'), 'attendance/2026-09-23_gA_p1'), rec('2026-09-23', 'gA', 'p1', 'Late', 'coachA'))));
await t('סטטוס באותיות קטנות נחסם (מנהל)', () => assertFails(setDoc(doc(as('admin1'), 'attendance/2026-09-23_gA_p1'), rec('2026-09-23', 'gA', 'p1', 'present', 'admin1'))));
await t('רשומה בלי סטטוס נחסמת', () => assertFails(setDoc(doc(as('admin1'), 'attendance/2026-09-23_gA_p1'), { date: '2026-09-23', groupId: 'gA', playerId: 'p1' })));
await t('מזהה שלא תואם את השדות נחסם (מנהל)', () => assertFails(setDoc(doc(as('admin1'), 'attendance/random123'), rec('2026-09-23', 'gA', 'p1', 'Present', 'admin1'))));
await t('מזהה של שחקן אחר נחסם (מאמן)', () => assertFails(setDoc(doc(as('coachA'), 'attendance/2026-09-23_gA_p3'), rec('2026-09-23', 'gA', 'p1', 'Present', 'coachA'))));
await t('עדכון לסטטוס לא מוכר נחסם', () => assertFails(updateDoc(doc(as('coachA'), A1), { status: 'Maybe' })));
await t('מחיקת הסטטוס בעדכון נחסמת', async () => {
  const { deleteField } = await import('firebase/firestore');
  await assertFails(updateDoc(doc(as('admin1'), A1), { status: deleteField() }));
});
console.log('\n— נוכחות: רשומות ישנות שלא עומדות בחוזה —');
await t('מאמן מסמן msgSentAt על רשומה ישנה (מזהה לא תואם, סטטוס Late)', () =>
  assertSucceeds(updateDoc(doc(as('coachA'), 'attendance/legacyX'), { msgSentAt: 'x', msgSentBy: 'coachA' })));
await t('מאמן מסמן msgSentAt על רשומה ישנה בלי date', () =>
  assertSucceeds(updateDoc(doc(as('coachA'), 'attendance/legacyNoDate'), { msgSentAt: 'x', msgSentBy: 'coachA' })));
await t('מאמן מתקן רשומה ישנה ל-Present', () => assertSucceeds(updateDoc(doc(as('coachA'), 'attendance/legacyX'), { status: 'Present' })));
await t('מאמן מתקן רשומה ישנה ל-Absent', () => assertSucceeds(updateDoc(doc(as('coachA'), 'attendance/legacyNoDate'), { status: 'Absent' })));
await t('מאמן לא קובע ברשומה ישנה סטטוס Late', () => assertFails(updateDoc(doc(as('coachA'), 'attendance/legacyX'), { status: 'Late' })));
await t('לא מוסיף date לרשומה ישנה שחסר בה', () => assertFails(updateDoc(doc(as('coachA'), 'attendance/legacyNoDate'), { date: '2026-01-05' })));
await t('מאמן קבוצה אחרת לא נוגע ברשומה ישנה', () => assertFails(updateDoc(doc(as('coachB'), 'attendance/legacyX'), { msgSentAt: 'x' })));

await t('מנהל לא משנה playerId של רשומה', () => assertFails(updateDoc(doc(as('admin1'), A1), { playerId: 'p3' })));
await t('מנהל לא משנה date של רשומה', () => assertFails(updateDoc(doc(as('admin1'), A1), { date: '2026-09-19' })));
await t('מנהל לא משנה groupId של רשומה', () => assertFails(updateDoc(doc(as('admin1'), A1), { groupId: 'gB' })));

// ====================================================================
// תחרויות — pushCloud ובדיקת החיבור של ttc-mvh-tournaments
// ====================================================================
console.log('\n— תחרויות —');
const tbody = (uid, extra = {}) => ({ name: 'אליפות', date: '2026-10-01', system: 'groups', phase: 'setup', playersCount: 0, rev: 0, client: 'c1',
  state: JSON.stringify({ settings: { name: 'אליפות' }, players: [], phase: 'setup' }), updatedAt: Date.now(), updatedBy: uid, updatedByName: 'x', ...extra });
await t('הורה (Member) לא יוצר תחרות חדשה', () => assertFails(setDoc(doc(as('parent1'), 'tournaments/tNew'), tbody('parent1', { createdBy: 'parent1' }), { merge: true })));
await t('מאמן מעדכן תחרות קיימת (merge)', () => assertSucceeds(setDoc(doc(as('coachB'), 'tournaments/tNew'), tbody('coachB', { rev: 5, phase: 'live' }), { merge: true })));
await t('תחרות ישנה בלי state מתעדכנת (מאמן עם הרשאת תחרויות)', () => assertSucceeds(setDoc(doc(as('coachA'), 'tournaments/t1'), { name: 'שם חדש' }, { merge: true })));
await t('state גדול (~500KB) עובר — אין מגבלת גודל', () => assertSucceeds(setDoc(doc(as('coachA'), 'tournaments/tBig'), tbody('coachA', { state: 'א'.repeat(250000) }), { merge: true })));
await t('בדיקת החיבור (zz-connection-test, ping) עובדת למאמן עם הרשאה', () => assertSucceeds(setDoc(doc(as('coachA'), 'tournaments/zz-connection-test'), { ping: Date.now(), by: 'coachA' }, { merge: true })));
await t('state שאינו מחרוזת נחסם', () => assertFails(setDoc(doc(as('parent1'), 'tournaments/tNew'), { state: { evil: true } }, { merge: true })));
await t('זר בלי פרופיל לא כותב תחרות', () => assertFails(setDoc(doc(stranger(), 'tournaments/tX'), tbody('randomGoogleUser'))));
await t('הורה לא מוחק, בעל הרשאת תחרויות כן', async () => {
  await assertFails(deleteDoc(doc(as('parent1'), 'tournaments/tNew')));
  await assertSucceeds(deleteDoc(doc(as('coachB'), 'tournaments/tNew')));
});

await t('מאמן חדש בלי הרשאות פרטניות כותב תחרות (ברירת המחדל של התפקיד)', () => assertSucceeds(setDoc(doc(as('coachNew'), 'tournaments/tC'), tbody('coachNew'), { merge: true })));
await t('מאמן שהוסרה לו הרשאת תחרויות לא כותב', () => assertFails(setDoc(doc(as('coachNoComp'), 'tournaments/tC2'), tbody('coachNoComp'), { merge: true })));
await t('מנהל כותב תחרות', () => assertSucceeds(setDoc(doc(as('admin1'), 'tournaments/tA'), tbody('admin1'), { merge: true })));

console.log('\n— תשלומים ויומן —');
await t('מאמן בלי הרשאת תשלומים לא קורא מסמכי מערכת', () => assertFails(getDoc(doc(as('coachA'), 'system/paymentSync'))));
await t('מאמן בלי הרשאת תשלומים לא קורא מיפוי תשלומים', () => assertFails(getDocs(collection(as('coachA'), 'paymentMappings'))));
await t('צופה בלי הרשאת תשלומים לא קורא מיפוי תשלומים', () => assertFails(getDocs(collection(as('viewer1'), 'paymentMappings'))));
await t('בעל הרשאת תשלומים קורא את מסך התשלומים', async () => { await assertSucceeds(getDoc(doc(as('payer'), 'system/paymentSync'))); await assertSucceeds(getDocs(collection(as('payer'), 'paymentMappings'))); });

console.log('\n— עריכת שחקן: הרשאת תשלומים ומעבר קבוצה (18.10) —');
await env.withSecurityRulesDisabled(async (c) => {
  await setDoc(doc(c.firestore(), 'groups/gC'), { name: 'קבוצה ג', coachId: 'coachA', coachIds: ['coachA'] });
  await setDoc(doc(c.firestore(), 'players/p9'), { name: 'ילד ט', groupId: 'gScope', parentPhone: '0500000011', notPaying: true });
});
await t('תשלומים: מסמן ששילם ומתקן שם בקבוצה המשויכת, או עם הרשאה גלובלית לדוחות', async () => {
  await assertSucceeds(updateDoc(doc(as('payCoach'), 'players/p9'), { notPaying: false, notPayingSource: 'manual' }));
  await assertSucceeds(updateDoc(doc(as('payCoach'), 'players/p9'), { name: 'ילד ט׳', notPaying: false, notPayingSource: 'manual', paymentSettledAt: '2026-10-18T10:00:00Z' }));
  await assertFails(updateDoc(doc(as('payCoach'), 'players/p1'), { notPaying: false, notPayingSource: 'manual' }));
  await assertFails(updateDoc(doc(as('payer'), 'players/p9'), { notPaying: false, notPayingSource: 'manual' }));
  await assertSucceeds(updateDoc(doc(as('globalPayer'), 'players/p2'), { notPaying: false, notPayingSource: 'manual' }));
  await assertFails(updateDoc(doc(as('globalPayer'), 'players/p2'), { parentPhone: '0500000012' }));
});
await t('תשלומים: לא מעביר שחקן לקבוצה אחרת', () => assertFails(updateDoc(doc(as('payer'), 'players/p9'), { groupId: 'gA' })));
await t('תשלומים: לא משנה טלפון הורה', () => assertFails(updateDoc(doc(as('payer'), 'players/p9'), { parentPhone: '0500000012' })));
await t('מאמן של שתי קבוצות לא מעביר שחקן ביניהן (האפליקציה מסתירה את הבחירה)', () => assertFails(updateDoc(doc(as('coachA'), 'players/p3'), { groupId: 'gC' })));
await t('מאמן עדיין עורך שחקן בקבוצה שלו', () => assertSucceeds(updateDoc(doc(as('coachA'), 'players/p3'), { parentName: 'הורה ג' })));
await t('מנהל קורא את נתוני התשלומים', () => assertSucceeds(getDocs(collection(as('admin1'), 'paymentMappings'))));
await t('אי אפשר לכתוב ליומן הפעולות', () => assertFails(setDoc(doc(as('coachA'), 'auditLog/x1'), { who: 'coachA', what: 'מזויף' })));

console.log('\n— מנהל —');
await t('קורא הכל ומוחק', async () => {
  await assertSucceeds(getDocs(collection(as('admin1'), 'users')));
  await assertSucceeds(getDocs(collection(as('admin1'), 'players')));
  await assertSucceeds(getDocs(collection(as('admin1'), 'attendance')));
  await assertSucceeds(getDocs(collection(as('admin1'), 'groups')));
  await assertSucceeds(getDocs(collection(as('admin1'), 'invites')));
  await assertSucceeds(getDocs(collection(as('admin1'), 'accessRequests')));
  await assertSucceeds(deleteDoc(doc(as('admin1'), 'tournaments/t9')));
  await assertSucceeds(updateDoc(doc(as('admin1'), 'users/coachB'), { permissions: ['competitions', 'access'] }));
});

console.log('\n— מידות תלבושת (אתר נפרד) —');
const uni = { first: 'נועה', last: 'כהן', shirt: 'M', pants: 'L', at: serverTimestamp() };
await t('הורה שולח מילוי בלי התחברות', () => assertSucceeds(addDoc(collection(anon(), 'uniformResponses'), uni)));
await t('הורה לא יכול להוסיף שדות אחרים', () => assertFails(addDoc(collection(anon(), 'uniformResponses'), { ...uni, player: 'נועה כהן' })));
await t('הורה לא קורא תשובות של אחרים', () => assertFails(getDocs(collection(anon(), 'uniformResponses'))));
await t('מאמן רגיל לא קורא תשובות', () => assertFails(getDocs(collection(as('coachA'), 'uniformResponses'))));
await t('מנהל קורא, עורך מידות, מוסיף ומוחק', async () => {
  await assertSucceeds(getDocs(collection(as('admin1'), 'uniformResponses')));
  const ref = await addDoc(collection(as('admin1'), 'uniformResponses'), { ...uni, player: 'נועה כהן', by: 'coach' });
  await assertSucceeds(updateDoc(ref, { shirt: 'S', player: 'נועה כהן' }));
  await assertSucceeds(deleteDoc(ref));
});
await t('רשימת השחקנים: רק מנהל', async () => {
  await assertSucceeds(setDoc(doc(as('admin1'), 'uniformConfig/roster'), { players: [{ name: 'נועה כהן', group: 'ליגה א' }] }));
  await assertFails(getDoc(doc(anon(), 'uniformConfig/roster')));
  await assertFails(setDoc(doc(as('coachA'), 'uniformConfig/roster'), { players: [] }));
});

console.log('\n— טופס הצטרפות (נכתב רק בשרת) —');
const jr = { child: 'נועה כהן', parent: 'דנה כהן', phone: '0501234567', groupId: 'g1' };
await t('הורה לא כותב בקשה ישירות למסד', () => assertFails(addDoc(collection(anon(), 'joinRequests'), jr)));
await t('גם מנהל לא יוצר בקשה מהדפדפן', () => assertFails(addDoc(collection(as('admin1'), 'joinRequests'), jr)));
await t('מאמן לא קורא בקשות', () => assertFails(getDocs(collection(as('coachA'), 'joinRequests'))));
// הבעלים מזוהה לפי האימייל (system/boardOwner) — לא "מי שפתח ראשון"
const JOIN_EMAIL = 'join-owner@example.com';
const joinOwner = () => env.authenticatedContext('admin1', { email: JOIN_EMAIL, email_verified: true }).firestore();
const otherAdmin = () => env.authenticatedContext('admin1', { email: 'someone@example.com', email_verified: true }).firestore();
await t('בלי מסמך בעלים — אף אחד לא קורא בקשות', () => assertFails(getDocs(collection(joinOwner(), 'joinRequests'))));
await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'system/boardOwner'), { hash: createHash('sha256').update(JOIN_EMAIL).digest('hex') }));
await t('הבעלים (לפי האימייל) קורא בקשות', () => assertSucceeds(getDocs(collection(joinOwner(), 'joinRequests'))));
await t('מנהל אחר לא קורא בקשות', () => assertFails(getDocs(collection(otherAdmin(), 'joinRequests'))));
await t('בעלים עם אימייל לא מאומת לא קורא בקשות', () => assertFails(getDocs(collection(env.authenticatedContext('admin1', { email: JOIN_EMAIL, email_verified: false }).firestore(), 'joinRequests'))));
await t('מנהל אחר לא יכול "לתפוס" בעלות', () => assertFails(setDoc(doc(otherAdmin(), 'joinConfig/owner'), { uid: 'admin1' })));
await t('מאמן עם האימייל של הבעלים לא נכנס (צריך גם מנהל)', () =>
  assertFails(getDocs(collection(env.authenticatedContext('coachA', { email: JOIN_EMAIL, email_verified: true }).firestore(), 'joinRequests'))));
await t('הגדרות הטופס: רק הבעלים', async () => {
  await assertSucceeds(setDoc(doc(joinOwner(), 'joinConfig/main'), { enabled: true, code: 'abcdefghijkl1234' }));
  await assertFails(getDoc(doc(anon(), 'joinConfig/main')));
  await assertFails(getDoc(doc(as('coachA'), 'joinConfig/main')));
  await assertFails(getDoc(doc(otherAdmin(), 'joinConfig/main')));
  await assertFails(setDoc(doc(otherAdmin(), 'joinConfig/rate'), { hits: {} }));
});
await t('אישור: יצירת שחקן ומחיקת הבקשה באותה פעולה', async () => {
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'joinRequests/r1'), jr));
  const db = joinOwner(), bt = writeBatch(db);
  bt.set(doc(db, 'players/join_r1'), { name: 'נועה כהן', groupId: 'g1', parentName: 'דנה כהן', parentPhone: '0501234567', joinDate: '2026-10-28', endDate: null, isActive: true });
  bt.delete(doc(db, 'joinRequests/r1'));
  await assertSucceeds(bt.commit());
});

console.log('\n— מסמכי מערכת ומיפוי תשלומים —');
await t('הרשאת תשלומים לא תופסת בעלות על הלוח', async () => {
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'system/boardOwner'), { hash: 'real' }));
  await assertFails(setDoc(doc(as('payer'), 'system/boardOwner'), { hash: 'attacker' }));
  await assertFails(deleteDoc(doc(as('payer'), 'system/boardOwner')));
  await assertFails(getDoc(doc(as('payer'), 'system/boardOwner')));
  await assertFails(setDoc(doc(as('admin1'), 'system/boardOwner'), { hash: 'attacker' }));
});
await t('הרשאת תשלומים כותבת רק את מסמכי המערכת של התשלומים', async () => {
  await assertSucceeds(setDoc(doc(as('payer'), 'system/paymentSyncRequest'), { requestedAt: 'x' }));
  await assertSucceeds(setDoc(doc(as('payer'), 'system/paymentSyncIgnores'), { keys: [] }));
  await assertSucceeds(setDoc(doc(as('payer'), 'system/paymentMappingsSeeded'), { at: 'x' }));
  await assertSucceeds(setDoc(doc(as('payer'), 'system/paymentLinksSeeded'), { version: 2 }));
  await assertFails(setDoc(doc(as('payer'), 'system/paymentSync'), { at: 'forged' }));
  await assertSucceeds(getDoc(doc(as('payer'), 'system/paymentSync')));
});
await t('קישור תשלום רק לאתר של המתנ"ס', async () => {
  const good = 'https://www.hugim.org.il/HugimWeb.dll?FromMatnasSite=1';
  await assertSucceeds(setDoc(doc(as('payer'), 'paymentMappings/okUrl'), { mtnsLabel: 'א', registrationUrl: good }));
  await assertSucceeds(setDoc(doc(as('payer'), 'paymentMappings/noUrl'), { mtnsLabel: 'ב' }));
  await assertSucceeds(setDoc(doc(as('payer'), 'paymentMappings/nullUrl'), { mtnsLabel: 'ג', registrationUrl: null }));
  await assertSucceeds(updateDoc(doc(as('payer'), 'paymentMappings/okUrl'), { price: 290 }));
  await assertFails(setDoc(doc(as('payer'), 'paymentMappings/bad'), { registrationUrl: 'https://evil.example/pay' }));
  await assertFails(setDoc(doc(as('payer'), 'paymentMappings/bad2'), { registrationUrl: 'https://www.hugim.org.il.evil.example/' }));
  await assertFails(updateDoc(doc(as('payer'), 'paymentMappings/okUrl'), { registrationUrl: 'javascript:alert(1)' }));
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'paymentMappings/legacy'), { registrationUrl: 'http://old.example/x', price: 1 }));
  await assertSucceeds(updateDoc(doc(as('payer'), 'paymentMappings/legacy'), { price: 2 }));
  await assertFails(updateDoc(doc(as('payer'), 'paymentMappings/legacy'), { registrationUrl: 'https://evil.example/pay' }));
  await assertSucceeds(deleteDoc(doc(as('payer'), 'paymentMappings/okUrl')));
});

// ===== בדיקת אבטחה 11.12.2026: אוספים ומקרים שעוד לא נבדקו =====
await env.withSecurityRulesDisabled(async (c) => {
  const d = c.firestore();
  await setDoc(doc(d, 'users/msgr'), { role: 'Coach', name: 'מאמן עם הודעות', permissions: ['sendMessages'] });
  await setDoc(doc(d, 'cancellations/cA'), { groupId: 'gA', date: '2026-12-20' });
  await setDoc(doc(d, 'cancellations/cB'), { groupId: 'gB', date: '2026-12-20' });
  await setDoc(doc(d, 'announcements/an1'), { authorUid: 'admin1', text: 'הודעה' });
  await setDoc(doc(d, 'reminders/r1'), { text: 'תזכורת' });
  await setDoc(doc(d, 'adminTasks/t1'), { text: 'משימה' });
  await setDoc(doc(d, 'auditLog/l1'), { at: 'x' });
  await setDoc(doc(d, 'system/boardOwner'), { hash: 'abc' });
  await setDoc(doc(d, 'system/paymentSnapshot'), { at: 'x' });
});

console.log('\n— משתמשים: אין העלאת הרשאות עצמית —');
await t('מאמן לא הופך את עצמו למנהל', () => assertFails(updateDoc(doc(as('coachA'), 'users/coachA'), { role: 'Admin' })));
await t('צופה לא הופך את עצמו למאמן', () => assertFails(updateDoc(doc(as('viewer1'), 'users/viewer1'), { role: 'Coach' })));
await t('משתמש כן מעדכן רק את טוקן ההתראות של עצמו', () => assertSucceeds(updateDoc(doc(as('coachA'), 'users/coachA'), { fcmToken: 'tok' })));
await t('טוקן התראות יחד עם תפקיד — נחסם', () => assertFails(updateDoc(doc(as('coachA'), 'users/coachA'), { fcmToken: 'tok2', role: 'Admin' })));
await t('לא מעדכן טוקן התראות של משתמש אחר', () => assertFails(updateDoc(doc(as('coachA'), 'users/coachB'), { fcmToken: 'tok' })));
await t('מאמן לא יוצר משתמש חדש', () => assertFails(setDoc(doc(as('coachA'), 'users/newStaff'), { role: 'Admin', name: 'x' })));
await t('מאמן לא מוחק משתמש', () => assertFails(deleteDoc(doc(as('coachA'), 'users/coachB'))));
await t('זר מחובר לא קורא שחקנים ונוכחות', async () => { await assertFails(getDocs(collection(stranger(), 'players'))); await assertFails(getDocs(collection(stranger(), 'attendance'))); await assertFails(getDoc(doc(stranger(), 'players/p1'))); });
await t('בלי התחברות לא קוראים שחקנים, נוכחות ומשתמשים', async () => { await assertFails(getDoc(doc(anon(), 'players/p1'))); await assertFails(getDocs(collection(anon(), 'attendance'))); await assertFails(getDocs(collection(anon(), 'users'))); });

console.log('\n— קבוצות —');
await t('מאמן כן עורך את שם הקבוצה שלו', () => assertSucceeds(updateDoc(doc(as('coachA'), 'groups/gA'), { name: 'קבוצה א חדשה' })));
await t('מאמן לא מוסיף מאמן לקבוצה שלו', () => assertFails(updateDoc(doc(as('coachA'), 'groups/gA'), { coachIds: ['coachA', 'coachB'] })));
await t('מאמן לא מעביר את הקבוצה שלו למאמן אחר', () => assertFails(updateDoc(doc(as('coachA'), 'groups/gA'), { coachId: 'coachB' })));
await t('מאמן לא משתלט על קבוצה של אחר', () => assertFails(updateDoc(doc(as('coachA'), 'groups/gB'), { coachIds: ['coachB', 'coachA'] })));
await t('מאמן לא יוצר ולא מוחק קבוצה', async () => { await assertFails(setDoc(doc(as('coachA'), 'groups/gNew'), { name: 'x', coachId: 'coachA' })); await assertFails(deleteDoc(doc(as('coachA'), 'groups/gB'))); });
await t('צופה שנשאר ב-coachIds לא עורך את הקבוצה', () => assertFails(updateDoc(doc(as('viewerCoach'), 'groups/gV'), { name: 'x' })));

console.log('\n— שחקנים של קבוצה אחרת —');
await t('מאמן לא יוצר שחקן בקבוצה של אחר', () => assertFails(setDoc(doc(as('coachA'), 'players/inB'), { name: 'ילד', groupId: 'gB', isActive: true })));
await t('מאמן לא עורך שחקן בקבוצה של אחר', () => assertFails(updateDoc(doc(as('coachA'), 'players/p2'), { parentPhone: '0500000099' })));
await t('בעל הרשאת תשלומים לא משנה טלפון של שחקן', () => assertFails(updateDoc(doc(as('payer'), 'players/p1'), { parentPhone: '0500000098' })));
await t('מאמן לא מוחק רשומת נוכחות', () => assertFails(deleteDoc(doc(as('coachA'), A1))));

console.log('\n— ביטולי אימונים —');
await t('מאמן כן מבטל אימון בקבוצה שלו', () => assertSucceeds(setDoc(doc(as('coachA'), 'cancellations/cA2'), { groupId: 'gA', date: '2026-12-21' })));
await t('מאמן לא מבטל אימון בקבוצה של אחר', () => assertFails(setDoc(doc(as('coachA'), 'cancellations/cB2'), { groupId: 'gB', date: '2026-12-21' })));
await t('מאמן לא מעביר ביטול שלו לקבוצה אחרת', () => assertFails(updateDoc(doc(as('coachA'), 'cancellations/cA'), { groupId: 'gB' })));
await t('מאמן לא מוחק ביטול של קבוצה אחרת', () => assertFails(deleteDoc(doc(as('coachA'), 'cancellations/cB'))));
await t('מאמן כן מחזיר אימון שביטל בקבוצה שלו', () => assertSucceeds(deleteDoc(doc(as('coachA'), 'cancellations/cA2'))));
await t('בלי התחברות לא קוראים ביטולים', () => assertFails(getDocs(collection(anon(), 'cancellations'))));

console.log('\n— הודעות המועדון —');
await t('בעל הרשאת הודעות כן כותב הודעה בשמו', () => assertSucceeds(setDoc(doc(as('msgr'), 'announcements/an2'), { authorUid: 'msgr', text: 'שלום' })));
await t('לא כותב הודעה בשם של מישהו אחר', () => assertFails(setDoc(doc(as('msgr'), 'announcements/an3'), { authorUid: 'admin1', text: 'מזויף' })));
await t('מאמן בלי הרשאת הודעות לא כותב', () => assertFails(setDoc(doc(as('coachB'), 'announcements/an4'), { authorUid: 'coachB', text: 'x' })));
await t('לא עורך ולא מוחק הודעה של אחר', async () => { await assertFails(updateDoc(doc(as('msgr'), 'announcements/an1'), { text: 'שונה' })); await assertFails(deleteDoc(doc(as('msgr'), 'announcements/an1'))); });
await t('לא משנה את הכותב של הודעה שלו לאחר', () => assertFails(updateDoc(doc(as('msgr'), 'announcements/an2'), { authorUid: 'admin1' })));
await t('בלי התחברות לא קוראים הודעות', () => assertFails(getDocs(collection(anon(), 'announcements'))));

console.log('\n— תזכורות, משימות מנהל ויומן —');
await t('מאמן לא קורא ולא כותב תזכורות', async () => { await assertFails(getDocs(collection(as('coachA'), 'reminders'))); await assertFails(setDoc(doc(as('coachA'), 'reminders/r2'), { text: 'x' })); });
await t('מנהל כן קורא תזכורות', () => assertSucceeds(getDocs(collection(as('admin1'), 'reminders'))));
await t('מאמן לא קורא ולא כותב משימות מנהל', async () => { await assertFails(getDocs(collection(as('coachA'), 'adminTasks'))); await assertFails(setDoc(doc(as('coachA'), 'adminTasks/t2'), { text: 'x' })); });
await t('אף אחד לא משנה או מוחק את היומן, גם לא מנהל', async () => { await assertFails(updateDoc(doc(as('admin1'), 'auditLog/l1'), { at: 'y' })); await assertFails(deleteDoc(doc(as('admin1'), 'auditLog/l1'))); await assertFails(getDocs(collection(as('coachA'), 'auditLog'))); });

console.log('\n— מסמך הבעלים במערכת —');
await t('בעל הרשאת תשלומים לא קורא את system/boardOwner', () => assertFails(getDoc(doc(as('payer'), 'system/boardOwner'))));
await t('בעל הרשאת תשלומים לא כותב את system/boardOwner', () => assertFails(setDoc(doc(as('payer'), 'system/boardOwner'), { hash: 'mine' })));
await t('בעל הרשאת תשלומים לא דורס מסמך מערכת שהסקריפט כותב', () => assertFails(setDoc(doc(as('payer'), 'system/paymentSnapshot'), { at: 'fake' })));
await t('מאמן בלי הרשאת תשלומים לא קורא מסמכי מערכת', () => assertFails(getDoc(doc(as('coachA'), 'system/paymentSync'))));

console.log('\n— אוסף לא מוכר —');
await t('עותק צפייה של תחרות: כל אחד קורא מסמך בודד, רק מי שמנהל תחרויות כותב', async () => {
  await assertSucceeds(setDoc(doc(as('coachA'), 'tournamentsPublic/t1'), { state: '{}', name: 'מחנה' }));
  await assertSucceeds(getDoc(doc(anon(), 'tournamentsPublic/t1')));
  await assertFails(getDocs(collection(anon(), 'tournamentsPublic')));
  await assertFails(setDoc(doc(anon(), 'tournamentsPublic/t1'), { state: '{}' }));
  await assertFails(setDoc(doc(as('parent1'), 'tournamentsPublic/t1'), { state: '{}' }));
  await assertFails(deleteDoc(doc(as('coachNoComp'), 'tournamentsPublic/t1')));
});
await t('חסום לחלוטין', () => assertFails(setDoc(doc(as('admin1'), 'somethingNew/x'), { a: 1 })));

console.log(`\n${pass} עברו, ${fail} נכשלו`);
await env.cleanup();
process.exit(fail ? 1 : 0);
