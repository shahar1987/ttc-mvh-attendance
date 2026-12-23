export const NEW_ATTENDANCE_URL = "https://ttc-mvh-attend-host-261222.web.app/";
export function isLegacyAttendanceHost(location) {
  return !!location &&
    location.protocol === "https:" &&
    location.hostname === "shahar1987.github.io" &&
    (location.pathname === "/ttc-mvh-attendance" || location.pathname.startsWith("/ttc-mvh-attendance/"));
}
// This is a UI transition gate ONLY; do not treat it as server access control.
// Auth/data/cache/sync do not belong in this function. Existing signed-in clients stay open.
export function transitionState(location, authUser, booting) {
  if (booting || authUser === undefined) return "loading";
  if (!isLegacyAttendanceHost(location)) return "normal";
  return authUser ? "active-warning" : "login-closed";
}
