// מחבר שני כרטיסים של אותו שחקן בשתי קבוצות (9.12): הכרטיס החדש (to) מקבל את הטלפון ושם ההורה
// של הכרטיס הוותיק (from), והוותיק מקבל את השם של החדש. כך playerPersonKey זהה, ודוח השחקן
// מאחד את הנוכחות משתי הקבוצות. לא נוגע בנוכחות. החדש מסומן welcomeSentAt — הוא לא שחקן חדש במועדון.
// הפרמטרים הם מזהי מסמכים בלבד, והפלט מספרים בלבד (הריפו ציבורי).
import { firestore } from "../agents/lib/firebase.mjs";

const [fromId, toId] = [process.env.FROM_ID, process.env.TO_ID].map((x) => String(x || "").trim());
if (!/^[A-Za-z0-9_]{5,60}$/.test(fromId) || !/^[A-Za-z0-9_]{5,60}$/.test(toId) || fromId === toId) throw new Error("bad ids");
const db = firestore();
const [fRef, tRef] = [fromId, toId].map((id) => db.collection("players").doc(id));
const [f, t] = (await Promise.all([fRef.get(), tRef.get()])).map((d) => d.data());
if (!f || !t || f.deleted || t.deleted) throw new Error("player missing or deleted");
if (!f.parentPhone) throw new Error("source has no phone");
if (t.parentPhone && t.parentPhone !== f.parentPhone) throw new Error("target already has a different phone");
const name = (t.name || "").trim();
if (!name) throw new Error("target has no name");
const b = db.batch();
b.update(tRef, { parentPhone: f.parentPhone, ...(f.parentName && !t.parentName ? { parentName: f.parentName } : {}), ...(t.welcomeSentAt ? {} : { welcomeSentAt: new Date().toISOString() }) });
if ((f.name || "").trim() !== name) b.update(fRef, { name });
await b.commit();
console.log("linked 1 player across 2 groups (attendance untouched)");
