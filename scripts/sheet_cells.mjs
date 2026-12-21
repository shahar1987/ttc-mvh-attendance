// עזרי תאים לגיליונות (uniform_sheet.mjs, status_sheet.mjs). הועברו מ-export_event_signups.mjs שהוסר (21.12.2026).

const toDate = (v) => (!v ? new Date(0) : typeof v.toDate === "function" ? v.toDate() : new Date(v));

// dd/mm/yyyy HH:MM בשעון ישראל
export function israelTime(v) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jerusalem", day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(toDate(v)).map((x) => [x.type, x.value]),
  );
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

// טקסט שמתחיל ב- = + - @ או טאב נפתח בגיליון כנוסחה — מוסיפים גרש
export const safeCell = (v) => (typeof v === "string" && /^[=+\-@\t]/.test(v) ? "'" + v : v);
