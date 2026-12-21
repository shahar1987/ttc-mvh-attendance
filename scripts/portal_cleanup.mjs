// מחיקה חד-פעמית של כל הנתונים של לוח המועדון (הפורטל) ומרוץ העגור — שלום ביקש "למחוק הכל" ב-21.12.2026.
// מוחק את האוספים של הלוח, ואת חשבונות הכניסה (Firebase Auth) של מי שנרשם בלוח בלבד:
// לא נוגע במי שיש לו פרופיל צוות (users/{uid}) או סיסמה. system/boardOwner נשאר — טופס ההצטרפות משתמש בו.
// ליומן — רק מספרים.
//   FIREBASE_SERVICE_ACCOUNT=... CONFIRM=delete-portal node scripts/portal_cleanup.mjs
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { firestore, loadAll } from "../agents/lib/firebase.mjs";

const { getAuth } = createRequire(new URL("../agents/package.json", import.meta.url))("firebase-admin/auth");

export const COLLECTIONS = [
  "boardMembers", "boardMemberMatches", "eventSignups", "eventSignupExports", "pushTokens",
  "boardPublic", "boardPosts", "boardImages", "boardVisits", "boardManagers", "pushRequests",
];

// חשבון נמחק רק אם הוא של הלוח בלבד: אין פרופיל צוות ואין סיסמה
export const portalOnly = (user, staffIds) =>
  !!user && !staffIds.has(user.uid) && !(user.providerData || []).some((p) => p.providerId === "password");

async function main() {
  if (process.env.CONFIRM !== "delete-portal") throw new Error("CONFIRM=delete-portal חסר");
  const db = firestore(), auth = getAuth();
  const [members, signups, staff] = await Promise.all([loadAll(db, "boardMembers"), loadAll(db, "eventSignups"), loadAll(db, "users")]);
  const staffIds = new Set(staff.map((u) => u.id));
  const uids = [...new Set([...members.map((m) => m.id), ...signups.map((s) => s.uid).filter(Boolean)])];

  let authDeleted = 0, authKept = 0;
  for (let i = 0; i < uids.length; i += 100) {
    const { users } = await auth.getUsers(uids.slice(i, i + 100).map((uid) => ({ uid })));
    const drop = users.filter((u) => portalOnly(u, staffIds)).map((u) => u.uid);
    authKept += users.length - drop.length;
    if (drop.length) authDeleted += (await auth.deleteUsers(drop)).successCount;
  }

  for (const name of COLLECTIONS) {
    const n = (await db.collection(name).count().get()).data().count;
    await db.recursiveDelete(db.collection(name));
    console.log(`${name}: ${n} deleted`);
  }
  await db.doc("system/gamedayPush").delete();
  console.log(`auth: ${authDeleted} portal accounts deleted, ${authKept} kept (staff or password)`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("portal cleanup failed: " + (err.message || err));
    process.exit(1);
  });
}
