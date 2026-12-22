// 🎙️ הודעה קולית לבעלים בוואטסאפ (הגרסה החינמית של "ג'רביס מתקשר", 27.11: בלי Twilio ובלי ElevenLabs).
// מופעל מ-GitHub (voice-note.yml) עם text. הקול: edge-tts, he-IL-HilaNeural (קול נשי של שולה, שלום ביקש 27.11) — חינמי, בלי מפתח.
// כאן אין סודות וואטסאפ: הקובץ (ogg/opus) נשמר ב-agentReports/voice_<id> והפריט נכנס ל-outboxQueue עם voice=<id>.
// ה-worker שולח אותו כהודעה קולית תוך רבע שעה (deliverOutbox). חלון 24 השעות של Meta סגור — יוצא הטקסט בתבנית, בלי קול.
// הקלט נקרא מקובץ האירוע ולא מ-env, כדי שלא יודפס ביומן הציבורי. היומן מדפיס רק מספרים.
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";

export const MAX_CHARS = 1500; // ~2 דקות דיבור, ~300KB בתור base64 — מתחת למגבלת המסמך של Firestore
export const MAX_BYTES = 700_000;

// טקסט לדיבור: בלי קישורים, אימוג'י, כוכביות וסימני רשימה, שלא יוקראו בקול
export function speakable(text) {
  return String(text || "")
    .replace(/https?:\S+/g, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/[*_~`#>|]/g, "")
    .replace(/^\s*(?:[-•]|\d+[.)])\s+/gm, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim()
    .slice(0, MAX_CHARS);
}

export function voiceItem({ id, at, text }) {
  const first = String(text).replace(/\s+/g, " ").trim();
  return { id, from: "voice", key: "voice", at, text: `🎙️ ${first}`.slice(0, 3500), voice: id, templateParam: first.slice(0, 900) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  throw Error("External voice generation disabled: arbitrary text may contain personal information");
}
