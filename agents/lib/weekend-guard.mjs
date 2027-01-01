// Jerusalem calendar, independent of host timezone and UTC cron.
const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit" });
export function localDate(now = new Date()) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(now)).map(x => [x.type,x.value]));
  return {day: `${p.year}-${p.month}-${p.day}`, weekday:p.weekday};
}
export function workingDay(now = new Date()) {
  try { return !["Fri","Sat"].includes(localDate(now).weekday); } catch { return false; }
}
export function allowedDay(approvedDate, now = new Date()) {
  return workingDay(now) && typeof approvedDate === "string" && approvedDate === localDate(now).day;
}
export function requireDay(approvedDate, now = new Date()) {
  if (!allowedDay(approvedDate,now)) throw Error("outbound paused: weekend or stale approval date; no send");
}
export function queueAllowed(item, now = new Date()) {
  if (!item || typeof item.at !== "string" || !Number.isFinite(Date.parse(item.at))) return false;
  return Date.parse(item.at) <= +new Date(now) && allowedDay(localDate(item.at).day,now);
}
export function outboundModeAllowed(mode, approvedDate, now = new Date()) {
  if (mode === "send" || mode === "batch") return allowedDay(approvedDate,now);
  return true; // inbox, keepalive, check, pair, selftest not outgoing training messages
}
