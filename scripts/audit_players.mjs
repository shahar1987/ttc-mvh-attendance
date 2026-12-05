// תיקון חד-פעמי: שמות ברשומות מחנה החנוכה מיושרים לשם ברשומה הראשית (אותו ילד, אותו טלפון), ומחיקת לשונית הבדיקה.
import { createRequire } from "node:module";
import { firestore } from "../agents/lib/firebase.mjs";
import { SHEET_ID } from "./status_sheet.mjs";
const { JWT } = createRequire(new URL("../agents/package.json", import.meta.url))("google-auth-library");
const FIX = { CK66KKa1slSYlCNyIVUY: "KTxhhyo2ggJ304Rgmbpr", iIHcL85UZZi7PEKcaXGL: "IfBqc3CiEDOhXxB61ISg", m0MAxCpPq3wP9FsGfwGy: "WzweJjADTWkQLqrG1ePp" };
const db = firestore();
let n = 0;
for (const [camp, main] of Object.entries(FIX)) {
  const [c, m] = await Promise.all([db.collection("players").doc(camp).get(), db.collection("players").doc(main).get()]);
  if (c.data().parentPhone !== m.data().parentPhone) throw new Error("phone mismatch, stopping");
  await c.ref.update({ name: m.data().name });
  n++;
}
const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "{}");
const { token } = await new JWT({ email: sa.client_email, key: sa.private_key, scopes: ["https://www.googleapis.com/auth/spreadsheets"] }).getAccessToken();
const h = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
const meta = await (await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties`, { headers: h })).json();
const tab = meta.sheets.find((s) => s.properties.title === "בדיקה 05-12");
if (tab) await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`, { method: "POST", headers: h, body: JSON.stringify({ requests: [{ deleteSheet: { sheetId: tab.properties.sheetId } }] }) });
console.log(`fix: ${n} names aligned, audit tab ${tab ? "removed" : "not found"}`);
