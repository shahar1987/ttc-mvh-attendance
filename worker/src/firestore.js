// Firestore דרך REST, עם אותו service account של הסוכנים (ב-Worker אין firebase-admin).
// ה-service account עוקף את חוקי Firestore — לכן הבוט נוגע רק במה שכתוב כאן.

let cached = { token: "", exp: 0 };

const b64url = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlText = (s) => b64url(new TextEncoder().encode(s));

// בקשת כניסה אחת משותפת: משימות שרצות במקביל מחכות לאותה בקשה. בלי זה כל משימה (עד 14 ב-cron) ביקשה כניסה משלה,
// והריצה חרגה ממגבלת 50 הבקשות של ה-worker ונקטעה בשקט (30.10).
let pending = null;
export async function accessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  if (cached.token && cached.exp - 60 > now) return cached.token;
  pending ??= fetchToken(sa, now).finally(() => (pending = null));
  return pending;
}
async function fetchToken(sa, now) {
  const header = b64urlText(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64urlText(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit", // identitytoolkit — לאימייל של חשבון ההתחברות (dashboard.js)
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${claims}`));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${header}.${claims}.${b64url(sig)}`,
  });
  const j = await res.json();
  if (!res.ok) throw new Error(`Google auth failed: ${j.error_description || res.status}`);
  cached = { token: j.access_token, exp: now + j.expires_in };
  return cached.token;
}

// ערך מיוחד ל-merge: מוחק את השדה (כמו deleteField באפליקציה) — השדה נכנס ל-updateMask בלי ערך
export const DELETE = Symbol("delete");

export function toValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toValue(x)])) } };
}

export function fromValue(v) {
  if (!v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("nullValue" in v) return null;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(fromValue);
  if ("mapValue" in v) return fromFields(v.mapValue.fields);
  return null;
}
const fromFields = (f = {}) => Object.fromEntries(Object.entries(f).map(([k, x]) => [k, fromValue(x)]));
const docOut = (d) => ({ id: d.name.split("/").pop(), ...fromFields(d.fields) });

const quote = (k) => "`" + k + "`";
const maskOf = (data) => Object.keys(data).map((k) => `updateMask.fieldPaths=${encodeURIComponent(quote(k))}`).join("&");
const fieldsOf = (data) => Object.fromEntries(Object.entries(data).filter(([, v]) => v !== DELETE).map(([k, v]) => [k, toValue(v)]));
const bodyOf = (data) => JSON.stringify({ fields: fieldsOf(data) });

// 429/503 מגוגל = עומס רגעי ("exceeded their maximum bandwidth for writes", 2026-10-25) — מחכים ומנסים שוב, כמו שגוגל מבקשים.
// סה"כ עד ~4.5 שניות, מתחת למגבלת ה-22 שניות של handle.
export const BACKOFF_MS = [500, 1500, 2500];
export async function fetchRetry(url, init, waits = BACKOFF_MS) {
  for (let i = 0; ; i++) {
    const res = await fetch(url, init);
    if (![429, 503].includes(res.status) || i >= waits.length) return res;
    await new Promise((r) => setTimeout(r, waits[i] * (0.75 + Math.random() / 2)));
  }
}

export function db(env) {
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const root = `projects/${sa.project_id}/databases/(default)/documents`;
  const base = `https://firestore.googleapis.com/v1/${root}`;
  const call = async (url, init = {}) => {
    const res = await fetchRetry(url, {
      ...init,
      headers: { Authorization: `Bearer ${await accessToken(sa)}`, "Content-Type": "application/json" },
    });
    if (res.status === 404) return null;
    const j = await res.json();
    if (!res.ok) throw new Error(`Firestore ${res.status}: ${j.error?.message || ""}`);
    return j;
  };
  return {
    // האימייל של חשבון ההתחברות (Firebase Auth) לפי uid — מסמך המשתמש באפליקציה לא תמיד שומר אימייל
    async authEmail(uid) {
      const j = await call(`https://identitytoolkit.googleapis.com/v1/projects/${sa.project_id}/accounts:lookup`, { method: "POST", body: JSON.stringify({ localId: [uid] }) });
      return String(j?.users?.[0]?.email || "");
    },
    async get(path) {
      const j = await call(`${base}/${path}`);
      return j ? docOut(j) : null;
    },
    // מיזוג: מעדכן רק את השדות שנשלחו (כמו setDoc עם merge באפליקציה). ערך DELETE מוחק את השדה.
    async merge(path, data) {
      await call(`${base}/${path}?${maskOf(data)}`, { method: "PATCH", body: bodyOf(data) });
    },
    // כמו get, וגם updateTime — לכתיבה מותנית
    async getDoc(path) {
      const j = await call(`${base}/${path}`);
      return j ? { data: docOut(j), updateTime: j.updateTime || null } : null;
    },
    // כתיבה מותנית: מצליחה רק אם המסמך לא השתנה מאז updateTime (או, כש-updateTime ריק, רק אם עוד לא קיים).
    // מחזיר false כשמישהו אחר כתב בינתיים — ואז קוראים מחדש ומנסים שוב (ראו update).
    async mergeIf(path, data, updateTime) {
      // דרך documents:commit — התנאי (currentDocument) עובר בגוף ה-JSON, בפורמט שגם הענן וגם האמולטור מקבלים
      const res = await fetchRetry(`${base}:commit`, {
        method: "POST",
        headers: { Authorization: `Bearer ${await accessToken(sa)}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          writes: [
            {
              update: { name: `${root}/${path}`, fields: fieldsOf(data) },
              updateMask: { fieldPaths: Object.keys(data).map(quote) },
              currentDocument: updateTime ? { updateTime } : { exists: false },
            },
          ],
        }),
      });
      if (res.ok) return true;
      const j = await res.json().catch(() => ({}));
      const e = Array.isArray(j) ? j[0]?.error : j.error; // האמולטור מחזיר לפעמים מערך
      if ([400, 404, 409].includes(res.status) && ["FAILED_PRECONDITION", "ALREADY_EXISTS", "NOT_FOUND", "ABORTED"].includes(e?.status)) return false;
      throw new Error(`Firestore ${res.status}: ${e?.message || ""}`);
    },
    // קריאה-שינוי-כתיבה בלי לדרוס כתיבה מקבילה: fn(data הנוכחי, או {} אם אין) מחזיר את השדות לכתוב,
    // או null כדי לא לכתוב כלום. אם מישהו כתב בינתיים — קוראים שוב ומריצים את fn מחדש.
    async update(path, fn, tries = 6) {
      for (let i = 0; i < tries; i++) {
        const cur = await this.getDoc(path);
        const patch = await fn(cur ? cur.data : {}, !!cur);
        if (!patch) return null;
        if (await this.mergeIf(path, patch, cur?.updateTime || null)) return patch;
      }
      throw new Error(`Firestore: ${path} השתנה שוב ושוב במקביל — לא נשמר`);
    },
    async list(collection) {
      const out = [];
      let token = "";
      do {
        const j = await call(`${base}/${collection}?pageSize=300${token ? `&pageToken=${token}` : ""}`);
        (j?.documents || []).forEach((d) => out.push(docOut(d)));
        token = j?.nextPageToken || "";
      } while (token);
      return out;
    },
    async where(collection, field, value, op = "EQUAL") {
      const j = await call(`${base}:runQuery`, {
        method: "POST",
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: collection }],
            where: { fieldFilter: { field: { fieldPath: field }, op, value: toValue(value) } },
          },
        }),
      });
      return (j || []).filter((r) => r.document).map((r) => docOut(r.document));
    },
  };
}
