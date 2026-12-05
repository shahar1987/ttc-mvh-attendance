// תיקון חד-פעמי: אבירם אלבו במחנה החנוכה הוא ההורה של און אלבו. הרשומה מקבלת את שם הילד והטלפון של הרשומה הראשית; המספר של אבירם נשמר ב-altPhone.
import { firestore } from "../agents/lib/firebase.mjs";
const db = firestore();
const [c, m] = await Promise.all(["rXfnqGXm2j2YcwpBNePO", "RNR27ExAf6VA7FOJv062"].map((id) => db.collection("players").doc(id).get()));
if (c.data().name !== "אבירם אלבו" || m.data().name !== "און אלבו") throw new Error("unexpected names, stopping");
await c.ref.update({ name: m.data().name, parentPhone: m.data().parentPhone, parentName: "אבירם", altPhone: c.data().parentPhone });
console.log("fix: 1 camp record aligned");
