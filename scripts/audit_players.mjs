// בדיקה חד-פעמית: מעתיק את כל מסמכי השחקנים ללשונית פרטית בגיליון הבקרה. ביומן רק מספרים.
import { createRequire } from "node:module";
import { firestore, loadAll } from "../agents/lib/firebase.mjs";
import { SHEET_ID } from "./status_sheet.mjs";
const { JWT } = createRequire(new URL("../agents/package.json", import.meta.url))("google-auth-library");
const TAB = "בדיקה 05-12";
const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "{}");
const { token } = await new JWT({ email: sa.client_email, key: sa.private_key, scopes: ["https://www.googleapis.com/auth/spreadsheets"] }).getAccessToken();
const api = (p, body) => fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}${p}`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => { if (!r.ok) throw new Error(`${r.status}`); return r.json(); });
const db = firestore();
const [players, groups] = await Promise.all([loadAll(db, "players"), loadAll(db, "groups")]);
const g = new Map(groups.map((x) => [x.id, x]));
const rows = [["id", "name", "group", "groupState", "isActive", "deleted", "trial", "parentPhone", "phone", "parentName", "createdAt", "notPaying"]];
for (const p of players) {
  const gr = g.get(p.groupId);
  rows.push([p.id, p.name || "", gr ? gr.name : p.groupId || "", !p.groupId ? "none" : !gr ? "missing" : gr.deleted ? "deleted" : "ok", String(p.isActive), String(!!p.deleted), String(!!p.trial), p.parentPhone || "", p.phone || "", p.parentName || "", String(p.createdAt?.toDate?.()?.toISOString?.() || p.createdAt || ""), String(p.notPaying ?? "")]);
}
await api(":batchUpdate", { requests: [{ addSheet: { properties: { title: TAB } } }] }).catch(() => {});
await api(`/values/${encodeURIComponent(`'${TAB}'!A1`)}:append?valueInputOption=RAW`, { values: rows });
console.log(`audit: ${players.length} player docs, ${groups.length} groups written`);
