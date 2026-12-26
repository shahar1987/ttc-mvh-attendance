import { NEW_ATTENDANCE_URL, isLegacyAttendanceHost, transitionState } from "./old-host-cutover.mjs";
function LegacyAttendanceClosed() {
  return e.createElement("main", { dir: "rtl", className: "hm-login min-h-screen flex flex-col justify-center px-6 py-10 text-center" },
    e.createElement("img", { src: "./logo.png", alt: "", className: "w-24 h-24 rounded-2xl bg-white mx-auto mb-4 object-contain p-1.5" }),
    e.createElement("h1", { className: "text-white text-xl font-bold mb-4" }, "עברנו לכתובת חדשה"),
    e.createElement("p", { className: "text-white text-sm leading-relaxed mb-4" }, "הכניסה החדשה לאתר הישן נסגרה. היכנסו לאפליקציית הנוכחות המוגנת בכתובת החדשה."),
    e.createElement("p", { className: "text-blue-200 text-sm leading-relaxed mb-5" }, "אם קיימים סימוני נוכחות שטרם סונכרנו במכשיר אחר, אל תמחקו את האפליקציה הישנה לפני אישור הסנכרון."),
    e.createElement("a", { href: NEW_ATTENDANCE_URL, className: "block bg-white rounded-xl py-4 px-4 font-bold text-blue-950" }, "כניסה לאפליקציה החדשה"));
}
function LegacyAttendanceActiveNotice() {
  return e.createElement("aside", { role: "status", className: "bg-amber-50 border-b border-amber-300 px-4 py-2 text-sm text-slate-800 no-print" },
    e.createElement("p", { className: "font-bold" }, "עברנו לכתובת מוגנת חדשה"),
    e.createElement("p", { className: "text-xs leading-relaxed" }, "אפשר לסיים כאן סימוני נוכחות ולסנכרן. אל תתנתקו או תמחקו את היישום הישן עד שהשמירה אושרה בענן."),
    e.createElement("a", { href: NEW_ATTENDANCE_URL, target: "_blank", rel: "noopener noreferrer", className: "text-blue-800 underline font-bold" }, "פתחו את האפליקציה החדשה"));
}
// One entry per session and player. Only the supplied, role-scoped data is used.
function hermonSessions(groups, players, records, cancellations, date) {
  const day = new Date(date + "T12:00:00Z").getUTCDay();
  const slots = new Map();
  for (const group of groups) {
    if (!Y(group) || !group.days.includes(day) || (group.createdDate && group.createdDate > date)) continue;
    slots.set(group.id, { group, cancelled: !!findCancellation(cancellations, group.id, date), marks: new Map() });
  }
  for (const player of players) {
    if (player.isActive && !player.deleted && !player.trial)
      slots.get(player.groupId)?.marks.set(player.id, null);
  }
  for (const rec of records) {
    if (rec.date !== date || !["Present", "Absent"].includes(rec.status)) continue;
    const slot = slots.get(rec.groupId);
    if (slot && !slot.cancelled && slot.marks.has(rec.playerId)) slot.marks.set(rec.playerId, rec.status);
  }
  return [...slots.values()].map(({ group, marks, cancelled }) => {
    const values = [...marks.values()];
    const size = values.length, left = values.filter((v) => !v).length;
    return { group, cancelled, size, left, absentIds: new Set([...marks].filter(([, mark]) => mark === "Absent").map(([id]) => id)), done: !cancelled && size > 0 && !left,
      here: values.filter((v) => v === "Present").length };
  }).sort((a, b) => (a.group.startTime || "99:99").localeCompare(b.group.startTime || "99:99") ||
    a.group.name.localeCompare(b.group.name, "he"));
}

function hermonOffset(date, delta) {
  return new Date(Date.parse(date + "T12:00:00Z") + delta * 86400000).toISOString().slice(0, 10);
}

function hermonTime() {
  return new Intl.DateTimeFormat("en-GB", { timeZone: IL_TZ, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).format(new Date());
}

function hermonFocus(slots, time) {
  const live = (s) => s.group.startTime && s.group.startTime <= time && s.group.endTime > time;
  const pending = slots.filter((s) => !s.done);
  const slot = pending.find(live) || pending.find((s) => s.group.startTime > time) ||
    pending[0] || slots.find(live) || slots[slots.length - 1];
  const title = !slot ? "לוח האימונים" : slot.done ? "הנוכחות נשמרה" :
    live(slot) ? "אימון עכשיו" : slot.group.startTime > time ? "האימון הבא" : "נוכחות להשלמה";
  return { slot, title };
}

function HermonList({ slots, date, today, open, readOnly }) {
  const h = e.createElement;
  return h("div", { className: "hm-list" }, slots.length ? slots.map((s) => {
    const { group: g, cancelled, size, left, here, done } = s;
    const future = date > today, pending = !future && !done && !cancelled && !readOnly;
    const state = cancelled ? "בוטל" : future ? "מתוכנן" : done ? here + "/" + size + " הגיעו"
      : left && left < size ? left + " לסימון" : readOnly ? "טרם דווח" : size ? "לסימון" : "לצפייה";
    return h("button", { key: g.id, type: "button", disabled: future, className: "hm-row",
      onClick: () => open(g.id, date) },
      h("span", { className: "hm-hours", dir: "ltr" }, h("b", null, g.startTime || "—"), g.endTime),
      h("span", { className: "hm-name" }, h("b", null, g.name), g.location),
      h("span", { className: pending ? "hm-pending" : "" }, state),
      !future && h(HermonArrow, { size: 16, "aria-hidden": true }));
  }) : h("p", { className: "p-5 text-center text-slate-500" }, "אין אימונים ביום הזה"));
}

function HermonWeek({ groups, players, records, cancellations, open, close, readOnly }) {
  const today = E(), start = hermonOffset(today, -new Date(today + "T12:00:00Z").getUTCDay());
  const [date, pick] = b(today), dialog = e.useRef(null), h = e.createElement;
  j(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  return h("dialog", { ref: dialog, className: "hm-dialog", "aria-label": "יומן האימונים",
    onCancel: close, onClick: (ev) => { if (ev.target === dialog.current) close(); } },
    h("div", { className: "p-4" },
      h("div", { className: "hm-heading" }, h("h2", null, "יומן האימונים"),
        h("button", { type: "button", onClick: close, "aria-label": "סגירה" }, h(T, { size: 20 }))),
      h("div", { className: "hm-days" }, ie.map((name, i) => {
        const d = hermonOffset(start, i);
        return h("button", { key: d, type: "button", "aria-pressed": date === d, "aria-label": Ke(d),
          onClick: () => pick(d) }, name + "׳", h("b", null, Number(d.slice(-2))));
      })),
      h("h3", { className: "py-3 font-bold" }, Ke(date)),
      h(HermonList, { slots: hermonSessions(groups, players, records, cancellations, date), date, today,
        readOnly, open: (id, d) => { close(); open(id, d); } })));
}

function HermonDay({ profile, groups, players, attendance, records, cancellations, open, calendar, readOnly }) {
  const h = e.createElement, [detail, show] = b(null), [, tick] = b(0);
  j(() => {
    const timer = setInterval(() => tick((v) => v + 1), 60000);
    return () => clearInterval(timer);
  }, []);
  const date = E(), slots = hermonSessions(groups, players, records, cancellations, date);
  const valid = slots.filter((s) => !s.cancelled);
  const { slot, title } = hermonFocus(valid, hermonTime()), group = slot?.group;
  const absentKey = group && JSON.stringify([date, group.id]);
  const from = hermonOffset(date, -6), ids = new Set(groups.map((g) => g.id));
  const weekly = new Map();
  for (const r of attendance) {
    if (ids.has(r.groupId) && r.date >= from && r.date <= date)
      weekly.set(JSON.stringify([r.date, r.groupId, r.playerId]), r.status);
  }
  const total = weekly.size, present = [...weekly.values()].filter((v) => v === "Present").length;
  const size = valid.reduce((n, s) => n + s.size, 0), here = valid.reduce((n, s) => n + s.here, 0);
  const missing = valid.reduce((n, s) => n + s.left, 0), done = valid.filter((s) => s.done).length;
  const label = readOnly ? "צפייה בנוכחות" : slot?.done ? "לפרטי האימון" : "סימון נוכחות";
  const first = String(profile.name || "").trim().split(/\s+/)[0];
  const stats = [
    ["נוכחות השבוע", total ? Math.round(100 * present / total) + "%" : "—", null,
      total ? present + " הגעות מתוך " + total + " סימונים ב־7 הימים האחרונים, ללא היעדרויות מוצדקות" : "עדיין אין דיווחים בשבעת הימים האחרונים"],
    ["הגיעו היום", here, size, (size - missing - here) + " נעדרו · " + missing + " ללא סימון. כל השתתפות בקבוצה נספרת בנפרד, ללא שחקני ניסיון."],
    ["דיווחים מלאים", done, valid.length, "אימונים שבהם כל שחקני הסגל סומנו היום · " + (slots.length - valid.length) + " בוטלו"]
  ];
  return h("section", { className: "hm-day" },
    h("div", { className: "hm-heading" },
      h("div", null, h("h1", null, first ? "שלום, " + first : "שלום"), h("p", null, Ke(date))),
      h("button", { type: "button", "aria-label": "יומן האימונים", onClick: calendar }, h(ge, { size: 22 }))),
    h("div", { className: "hm-hero spin-home" },
      h("figure", { className: "spin-shot", "aria-hidden": true },
        h("img", { src: "./logo.png", alt: "" })),
      h("span", null, title),
      h("h2", null, group ? group.name : slots.length ? "אימוני היום בוטלו" : "יום ללא אימונים"),
      group && group.startTime && h("div", null, h(HermonClock, { size: 16 }), h("bdi", { dir: "ltr" }, [group.startTime,group.endTime].filter(Boolean).join("–"))),
      group?.location && h("div", null, h(HermonPin, { size: 16 }), group.location),
      slot?.size > 0 && h("div", { className: "spin-score" },
        h("strong", { dir: "ltr" }, slot.here, h("small", null, " / ", slot.size)),
        "הגיעו",
        slot.absentIds.size > 0 && h("button", { type: "button", "aria-expanded": detail === absentKey,
          onClick: () => show(detail === absentKey ? null : absentKey) }, slot.absentIds.size, " נעדרו", h(HermonArrow, { size: 16 })),
        slot.left > 0 && h("b", null, slot.left, " ללא סימון")),
      group && detail === absentKey && slot.absentIds.size > 0 && h("p", { className: "spin-names" },
        players.filter((p) => p.groupId === group.id && slot.absentIds.has(p.id)).map((p) => p.name).join(" · ")),
      slot?.size > 0 && h("div", { className: "spin-track", "aria-hidden": true },
        h("i", { style: { width: (slot.here / slot.size * 100) + "%" } })),
      h("button", { type: "button", className: "spin-action", onClick: group ? () => open(group.id, date) : calendar },
        h(group ? HermonCheck : ge, { size: 21 }), group ? label : "לכל השבוע",
        h("i", null, h(HermonArrow, { size: 25, "aria-hidden": true })))),
    h("div", { className: "hm-stats" },
      stats.map(([name, num, den], i) => h("button", { key: name, type: "button", "aria-expanded": detail === i,
        onClick: () => show(detail === i ? null : i) },
        h("strong", { dir: "ltr" }, num, den !== null && h("small", null, "/", den)), name)),
      Number.isInteger(detail) && h("p", null, stats[detail][3])),
    h("div", { className: "hm-heading" }, h("h2", null, "אימוני היום"),
      h("button", { type: "button", onClick: calendar }, "לכל השבוע", h(HermonArrow, { size: 16 }))),
    h(HermonList, { slots, date, today: date, open, readOnly }));
}

function HermonNav({ profile, view, navigate, calendar, menu }) {
  const h = e.createElement, admin = isAdminRole(profile), viewer = isViewerRole(profile);
  const allowed = (key) => menuItemVisible(STAFF_MENU_ITEMS.find((it) => it.key === key), admin, viewer, profile);
  const items = [
    allowed("dashboard") && ["dashboard", "בית", le],
    ["calendar", "יומן", ge, calendar],
    ["attendance", "נוכחות", HermonCheck],
    allowed("groups") ? ["groups", "קבוצות", H] : ["after", "סיכום", he],
    allowed("reports") ? ["reports", "דוחות", ReportsIcon] : ["menu", "עוד", Pe, menu]
  ].filter(Boolean);
  return h("nav", { className: "hm-nav no-print", "aria-label": "ניווט מהיר" },
    items.map(([key, label, Icon, action]) => h("button", { key, type: "button",
      "aria-current": view === key ? "page" : undefined,
      onClick: action || (() => { if (view !== key) navigate(key); }) }, h(Icon, { size: 21 }), label)));
}

function roleKey(v) {
  let r = v && typeof v === "object" ? v.role : v;
  return (typeof r === "string" ? r : "").trim().toLowerCase();
}
function isAdminRole(u) {
  return roleKey(u) === "admin";
}
function isCoachRole(u) {
  return roleKey(u) === "coach";
}
function isViewerRole(u) {
  return roleKey(u) === "viewer";
}
function isMemberRole(u) {
  return roleKey(u) === "member";
}
function isStaffMember(u) {
  return isAdminRole(u) || isCoachRole(u);
}
// --- הרשאות פרטניות -----------------------------------------------------
// מעבר לתפקיד (מנהל/מאמן/צופה), לכל משתמש אפשר לפתוח או לסגור יכולות
// ספציפיות. מנהל מקבל הכל תמיד ואי אפשר לקחת ממנו. הרשימה הזו חייבת להישאר
// זהה לשמות שבקובץ firestore.rules — שם זה נאכף בשרת, כאן רק מוצג.
const APP_PERMISSIONS = [
  {
    key: "reports",
    label: "דוחות",
    desc: "כל הדוחות והסטטיסטיקות של המועדון",
  },
  {
    key: "payments",
    label: "מי לא משלם",
    desc: "בדיקת התשלומים, הסנכרון מהקובץ ושליחת תזכורות",
  },
  {
    key: "phonebook",
    label: "ספר טלפונים",
    desc: "כל השחקנים וההורים עם מספרי הטלפון",
  },
  {
    key: "manageGroups",
    label: "ניהול קבוצות ושחקנים",
    desc: "הוספה, עריכה וארכוב של קבוצות ושחקנים, וייבוא שחקנים",
  },
  {
    key: "competitions",
    label: "תחרויות ודירוג",
    desc: "מערכת התחרויות של המועדון",
  },
];
const ALL_PERMISSION_KEYS = APP_PERMISSIONS.map((p) => p.key);
// ברירת מחדל לפי תפקיד — משמשת רק למשתמשים שעדיין לא הוגדרו להם הרשאות
// פרטניות. ברירת המחדל לא מעניקה גישה כללית לנתוני ילדים; מנהל בוחר אותה במפורש.
const DEFAULT_PERMISSIONS_BY_ROLE = {
  admin: ALL_PERMISSION_KEYS,
  viewer: ["competitions"],
  coach: ["competitions"],
  member: [],
};
// תפריט הצוות. כל פריט מסומן בהרשאה שפותחת אותו; פריט בלי הרשאה פתוח לכל
// משתמש צוות (מילוי נוכחות — הבסיס של העבודה היומיומית).
const STAFF_MENU_ITEMS = [
  { key: "dashboard", label: "דשבורד", short: "סקירה", icon: le, perm: "reports", viewerToo: !0 },
  { key: "attendance", label: "מילוי נוכחות", icon: Z },
  { key: "after", label: "אחרי האימון", icon: ReportsIcon },
  { key: "groups", label: "ניהול קבוצות", short: "קבוצות", icon: H, perm: "manageGroups", viewerToo: !0 },
  { key: "phonebook", label: "ספר טלפונים", short: "טלפונים", icon: se, perm: "phonebook" },
  { key: "payments", label: "מי לא משלם", icon: ye, perm: "payments" },
  { key: "reports", label: "דוחות", short: "דוחות מפורטים", icon: ReportsIcon, perm: "reports" },
  { key: "permissions", label: "ניהול הרשאות", icon: Ie, adminOnly: !0 },
  // ייבוא כותב שחקנים — צופה לא רואה אותו גם אם יש לו הרשאת ניהול קבוצות (שאר המסכים שלו לקריאה בלבד)
  { key: "import", label: "ייבוא שחקנים", short: "ייבוא", icon: K, perm: "manageGroups", noViewer: !0 },
  { key: "join", label: "בקשות הצטרפות", short: "הצטרפות", icon: K, adminOnly: !0 },
  {
    key: "tournaments",
    label: "תחרויות",
    icon: TrophyIcon,
    external: "https://shahar1987.github.io/ttc-mvh-tournaments/",
    perm: "competitions",
  },
];
// התפריט מציג קבוצות במקום כל מסך בנפרד. קבוצה עם כמה מסכים מקבלת שורת לשוניות מעל המסך (SectionTabs).
// 10.10: הדשבורד בשורה משלו בראש התפריט, לבקשת שולה.
// 24.11: "דוחות" חזר לשורה משלו בתפריט, לבקשת שולה (ב-14.11 הוסתר בתוך הדשבורד והיא לא מצאה אותו).
// "אחרי האימון" נשאר ליד מילוי הנוכחות: גם מאמן בלי הרשאת דוחות צריך אותו.
const MENU_SECTIONS = [
  { label: "דשבורד", icon: le, keys: ["dashboard"] },
  { label: "נוכחות", icon: Z, keys: ["attendance", "after"] },
  { label: "שחקנים וקבוצות", icon: H, keys: ["groups", "phonebook", "import", "join"] },
  { label: "תשלומים", icon: ye, keys: ["payments"] },
  { label: "דוחות", icon: ReportsIcon, keys: ["reports"] },
  { label: "הרשאות", icon: Ie, keys: ["permissions"] },
];
function menuItemVisible(it, isAdmin, isViewer, profile) {
  return it.adminOnly
    ? isAdmin
    : it.noViewer && isViewer
      ? !1
      : it.perm
      ? canDo(profile, it.perm)
      : !0;
}
// המסכים שהמשתמש רואה בתוך קבוצה, לפי הסדר שבקבוצה
function sectionItems(sec, isAdmin, isViewer, profile) {
  return sec.keys
    .map((k) => STAFF_MENU_ITEMS.find((it) => it.key === k))
    .filter((it) => it && menuItemVisible(it, isAdmin, isViewer, profile));
}
function SectionTabs({ view, setView, isAdmin, isViewer, profile }) {
  let sec = MENU_SECTIONS.find((x) => x.keys.includes(view)),
    items = sec ? sectionItems(sec, isAdmin, isViewer, profile) : [];
  return items.length < 2
    ? null
    : e.createElement(
        "div",
        { className: (["attendance","after"].includes(view) ? "spin-tabs " : "") + "flex gap-1 p-1 mx-4 mt-3 lg:mt-5 lg:max-w-md bg-slate-100 rounded-xl no-print", role: "tablist" },
        items.map((it) =>
          e.createElement(
            "button",
            {
              key: it.key,
              role: "tab",
              "aria-selected": view === it.key,
              onClick: () => view !== it.key && setView(it.key),
              className: `flex-1 min-h-[44px] rounded-lg text-sm font-semibold ${view === it.key ? "bg-white text-blue-900 shadow-sm" : "text-slate-600"}`,
            },
            ["attendance","after"].includes(view) && it.icon && e.createElement(it.icon, { size: 18, "aria-hidden": true }), it.short || it.label,
          ),
        ),
      );
}

function userPermissions(u) {
  if (isAdminRole(u)) return ALL_PERMISSION_KEYS;
  if (u && (isCoachRole(u) || isViewerRole(u)) && Array.isArray(u.permissions))
    return u.permissions.filter((k) => ALL_PERMISSION_KEYS.includes(k));
  return DEFAULT_PERMISSIONS_BY_ROLE[roleKey(u)] || [];
}
// האם כבר נקבעו למשתמש הרשאות פרטניות (בניגוד לברירת מחדל לפי תפקיד)
function hasExplicitPermissions(u) {
  return !!(u && Array.isArray(u.permissions));
}
function canDo(u, key) {
  return isAdminRole(u) || userPermissions(u).includes(key);
}
function coachNamesFor(ids, users) {
  return (ids || [])
    .map((id) => (users || []).find((u) => u.id === id))
    .filter((u) => u && isStaffMember(u))
    .map((u) => u.name)
    .filter(Boolean);
}
function nt({ group: t, users: s, onClose: a, isAdmin: IA }) {
  let l = s.filter(isStaffMember),
    [i, c] = b(t?.name || ""),
    [n, m] = b(t?.location || ""),
    [o, x] = b(t?.days || []),
    [h, u] = b(t?.startTime || ""),
    [f, g] = b(t?.endTime || ""),
    r = t && !Y(t) ? t.schedule : "",
    y = (v) => {
      x(($) =>
        $.includes(v)
          ? $.filter((_) => _ !== v)
          : [...$, v].sort((_, oe) => _ - oe),
      );
    },
    [N, C] = b(groupCoachIds(t).filter((id) => l.some((u) => u.id === id))),
    [AG, setAG] = b(isAdultGroup(t)),
    toggleCoach = (v) =>
      C(($) => ($.includes(v) ? $.filter((_) => _ !== v) : [...$, v])),
    [d, A] = b(!1),
    [I, p] = b(""),
    w = !!i.trim(),
    k = async () => {
      (A(!0), p(""));
      try {
        let v = {
          name: i.trim(),
          location: n.trim(),
          days: o,
          startTime: h.trim(),
          endTime: f.trim(),
          coachIds: N,
          coachId: N[0] || "",
          coachNames: coachNamesFor(N, s),
          isAdultGroup: AG,
        };
        (t
          ? await O(S(P, "groups", t.id), v)
          : await V(M(P, "groups"), { ...v, createdDate: E() }),
          a());
      } catch (v) {
        p(
          "שמירה נכשלה: " +
            v.message,
        );
      } finally {
        A(!1);
      }
    };
  return e.createElement(
    "div",
    {
      className: "fixed inset-0 bg-black/40 flex items-end justify-center z-50",
      onClick: a,
    },
    e.createElement(
      "div",
      {
        dir: "rtl",
        onClick: (v) => v.stopPropagation(),
        className:
          "bg-white w-full max-w-md rounded-t-2xl p-5 flex flex-col gap-3.5 max-h-[90vh] overflow-y-auto",
      },
      e.createElement(
        "div",
        { className: "flex items-center justify-between" },
        e.createElement(
          "button",
          { onClick: a, className: "text-slate-400" },
          e.createElement(T, { className: "w-5 h-5" }),
        ),
        e.createElement(
          "h3",
          { className: "font-bold text-blue-950" },
          t
            ? "עריכת קבוצה"
            : "הוספת קבוצה",
        ),
      ),
      e.createElement(
        "div",
        { className: "flex flex-col gap-1" },
        e.createElement(
          "label",
          { className: "text-xs text-slate-500" },
          "שם הקבוצה",
        ),
        e.createElement("input", {
          value: i,
          onChange: (v) => c(v.target.value),
          placeholder:
            "לדוגמה: נוער מתקדמים",
          className:
            "border border-slate-200 rounded-lg py-2.5 px-3 text-right text-sm outline-none focus:border-emerald-400",
        }),
      ),
      e.createElement(
        "div",
        { className: "flex flex-col gap-1" },
        e.createElement(
          "label",
          { className: "text-xs text-slate-500" },
          "מיקום",
        ),
        e.createElement("input", {
          value: n,
          onChange: (v) => m(v.target.value),
          placeholder:
            "לדוגמה: רמת כורזים",
          className:
            "border border-slate-200 rounded-lg py-2.5 px-3 text-right text-sm outline-none focus:border-emerald-400",
        }),
      ),
      e.createElement(
        "div",
        { className: "flex flex-col gap-1.5" },
        e.createElement(
          "label",
          { className: "text-xs text-slate-500" },
          "ימי אימון",
        ),
        e.createElement(
          "div",
          { className: "flex gap-1.5 flex-wrap" },
          We.map((v, $) =>
            e.createElement(
              "button",
              {
                key: $,
                type: "button",
                onClick: () => y($),
                className: `w-10 h-10 rounded-lg text-sm font-semibold border transition-colors ${o.includes($) ? "bg-blue-900 text-white border-blue-900" : "bg-white text-slate-500 border-slate-200"}`,
                "aria-label": v,
              },
              ie[$],
            ),
          ),
        ),
        r &&
          e.createElement(
            "p",
            {
              className:
                "text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2 leading-relaxed",
            },
            'היה רשום כאן: "',
            r,
            '" — סמן את הימים והשעות וזה יוחלף.',
          ),
      ),
      e.createElement(
        "div",
        { className: "grid grid-cols-2 gap-2" },
        e.createElement(
          "div",
          { className: "flex flex-col gap-1" },
          e.createElement(
            "label",
            { className: "text-xs text-slate-500" },
            "שעת התחלה",
          ),
          e.createElement("input", {
            type: "time",
            value: h,
            onChange: (v) => u(v.target.value),
            dir: "ltr",
            className:
              "border border-slate-200 rounded-lg py-2.5 px-3 text-sm outline-none focus:border-emerald-400",
          }),
        ),
        e.createElement(
          "div",
          { className: "flex flex-col gap-1" },
          e.createElement(
            "label",
            { className: "text-xs text-slate-500" },
            "שעת סיום",
          ),
          e.createElement("input", {
            type: "time",
            value: f,
            onChange: (v) => g(v.target.value),
            dir: "ltr",
            className:
              "border border-slate-200 rounded-lg py-2.5 px-3 text-sm outline-none focus:border-emerald-400",
          }),
        ),
      ),
      e.createElement(
        "div",
        { className: "flex flex-col gap-1.5" },
        e.createElement(
          "label",
          { className: "text-xs text-slate-500" },
          "סוג הקבוצה",
        ),
        e.createElement(
          "div",
          { className: "flex gap-1.5 justify-end" },
          [
            { v: !1, label: "ילדים ונוער" },
            { v: !0, label: "מבוגרים" },
          ].map((op) =>
            e.createElement(
              "button",
              {
                key: String(op.v),
                type: "button",
                onClick: () => setAG(op.v),
                className: `min-h-[40px] px-3 rounded-lg text-sm font-semibold border transition-colors ${AG === op.v ? "bg-blue-900 text-white border-blue-900" : "bg-white text-slate-500 border-slate-200"}`,
              },
              op.label,
            ),
          ),
        ),
        e.createElement(
          "p",
          { className: "text-xs text-slate-400 leading-relaxed" },
          AG
            ? "הודעות על היעדרות יישלחו לשחקן עצמו, בפנייה ישירה."
            : "הודעות על היעדרות יישלחו להורה.",
        ),
      ),
      IA &&
      e.createElement(
        "div",
        { className: "flex flex-col gap-1" },
        e.createElement(
          "label",
          { className: "text-xs text-slate-500" },
          "מאמנים אחראים (אפשר לבחור כמה)",
        ),
        e.createElement(
          "div",
          { className: "flex flex-wrap gap-1.5 justify-end" },
          l.map((v) =>
            e.createElement(
              "button",
              {
                key: v.id,
                onClick: () => toggleCoach(v.id),
                className: `px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors ${N.includes(v.id) ? "bg-blue-900 text-white border-blue-900" : "bg-white text-slate-500 border-slate-200"}`,
              },
              v.name,
            ),
          ),
        ),
        l.length === 0 &&
          e.createElement(
            "p",
            { className: "text-xs text-slate-400" },
            "אפשר ליצור את הקבוצה עכשיו ולשייך מאמן בהמשך במסך ההרשאות.",
          ),
      ),
      I && e.createElement("p", { className: "text-xs text-red-600" }, I),
      e.createElement(
        "button",
        {
          disabled: !w || d,
          onClick: k,
          className:
            "mt-1 bg-emerald-500 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold rounded-xl py-3.5",
        },
        d ? "שומר…" : "שמירה",
      ),
    ),
  );
}
function it({ groups: t, users: s, players: a, readOnly: RO, isAdmin: IA }) {
  let [l, i] = b(null),
    [c, n] = b(""),
    [reassign, setReassign] = b({}),
    [busyReassign, setBusyReassign] = b(null),
    unassigned = a.filter(
      (p) =>
        p.isActive &&
        !p.deleted &&
        (!p.groupId || !t.some((g) => g.id === p.groupId)),
    ),
    doReassign = async (p) => {
      let target = reassign[p.id];
      if (!target) return;
      setBusyReassign(p.id);
      try {
        await O(S(P, "players", p.id), { groupId: target });
      } catch (h) {
        n("שיבוץ נכשל: " + h.message);
      } finally {
        setBusyReassign(null);
      }
    },
    // ארכיון: הקבוצה יורדת מהמסכים היומיים בלי לגעת בשחקנים ובנוכחות, ואפשר להחזיר אותה בכל רגע
    toggleArchive = async (o) => {
      if (!IA) return;
      let arch = o.isActive === false;
      if (!(await askConfirm(arch ? `להחזיר את "${o.name}" לפעילות?` : `להעביר את "${o.name}" לארכיון? הקבוצה תרד מהמסכים, וכל הנוכחות והשחקנים שלה נשמרים. אפשר להחזיר אותה מכאן בכל רגע.`, { yes: arch ? "כן, להחזיר" : "כן, לארכיון" })))
        return;
      n("");
      try {
        await O(S(P, "groups", o.id), { isActive: arch });
      } catch (h) {
        n("השינוי נכשל: " + h.message);
      }
    },
    m = async (o) => {
      if (!IA) return;
      let x = a.filter((h) => h.groupId === o.id && h.isActive && !h.deleted);
      if (
        !(await askConfirm(
          x.length > 0
            ? `למחוק את הקבוצה "${o.name}"? ${x.length} השחקנים הפעילים בה יועברו למאגר "שחקנים ללא קבוצה" ותוכל לשבץ אותם מחדש. הפעולה אינה הפיכה.`
            : `למחוק את הקבוצה "${o.name}"? הפעולה אינה הפיכה.`,
          { yes: "כן, למחוק", danger: !0 },
        ))
      )
        return;
      n("");
      try {
        if (x.length > 0) {
          let batch = Te(P);
          x.forEach((p) =>
            batch.update(S(P, "players", p.id), { groupId: null }),
          );
          await batch.commit();
        }
        await Ee(S(P, "groups", o.id));
      } catch (h) {
        n(
          "מחיקה נכשלה: " +
            h.message,
        );
      }
    };
  return e.createElement(
    "div",
    { className: "px-4 pt-4 pb-6 flex flex-col gap-4" },
    !RO &&
      e.createElement(
        "button",
        {
          onClick: () => i("new"),
          className:
            "bg-emerald-500 rounded-xl py-3.5 flex items-center justify-center gap-2 text-white font-semibold active:scale-[0.98] transition-transform",
        },
        e.createElement(K, { className: "w-4 h-4" }),
        " הוספת קבוצה",
      ),
    c &&
      e.createElement(
        "div",
        {
          className:
            "bg-red-50 border border-red-200 rounded-xl p-3 flex items-start justify-between gap-2",
        },
        e.createElement(
          "button",
          { onClick: () => n(""), className: "text-red-400 shrink-0" },
          e.createElement(T, { className: "w-4 h-4" }),
        ),
        e.createElement(
          "p",
          { className: "text-xs text-red-700 text-right leading-relaxed" },
          c,
        ),
      ),
    t.length === 0 &&
      e.createElement(
        "p",
        { className: "text-center text-sm text-slate-400 py-8" },
        RO ? "אין עדיין קבוצות." : 'אין עדיין קבוצות. לחץ "הוספת קבוצה" כדי להתחיל.',
      ),
    unassigned.length > 0 &&
      e.createElement(
        "div",
        {
          className:
            "bg-amber-50 border-2 border-amber-300 rounded-xl p-3 flex flex-col gap-2.5",
        },
        e.createElement(
          "div",
          { className: "text-sm font-bold text-amber-900 text-right" },
          "שחקנים ללא קבוצה \xB7 " + unassigned.length,
        ),
        unassigned.map((p) =>
          e.createElement(
            "div",
            {
              key: p.id,
              className:
                "bg-white rounded-lg border border-amber-200 p-2.5 flex items-center gap-2",
            },
            e.createElement(
              "div",
              { className: "text-sm font-medium text-blue-950 flex-1 text-right truncate" },
              p.name,
            ),
            !RO &&
            e.createElement(
              "select",
              {
                value: reassign[p.id] || "",
                onChange: (v) =>
                  setReassign((k) => ({ ...k, [p.id]: v.target.value })),
                className:
                  "border border-slate-200 rounded-lg py-2 px-2 text-sm outline-none bg-white min-h-[44px]",
              },
              e.createElement(
                "option",
                { value: "" },
                "בחר קבוצה",
              ),
              t.map((g) =>
                e.createElement("option", { key: g.id, value: g.id }, g.name),
              ),
            ),
            !RO &&
            e.createElement(
              "button",
              {
                disabled: !reassign[p.id] || busyReassign === p.id,
                onClick: () => doReassign(p),
                className:
                  "bg-emerald-500 disabled:bg-slate-200 disabled:text-slate-400 text-white text-sm font-semibold rounded-lg px-3 min-h-[44px] shrink-0",
              },
              "שיבוץ",
            ),
          ),
        ),
      ),
    e.createElement(
      "div",
      { className: "flex flex-col gap-2.5 lg:grid lg:grid-cols-2" },
      [...t].sort((g1, g2) => (g1.isActive === false) - (g2.isActive === false)).map((o) => {
        let x = groupCoachLabel(o, s),
          arch = o.isActive === false,
          h = a.filter((u) => u.groupId === o.id && u.isActive && !u.deleted).length;
        return e.createElement(
          "div",
          {
            key: o.id,
            className:
              "rounded-xl border px-4 py-3.5 flex items-center gap-2 " + (arch ? "bg-slate-50 border-dashed border-slate-300" : "bg-white border-slate-200"),
          },
          !RO &&
          e.createElement(
            "div",
            { className: "flex items-center gap-1 shrink-0" },
            // ארכיון עוצר גם את ההודעות האוטומטיות של הקבוצה, לכן רק מנהל
            IA &&
            e.createElement(
              "button",
              {
                onClick: () => toggleArchive(o),
                className: "h-8 px-2.5 rounded-full text-xs font-semibold " + (arch ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"),
              },
              arch ? "להחזיר" : "לארכיון",
            ),
            // מחיקת קבוצה — רק מנהל (13.12, שלום: "מאמנים לא יכולים למחוק קבוצה")
            IA &&
            e.createElement(
              "button",
              {
                onClick: () => m(o),
                className:
                  "w-8 h-8 rounded-full bg-red-50 flex items-center justify-center",
                "aria-label": "מחיקה",
              },
              e.createElement(Se, { className: "w-4 h-4 text-red-500" }),
            ),
            e.createElement(
              "button",
              {
                onClick: () => i(o),
                className:
                  "w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center",
                "aria-label": "עריכה",
              },
              e.createElement($e, { className: "w-4 h-4 text-blue-900" }),
            ),
          ),
          e.createElement(
            "div",
            { className: "flex-1 text-right" },
            e.createElement(
              "div",
              { className: "font-semibold " + (arch ? "text-slate-500" : "text-blue-950") },
              o.name,
              arch ? " \xB7 בארכיון" : "",
            ),
            e.createElement(
              "div",
              { className: "text-xs text-slate-500" },
              x ? x.name : "ללא מאמן",
              o.location ? ` \xB7 ${o.location}` : "",
            ),
            e.createElement(
              "div",
              { className: "text-xs text-slate-400" },
              q(o),
              " \xB7 ",
              h,
              " שחקנים",
            ),
          ),
        );
      }),
    ),
    l &&
      e.createElement(nt, {
        group: l === "new" ? null : l,
        users: s,
        isAdmin: !0,
        onClose: () => i(null),
      }),
  );
}
function rt({ onClose: t, users: US }) {
  let [s, a] = b(""),
    [l, i] = b(""),
    [c, n] = b(""),
    [m, o] = b(""),
    [x, h] = b("Coach"),
    [u, f] = b(!1),
    [g, r] = b(""),
    [queued, setQueued] = b(!1),
    y = s.trim() && l.trim() && c.length >= 6,
    N = {
      "auth/email-already-in-use":
        "כתובת האימייל כבר רשומה במערכת",
      "auth/invalid-email":
        "כתובת אימייל לא תקינה",
      "auth/weak-password":
        "הסיסמה חלשה מדי — נדרשים לפחות 6 תווים",
      "auth/operation-not-allowed":
        "התחברות עם אימייל וסיסמה אינה מופעלת בפרויקט",
    };
  return e.createElement(
    "div",
    {
      className: "fixed inset-0 bg-black/40 flex items-end justify-center z-50",
      onClick: t,
    },
    e.createElement(
      "div",
      {
        dir: "rtl",
        onClick: (d) => d.stopPropagation(),
        className:
          "bg-white w-full max-w-md rounded-t-2xl p-5 flex flex-col gap-3.5 max-h-[90vh] overflow-y-auto",
      },
      e.createElement(
        "div",
        { className: "flex items-center justify-between" },
        e.createElement(
          "button",
          { onClick: t, className: "text-slate-400" },
          e.createElement(T, { className: "w-5 h-5" }),
        ),
        e.createElement(
          "h3",
          { className: "font-bold text-blue-950" },
          "הוספת משתמש",
        ),
      ),
      e.createElement(
        "div",
        { className: "flex flex-col gap-1" },
        e.createElement(
          "label",
          { className: "text-xs text-slate-500" },
          "שם מלא",
        ),
        e.createElement("input", {
          value: s,
          onChange: (d) => a(d.target.value),
          className:
            "border border-slate-200 rounded-lg py-2.5 px-3 text-right text-sm outline-none focus:border-emerald-400",
        }),
      ),
      e.createElement(
        "div",
        { className: "flex flex-col gap-1" },
        e.createElement(
          "label",
          { className: "text-xs text-slate-500" },
          "אימייל (שם המשתמש לכניסה)",
        ),
        e.createElement("input", {
          value: l,
          onChange: (d) => i(d.target.value),
          type: "email",
          dir: "ltr",
          className:
            "border border-slate-200 rounded-lg py-2.5 px-3 text-right text-sm outline-none focus:border-emerald-400",
        }),
      ),
      e.createElement(
        "div",
        { className: "flex flex-col gap-1" },
        e.createElement(
          "label",
          { className: "text-xs text-slate-500" },
          "סיסמה ראשונית (לפחות 6 תווים)",
        ),
        e.createElement("input", {
          value: c,
          onChange: (d) => n(d.target.value),
          type: "text",
          dir: "ltr",
          className:
            "border border-slate-200 rounded-lg py-2.5 px-3 text-right text-sm outline-none focus:border-emerald-400",
        }),
        e.createElement(
          "p",
          { className: "text-xs text-slate-400" },
          "מסור אותה למשתמש והמלץ לו להחליף אותה. אם המשתמש נמחק בעבר ואתה מוסיף אותו שוב עם אותו אימייל, הוא יחזור עם הסיסמה החדשה שהזנת.",
        ),
      ),
      e.createElement(
        "div",
        { className: "flex flex-col gap-1" },
        e.createElement(
          "label",
          { className: "text-xs text-slate-500" },
          "טלפון (בפורמט 9725XXXXXXXX)",
        ),
        e.createElement("input", {
          value: m,
          onChange: (d) => o(d.target.value),
          dir: "ltr",
          className:
            "border border-slate-200 rounded-lg py-2.5 px-3 text-right text-sm outline-none focus:border-emerald-400",
        }),
      ),
      e.createElement(
        "div",
        { className: "flex flex-col gap-1" },
        e.createElement(
          "label",
          { className: "text-xs text-slate-500" },
          "הרשאה",
        ),
        e.createElement(
          "select",
          {
            value: x,
            onChange: (d) => h(d.target.value),
            className:
              "border border-slate-200 rounded-lg py-2.5 px-3 text-right text-sm outline-none focus:border-emerald-400 bg-white",
          },
          e.createElement(
            "option",
            { value: "Coach" },
            "מאמן — רק הקבוצות שישויכו אליו",
          ),
          e.createElement(
            "option",
            { value: "Admin" },
            "מנהל — גישה מלאה",
          ),
          e.createElement(
            "option",
            { value: "Viewer" },
            "צופה — צפייה בלבד בכל הנתונים",
          ),
        ),
      ),
      g &&
        e.createElement(
          "p",
          { className: "text-xs text-red-600 leading-relaxed" },
          g,
        ),
      queued &&
        e.createElement(
          "div",
          { className: "bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex flex-col gap-2" },
          e.createElement(
            "p",
            { className: "text-sm text-emerald-900 leading-relaxed" },
            `${s.trim()} כבר היה רשום בעבר. הוא יחזור לרשימה אוטומטית, עם הפרטים והסיסמה שהזנת כאן. זה יכול לקחת עד כמה שעות, ואין צורך לעשות שום דבר נוסף.`,
          ),
          e.createElement(
            "button",
            { onClick: t, className: "bg-emerald-500 text-white font-semibold rounded-xl py-3" },
            "סגירה",
          ),
        ),
      !queued && e.createElement(
        "button",
        {
          disabled: !y || u,
          onClick: async () => {
            (f(!0), r(""));
            try {
              let { uid: d, recovered: RC } = await He(l.trim(), c);
              if (RC && (US || []).some((v) => v.id === d)) {
                r("המשתמש הזה כבר קיים ברשימת המשתמשים למעלה.");
                return;
              }
              (await De(S(P, "users", d), {
                name: s.trim(),
                role: x,
                phone: normalizePhone(m.trim()),
                email: l.trim().toLowerCase(),
              }),
                t());
            } catch (d) {
              // לכתובת כבר יש חשבון התחברות (בדרך כלל משתמש שנמחק מהרשימה) והסיסמה
              // שהוזנה אינה שלו. במקום לעצור, מבקשים מהענן להחזיר אותו לרשימה עם
              // הפרטים והסיסמה שהוזנו כאן — הכלי מאתר את החשבון לפי האימייל.
              if (
                d.code === "auth/wrong-password" ||
                d.code === "auth/invalid-credential" ||
                d.code === "auth/invalid-login-credentials"
              ) {
                // כתובת של משתמש שעדיין ברשימה — זה לא שחזור, ולא נוגעים בסיסמה שלו
                if ((US || []).some((v) => (v.email || "").toLowerCase() === l.trim().toLowerCase())) {
                  r("לכתובת הזו כבר יש משתמש ברשימה למעלה. אם הוא שכח סיסמה — \"שכחתי סיסמה\" במסך הכניסה.");
                  return;
                }
                try {
                  await V(M(P, "adminTasks"), {
                    type: "restore",
                    uid: "",
                    email: l.trim().toLowerCase(),
                    name: s.trim(),
                    role: x,
                    phone: normalizePhone(m.trim()),
                    // הסיסמה החדשה נמחקת מהבקשה מיד אחרי שהכלי בענן מגדיר אותה
                    password: c,
                    status: "pending",
                    createdAt: new Date().toISOString(),
                  });
                  setQueued(!0);
                } catch (q) {
                  r("שליחת בקשת השחזור נכשלה: " + (q.message || q));
                }
                return;
              }
              r(
                N[d.code] ||
                      "יצירת המשתמש נכשלה: " +
                        d.message,
              );
            } finally {
              f(!1);
            }
          },
          className:
            "mt-1 bg-emerald-500 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold rounded-xl py-3.5",
        },
        u
          ? "יוצר משתמש…"
          : "יצירת משתמש",
      ),
    ),
  );
}
function EditUserModal({ user: t, onClose: s }) {
  let [n, setN] = b(t.name || ""),
    [p, setP] = b(t.phone || ""),
    [sv, setSv] = b(!1),
    [er, setEr] = b(""),
    save = async () => {
      if (!n.trim()) return;
      (setSv(!0), setEr(""));
      try {
        (await O(S(P, "users", t.id), { name: n.trim(), phone: p.trim() ? normalizePhone(p.trim()) : "" }), s());
      } catch (v) {
        setEr("השמירה נכשלה: " + v.message);
      } finally {
        setSv(!1);
      }
    };
  return e.createElement(
    "div",
    {
      className: "fixed inset-0 bg-black/40 flex items-end justify-center z-50",
      onClick: s,
    },
    e.createElement(
      "div",
      {
        dir: "rtl",
        onClick: (v) => v.stopPropagation(),
        className:
          "bg-white w-full max-w-md rounded-t-2xl p-5 flex flex-col gap-3.5 max-h-[90vh] overflow-y-auto",
      },
      e.createElement(
        "div",
        { className: "flex items-center justify-between" },
        e.createElement(
          "button",
          {
            onClick: s,
            className:
              "min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400",
            "aria-label": "סגירה",
          },
          e.createElement(T, { className: "w-5 h-5" }),
        ),
        e.createElement(
          "h3",
          { className: "font-bold text-blue-950" },
          "עריכת משתמש",
        ),
      ),
      e.createElement(
        "div",
        { className: "flex flex-col gap-1" },
        e.createElement(
          "label",
          { className: "text-xs text-slate-500" },
          "שם מלא",
        ),
        e.createElement("input", {
          value: n,
          onChange: (v) => setN(v.target.value),
          className:
            "border border-slate-200 rounded-lg py-2.5 px-3 text-right text-sm outline-none focus:border-emerald-400 min-h-[44px]",
        }),
      ),
      e.createElement(
        "div",
        { className: "flex flex-col gap-1" },
        e.createElement(
          "label",
          { className: "text-xs text-slate-500" },
          "טלפון",
        ),
        e.createElement("input", {
          value: p,
          onChange: (v) => setP(v.target.value),
          dir: "ltr",
          className:
            "border border-slate-200 rounded-lg py-2.5 px-3 text-right text-sm outline-none focus:border-emerald-400 min-h-[44px]",
        }),
      ),
      e.createElement(
        "p",
        { className: "text-xs text-slate-400 text-right leading-relaxed" },
        t.email
          ? `אימייל להתחברות: ${t.email}. לא ניתן לשנות כתובת אימייל או סיסמה מהאפליקציה.`
          : "לא ניתן לשנות כתובת אימייל או סיסמה מהאפליקציה. את ההרשאה אפשר לשנות ברשימה עצמה.",
      ),
      er &&
        e.createElement(
          "p",
          { className: "text-xs text-red-600 text-right" },
          er,
        ),
      e.createElement(
        "button",
        {
          disabled: !n.trim() || sv,
          onClick: save,
          className:
            "mt-1 bg-emerald-500 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold rounded-xl py-3.5 min-h-[44px]",
        },
        sv ? "שומר…" : "שמירה",
      ),
    ),
  );
}
// בקשת ניהול חשבון. מבוצעת בענן על ידי GitHub Actions, כדי שלא יעברו פרטים אישיים דרך GitHub.
async function requestAccountTask(type, user, byId, extra) {
  await V(M(P, "adminTasks"), {
    ...extra,
    type: type,
    uid: user.id,
    name: user.name || "",
    status: "pending",
    requestedBy: byId || "",
    createdAt: new Date().toISOString(),
  });
}
function ot({ users: t, groups: s, currentUserId: a, uid: uid }) {
  let [l, i] = b(""),
    [c, n] = b(null),
    [m, o] = b(!1),
    [editUser, setEditUser] = b(null),
    [permBusy, setPermBusy] = b(""),
    [openPerms, setOpenPerms] = b({}),
    permSeedRef = e.useRef(!1),
    { data: accountTasks } = L("adminTasks", null, uid),
    [taskBusy, setTaskBusy] = b(""),
    lastTaskFor = (u) =>
      accountTasks
        .filter((x) => x.uid === u.id)
        .sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)))[0] || null,
    runAccountTask = async (type, u) => {
      if (
        type === "reset-access" &&
        !(await askConfirm(
          `לאפס את הגישה של "${u.name}"? חשבון ההתחברות, הפרופיל והקישורים שלו יימחקו, ותצטרך לשלוח לו הזמנה חדשה. הפעולה מתבצעת תוך כמה דקות.`,
          { yes: "כן, לאפס", danger: !0 },
        ))
      )
        return;
      let extra;
      if (type === "set-password") {
        let pw = window.prompt(`סיסמה חדשה ל-"${u.name}" (לפחות 6 תווים):`);
        if (pw == null) return;
        if (pw.length < 6) return i("הסיסמה צריכה לפחות 6 תווים.");
        // הסיסמה נמחקת מהבקשה מיד אחרי שהכלי בענן מגדיר אותה
        extra = { password: pw };
      }
      (setTaskBusy(u.id), i(""));
      try {
        await requestAccountTask(type, u, a, extra);
      } catch (err) {
        i("הבקשה נכשלה: " + (err.message || err));
      } finally {
        setTaskBusy("");
      }
    },
    // פתיחה/סגירה של הרשאה בודדת. נשמר על מסמך המשתמש, כך שכל מכשיר וכל
    // משתמש אחר רואה את זה מיד (יש מאזין חי על users), וגם כללי האבטחה
    // בשרת נשענים על אותו שדה — כלומר זה לא רק הסתרה בממשק.
    togglePerm = async (u, key) => {
      if (isAdminRole(u)) return; // למנהל יש הכל, אין מה לשנות
      let current = userPermissions(u),
        next = current.includes(key)
          ? current.filter((k) => k !== key)
          : current.concat([key]);
      (setPermBusy(u.id + "::" + key), i(""));
      try {
        await O(S(P, "users", u.id), {
          permissions: ALL_PERMISSION_KEYS.filter((k) => next.includes(k)),
          permissionsUpdatedAt: new Date().toISOString(),
          permissionsUpdatedBy: a,
        });
      } catch (err) {
        i("עדכון ההרשאה נכשל: " + (err.message || err));
      } finally {
        setPermBusy("");
      }
    },
    taskNote = (u) => {
      let task = lastTaskFor(u);
      if (!task) return null;
      let label =
        task.status === "pending"
          ? ({ check: "בדיקת חשבון", "set-password": "החלפת סיסמה" }[task.type] || "איפוס גישה") + " — ממתין לביצוע (עד כמה שעות)"
          : task.result || "";
      return label
        ? e.createElement(
            "div",
            {
              className:
                "text-xs mt-1 " + (task.status === "failed" ? "text-red-600" : "text-slate-500"),
            },
            label,
          )
        : null;
    },
    accountButtons = (u) =>
      e.createElement(
        "div",
        { className: "flex items-center gap-1 shrink-0" },
        e.createElement(
          "button",
          {
            onClick: () => runAccountTask("check", u),
            disabled: taskBusy === u.id,
            className:
              "text-xs font-semibold text-blue-900 bg-blue-50 rounded-lg px-2 min-h-[44px] disabled:opacity-50",
          },
          "בדיקה",
        ),
        !isAdminRole(u) &&
          e.createElement(
            "button",
            {
              onClick: () => runAccountTask("set-password", u),
              disabled: taskBusy === u.id,
              className:
                "text-xs font-semibold text-emerald-800 bg-emerald-50 rounded-lg px-2 min-h-[44px] disabled:opacity-50",
            },
            "סיסמה חדשה",
          ),
        e.createElement(
          "button",
          {
            onClick: () => runAccountTask("reset-access", u),
            disabled: taskBusy === u.id,
            className:
              "text-xs font-semibold text-amber-800 bg-amber-50 rounded-lg px-2 min-h-[44px] disabled:opacity-50",
          },
          "איפוס גישה",
        ),
      ),
    [cleaning, setCleaning] = b(!1),
    [assigningGroupId, setAssigningGroupId] = b(null),
    toggleGroupCoach = async (grp, coachId) => {
      (setAssigningGroupId(grp.id), i(""));
      try {
        let cur = groupCoachIds(grp),
          next = cur.includes(coachId)
            ? cur.filter((v) => v !== coachId)
            : [...cur, coachId];
        await O(S(P, "groups", grp.id), {
          coachIds: next,
          coachId: next[0] || "",
          coachNames: coachNamesFor(next, t),
        });
      } catch (err) {
        i("עדכון נכשל: " + err.message);
      } finally {
        setAssigningGroupId(null);
      }
    },
    [deletingCoachId, setDeletingCoachId] = b(null),
    handleDeleteCoach = async (u) => {
      if (
        !(await askConfirm(
          `למחוק את המשתמש "${u.name}"? הוא ינותק מכל הקבוצות שלו, מכל כרטיסי השחקן המקושרים אליו, וההרשאה שלו במערכת תוסר. הפעולה אינה הפיכה.`,
          { yes: "כן, למחוק", danger: !0 },
        ))
      )
        return;
      (setDeletingCoachId(u.id), i(""));
      try {
        let batch = Te(P);
        s.filter((grp) => isGroupCoach(grp, u.id)).forEach((grp) => {
          let rest = groupCoachIds(grp).filter((v) => v !== u.id);
          batch.update(S(P, "groups", grp.id), {
            coachIds: rest,
            coachId: rest[0] || "",
            coachNames: coachNamesFor(rest, t),
          });
        });
        // קישורי הורה↔שחקן של המשתמש נמחקים יחד איתו — אחרת חשבון שייווצר מחדש יקבל גישה אוטומטית
        let ls = await fsGetDocs(fsQuery(M(P, "links"), fsWhere("uid", "==", u.id)));
        ls.docs.forEach((d) => batch.delete(d.ref));
        (batch.delete(S(P, "users", u.id)), await batch.commit());
      } catch (err) {
        i(
          "המחיקה נכשלה: " +
            err.message,
        );
      } finally {
        setDeletingCoachId(null);
      }
    },
    x = async (u, f) => {
      if (u.id === a && !isAdminRole(f)) {
        i(
          "אי אפשר להוריד לעצמך את הרשאת המנהל — אחרת תיחסם מהמערכת.",
        );
        return;
      }
      (n(u.id), i(""));
      try {
        // ירידה מתפקיד מאמן מסירה אותו אוטומטית מכל הקבוצות, אחרת הוא ימשיך להופיע כמאמן
        let stillCoach = roleKey(f) === "admin" || roleKey(f) === "coach",
          affected = stillCoach ? [] : s.filter((grp) => isGroupCoach(grp, u.id)),
          // שינוי תפקיד מאפס את ההרשאות הפרטניות לברירת המחדל של התפקיד החדש.
          // בלי זה מאמן שהורד לצופה נשאר עם "גישת הורים" ו"תחרויות" שקיבל
          // כמאמן, וכללי האבטחה בשרת ממשיכים לכבד אותן.
          patch =
            roleKey(f) === roleKey(u)
              ? { role: f }
              : {
                  role: f,
                  permissions: DEFAULT_PERMISSIONS_BY_ROLE[roleKey(f)] || [],
                  permissionsUpdatedAt: new Date().toISOString(),
                  permissionsUpdatedBy: a || "",
                };
        if (affected.length) {
          let batch = Te(P);
          affected.forEach((grp) => {
            let rest = groupCoachIds(grp).filter((v) => v !== u.id);
            batch.update(S(P, "groups", grp.id), {
              coachIds: rest,
              coachId: rest[0] || "",
              coachNames: coachNamesFor(rest, t),
            });
          });
          (batch.update(S(P, "users", u.id), patch), await batch.commit());
        } else await O(S(P, "users", u.id), patch);
      } catch (g) {
        i(
          "עדכון נכשל: " +
            g.message,
        );
      } finally {
        n(null);
      }
    },
    staffUsers = t.filter((u) => isAdminRole(u) || isCoachRole(u) || isViewerRole(u)),
    // שיוכים ישנים: מי שמשויך לקבוצה אבל כבר אינו מאמן (למשל מאמן שהפך לצופה)
    staleRows = s
      .map((grp) => ({
        group: grp,
        users: staleCoachIds(grp, t)
          .map((id) => t.find((u) => u.id === id))
          .filter(Boolean),
      }))
      .filter((row) => row.users.length > 0),
    staleNames = [...new Set(staleRows.flatMap((row) => row.users.map((u) => u.name)))],
    cleanStale = async () => {
      (setCleaning(!0), i(""));
      try {
        let batch = Te(P);
        staleRows.forEach((row) => {
          let ids = row.users.map((u) => u.id),
            rest = groupCoachIds(row.group).filter((v) => !ids.includes(v));
          batch.update(S(P, "groups", row.group.id), {
            coachIds: rest,
            coachId: rest[0] || "",
            coachNames: coachNamesFor(rest, t),
          });
        });
        await batch.commit();
      } catch (err) {
        i("ניקוי השיוכים נכשל: " + err.message);
      } finally {
        setCleaning(!1);
      }
    },
    h = t.filter(isAdminRole);
  // מיגרציה חד-פעמית: משתמשי צוות שנוצרו לפני שהיו הרשאות פרטניות מקבלים
  // כאן את ההרשאות שהתפקיד שלהם נתן להם עד היום, כתובות במפורש על המסמך.
  // בלי זה הממשק היה מראה להם גישה שכללי האבטחה בשרת כבר לא מאשרים.
  j(() => {
    if (permSeedRef.current) return;
    let missing = t.filter(
      (u) => !isMemberRole(u) && !isAdminRole(u) && !hasExplicitPermissions(u),
    );
    if (!t.length || !missing.length) return;
    permSeedRef.current = !0;
    let batch = Te(P);
    missing.forEach((u) =>
      batch.set(
        S(P, "users", u.id),
        {
          permissions: userPermissions(u),
          permissionsUpdatedAt: new Date().toISOString(),
          permissionsUpdatedBy: "migration",
        },
        { merge: !0 },
      ),
    );
    // 11.12: כישלון כאן היה נבלע בשקט, והמשתמשים נשארו בלי הרשאות כתובות (המסכים שלהם נחסמים בשרת).
    // ניסיון חוזר רק בכניסה הבאה למסך: שמירה שנדחתה מחזירה את הרשימה, וניסיון מיידי היה נכנס ללולאה
    batch.commit().catch((err) => {
      console.warn("permissions migration failed:", err);
      i("שמירת ההרשאות של " + missing.length + " משתמשי צוות נכשלה: " + (err.code || err.message) + ". אנסה שוב בכניסה הבאה למסך; אם זה חוזר, הם עלולים לא לראות מסכים שמותרים להם.");
    });
  }, [t]);
  let permRow = (u) =>
    isAdminRole(u)
      ? e.createElement(
          "p",
          { className: "text-xs text-slate-400 px-1" },
          "מנהל — גישה מלאה לכל המסכים, אי אפשר להגביל",
        )
      : e.createElement(
          "div",
          { className: "flex flex-col gap-1.5" },
          e.createElement(
            "button",
            {
              onClick: () =>
                setOpenPerms((o2) => ({ ...o2, [u.id]: !o2[u.id] })),
              className: "self-start text-xs text-blue-900 underline",
            },
            openPerms[u.id]
              ? "סגירת ההרשאות"
              : `הרשאות (${userPermissions(u).length}/${ALL_PERMISSION_KEYS.length})`,
          ),
          openPerms[u.id] &&
            e.createElement(
              "div",
              {
                className:
                  "bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex flex-col gap-1.5",
              },
              APP_PERMISSIONS.map((perm) => {
                let on = userPermissions(u).includes(perm.key),
                  busy = permBusy === u.id + "::" + perm.key;
                return e.createElement(
                  "button",
                  {
                    key: perm.key,
                    onClick: () => togglePerm(u, perm.key),
                    disabled: busy,
                    className:
                      "flex items-start gap-2 text-right rounded-lg px-2 py-1.5 disabled:opacity-50 " +
                      (on ? "bg-emerald-50" : "bg-white"),
                  },
                  e.createElement(
                    "span",
                    {
                      className:
                        "w-5 h-5 rounded-md shrink-0 flex items-center justify-center mt-0.5 " +
                        (on
                          ? "bg-emerald-500 text-white"
                          : "border border-slate-300 bg-white"),
                    },
                    on ? e.createElement(Z, { className: "w-3.5 h-3.5" }) : null,
                  ),
                  e.createElement(
                    "span",
                    { className: "flex-1" },
                    e.createElement(
                      "span",
                      {
                        className:
                          "block text-xs font-medium " +
                          (on ? "text-emerald-900" : "text-slate-700"),
                      },
                      perm.label,
                    ),
                    e.createElement(
                      "span",
                      { className: "block text-xs text-slate-400 leading-snug" },
                      perm.desc,
                    ),
                  ),
                );
              }),
              e.createElement(
                "p",
                { className: "text-xs text-slate-400 leading-snug px-1" },
                "השינוי נשמר מיד ומתעדכן אצל כולם. מילוי נוכחות לקבוצות שלו פתוח לכל מאמן ואינו ניתן להגבלה.",
              ),
            ),
        );
  return e.createElement(
    "div",
    { className: "desk-grid px-4 pt-4 pb-6 flex flex-col gap-4" },
    e.createElement(
      "button",
      {
        onClick: () => o(!0),
        className:
          "bg-emerald-500 rounded-xl py-3.5 flex items-center justify-center gap-2 text-white font-semibold active:scale-[0.98] transition-transform",
      },
      e.createElement(K, { className: "w-4 h-4" }),
      " הוספת משתמש",
    ),
    // בקשות להחזיר משתמש שנמחק: מוצגות עד שהן מבוצעות, וכישלון נשאר גלוי יממה
    accountTasks
      .filter(
        (x) =>
          x.type === "restore" &&
          (x.status === "pending" ||
            (x.status === "failed" && Date.now() - Date.parse(x.createdAt || 0) < 864e5)),
      )
      .map((x) =>
        e.createElement(
          "p",
          {
            key: x.id,
            className:
              "text-xs rounded-xl px-3 py-2 leading-relaxed " +
              (x.status === "failed" ? "bg-red-50 text-red-700" : "bg-slate-50 text-slate-600"),
          },
          x.status === "failed"
            ? `החזרת ${x.name || x.email} נכשלה: ${x.result || ""}`
            : `${x.name || x.email} יחזור לרשימה בקרוב (עד כמה שעות).`,
        ),
      ),
    staleRows.length > 0 &&
      e.createElement(
        "div",
        {
          className:
            "bg-amber-50 border border-amber-200 rounded-xl p-3 flex flex-col gap-2 text-right",
        },
        e.createElement(
          "p",
          { className: "text-xs text-amber-800 leading-relaxed" },
          staleNames.join(", "),
          staleNames.length === 1 ? " משויך" : " משויכים",
          " ל־",
          staleRows.length,
          " קבוצות אך אינם מאמנים (התפקיד שונה לצופה או להורה). הם אינם מוצגים כמאמנים, אבל כדאי לנקות את השיוך.",
        ),
        e.createElement(
          "button",
          {
            onClick: cleanStale,
            disabled: cleaning,
            className:
              "self-end bg-white border border-amber-300 text-amber-800 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-50",
          },
          cleaning ? "מנקה…" : "הסרת השיוכים",
        ),
      ),
    l &&
      e.createElement(
        "div",
        {
          className:
            "bg-red-50 border border-red-200 rounded-xl p-3 flex items-start justify-between gap-2",
        },
        e.createElement(
          "button",
          { onClick: () => i(""), className: "text-red-400 shrink-0" },
          e.createElement(T, { className: "w-4 h-4" }),
        ),
        e.createElement(
          "p",
          { className: "text-xs text-red-700 text-right leading-relaxed" },
          l,
        ),
      ),
    e.createElement(
      "div",
      { className: "desk-half flex flex-col gap-2" },
      e.createElement(
        "h3",
        { className: "text-sm font-semibold text-slate-500 px-1" },
        "משתמשים ותפקידים",
      ),
      e.createElement(
        "div",
        {
          className:
            "bg-white rounded-xl border border-slate-200 divide-y divide-slate-100",
        },
        staffUsers.map((u) => {
          let f = s.filter((r) => isGroupCoach(r, u.id)),
            g = isAdminRole(u) && h.length === 1;
          return e.createElement(
            "div",
            {
              key: u.id,
              className: "px-4 py-3 flex flex-col gap-2",
            },
            e.createElement(
              "div",
              { className: "flex items-center justify-between gap-2 flex-wrap" },
            e.createElement(
              "select",
              {
                value: isAdminRole(u) ? "Admin" : isViewerRole(u) ? "Viewer" : "Coach",
                disabled: c === u.id || g,
                onChange: (r) => x(u, r.target.value),
                className:
                  "border border-slate-200 rounded-lg py-1.5 px-2 text-xs bg-white outline-none disabled:bg-slate-50 disabled:text-slate-400",
              },
              e.createElement(
                "option",
                { value: "Admin" },
                "מנהל",
              ),
              e.createElement(
                "option",
                { value: "Coach" },
                "מאמן",
              ),
              e.createElement(
                "option",
                { value: "Viewer" },
                "צופה",
              ),
            ),
            e.createElement(
              "div",
              { className: "flex-1 min-w-[9rem] text-right break-words" },
              e.createElement(
                "div",
                { className: "text-sm font-medium text-blue-950" },
                u.name,
                u.id === a ? " (אתה)" : "",
              ),
              e.createElement(
                "div",
                { className: "text-xs text-slate-400" },
                isAdminRole(u)
                  ? "גישה מלאה לכל הקבוצות"
                  : isViewerRole(u)
                    ? "צפייה בלבד בכל הנתונים"
                    : f.length > 0
                      ? f.map((r) => r.name).join(", ")
                      : "לא שויכה קבוצה",
              ),
              taskNote(u),
            ),
            e.createElement(
              "button",
              {
                onClick: () => setEditUser(u),
                className:
                  "w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center shrink-0",
                "aria-label": "עריכת משתמש",
              },
              e.createElement($e, { className: "w-4 h-4 text-blue-900" }),
            ),
            accountButtons(u),
            (isCoachRole(u) || isViewerRole(u)) &&
              e.createElement(
                "button",
                {
                  onClick: () => handleDeleteCoach(u),
                  disabled: deletingCoachId === u.id,
                  className:
                    "w-8 h-8 rounded-full bg-red-50 flex items-center justify-center shrink-0 disabled:opacity-50",
                  "aria-label": "מחיקת משתמש",
                },
                e.createElement(Se, { className: "w-4 h-4 text-red-500" }),
              ),
            ),
            permRow(u),
          );
        }),
        t.length === 0 &&
          e.createElement(
            "p",
            { className: "text-center text-xs text-slate-400 py-4" },
            "אין משתמשים",
          ),
      ),
    ),
    e.createElement(
      "div",
      { className: "desk-half flex flex-col gap-2" },
      e.createElement(
        "h3",
        { className: "text-sm font-semibold text-slate-500 px-1" },
        "שיוך מאמנים לקבוצות",
      ),
      e.createElement(
        "div",
        {
          className:
            "bg-white rounded-xl border border-slate-200 divide-y divide-slate-100",
        },
        s.map((u) => {
          let staff = t.filter(isStaffMember),
            staleHere = staleCoachIds(u, t)
              .map((id) => t.find((v) => v.id === id))
              .filter(Boolean),
            assigned = groupCoachNames(u, t);
          return e.createElement(
            "div",
            { key: u.id, className: "px-4 py-3 flex flex-col gap-2" },
            e.createElement(
              "div",
              { className: "text-sm font-medium text-blue-950 text-right" },
              u.name,
            ),
            staff.length === 0
              ? e.createElement(
                  "p",
                  { className: "text-xs text-slate-400 text-right" },
                  "אין עדיין משתמשים לשיוך",
                )
              : e.createElement(
                  "div",
                  { className: "flex flex-wrap gap-1.5 justify-end" },
                  staff
                    .map((f) =>
                      e.createElement(
                        "button",
                        {
                          key: f.id,
                          disabled: assigningGroupId === u.id,
                          onClick: () => toggleGroupCoach(u, f.id),
                          className: `px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50 ${isGroupCoach(u, f.id) ? "bg-blue-900 text-white border-blue-900" : "bg-white text-slate-500 border-slate-200"}`,
                        },
                        f.name,
                      ),
                    )
                    .concat(
                      staleHere.map((f) =>
                        e.createElement(
                          "button",
                          {
                            key: f.id,
                            disabled: assigningGroupId === u.id,
                            onClick: () => toggleGroupCoach(u, f.id),
                            title: "אינו מאמן — לחיצה מסירה את השיוך",
                            className:
                              "px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50 bg-amber-50 text-amber-800 border-amber-300",
                          },
                          f.name,
                          " ✕",
                        ),
                      ),
                    ),
                ),
            e.createElement(
              "div",
              { className: "text-xs text-slate-400 text-right" },
              assigned.length > 0
                ? "משויכים: " + assigned.join(", ")
                : "לא שויך מאמן",
            ),
          );
        }),
        s.length === 0 &&
          e.createElement(
            "p",
            { className: "text-center text-xs text-slate-400 py-4" },
            "אין קבוצות עדיין",
          ),
      ),
    ),
    (() => {
      let members = t.filter(isMemberRole);
      return members.length
        ? e.createElement(
            "div",
            { className: "flex flex-col gap-2" },
            e.createElement(
              "h3",
              { className: "text-sm font-semibold text-slate-500 px-1" },
              "הורים ושחקנים מחוברים",
            ),
            e.createElement(
              "div",
              { className: "bg-white rounded-xl border border-slate-200 divide-y divide-slate-100" },
              ...members.map((u) =>
                e.createElement(
                  "div",
                  { key: u.id, className: "px-4 py-3 flex items-center justify-between gap-2" },
                  accountButtons(u),
                  e.createElement(
                    "div",
                    { className: "flex-1 text-right min-w-0" },
                    e.createElement("div", { className: "text-sm font-medium text-blue-950 truncate" }, u.name || "ללא שם"),
                    e.createElement(
                      "div",
                      { className: "text-xs text-slate-400" },
                      "הורה/שחקן · כניסה עם מספר טלפון",
                    ),
                    taskNote(u),
                    // הורה מתחיל בלי שום הרשאה. הפאנל הזה הוא הדרך לפתוח לחבר
                    // מועדון את "תחרויות" — בלעדיה הייבוא באפליקציית התחרויות
                    // אינו רשאי לקרוא את רשימת השחקנים.
                    permRow(u),
                  ),
                ),
              ),
            ),
            e.createElement(
              "p",
              { className: "text-xs text-slate-400 px-1 leading-relaxed" },
              "שכח סיסמה? \"סיסמה חדשה\" קובע לו סיסמה. \"איפוס גישה\" מוחק את החשבון שלו, ואז מוסיפים אותו מחדש במסך הזה.",
            ),
          )
        : null;
    })(),
    m && e.createElement(rt, { onClose: () => o(!1), users: t }),
    editUser &&
      e.createElement(EditUserModal, {
        user: editUser,
        onClose: () => setEditUser(null),
      }),
  );
}
const PAYMENT_EXCLUDED_GROUP_NAME = "חוגים רמת כורזים";
function isPaymentExcludedGroup(g) {
  return !!(g && (g.excludeFromPayments === !0 || g.name === PAYMENT_EXCLUDED_GROUP_NAME));
}

// מיפוי ברירת מחדל בין שמות הקבוצות כפי שהן מופיעות בקובץ המתנ"ס לבין הקבוצות
// באפליקציה, כולל כמה אימונים בשבוע הרישום הזה אמור לכסות. נזרע פעם אחת
// לאוסף paymentMappings אם הוא ריק (ראו אפקט הזריעה למטה) — משם והלאה זו
// טבלה ניתנת לעריכה מלאה במסך, לא ערך קבוע בקוד. שורות עם "לאשר" בהערה
// הן ניחוש סביר שטרם אומת מול המנהל.
// כתובות ההרשמה של המתנ"ס. כולן על אותו בסיס, ונבדלות ב-HugSerialNo (אזור)
// וב-KvutsaNo (המסלול בתוך האזור). לפרקינסון יש כתובת עם token משלה.
const HUGIM_BASE =
  "https://www.hugim.org.il/HugimWeb.dll?FromMatnasSite=1&KodMatnas=540&HugIndexNo=2347";
const hugimUrl = (serial, kvutsa) =>
  `${HUGIM_BASE}&HugSerialNo=${serial}&KvutsaNo=${kvutsa}`;
const HUGIM_PARKINSON_URL =
  "https://www.hugim.org.il/HugimWeb.dll/gOBWeYUwlcSTR79oQk7R4evIWIK/?FromMatnasSite=1&KodMatnas=540&HugIndexNo=2347&HugSerialNo=8&KvutsaNo=1";

// מעלים את המספר כשמתקנים שמות/מחירים/קישורים בטבלת ברירת המחדל וצריך
// שהתיקון יגיע גם לשורות שכבר נכתבו ל-Firestore בגרסה קודמת.
const PAYMENT_LINKS_VERSION = 2;
// שם שגוי שנכתב בגרסה קודמת → השם הנכון. מאתר את השורה הקיימת ומשנה לה את
// השם, במקום ליצור שורה כפולה לצידה.
const PAYMENT_LABEL_FIXES = {
  'טנ"ש כורזים בוגר 1': 'טנ"ש כורזים בוגרים',
};

const DEFAULT_PAYMENT_MAPPINGS = [
  { mtnsLabel: 'טנ"ש דפנה בוגרים 1', groupId: "6ROF53McGgHRz2VsQG6Z", sessionsPerWeek: 1, price: 190, registrationUrl: hugimUrl(0, 5), note: "שני או חמישי" },
  { mtnsLabel: 'טנ"ש דפנה בוגרים 2', groupId: "6ROF53McGgHRz2VsQG6Z", sessionsPerWeek: 2, price: 290, registrationUrl: hugimUrl(0, 6), note: "שני וחמישי" },
  { mtnsLabel: 'טנ"ש ישוב מתחילים 1', groupId: "fDzvQ3QoyY1fAQhPCaTG", sessionsPerWeek: 1, price: 190, registrationUrl: hugimUrl(0, 1), note: "ראשון או חמישי" },
  { mtnsLabel: 'טנ"ש ישוב מתחילים 2', groupId: "fDzvQ3QoyY1fAQhPCaTG", sessionsPerWeek: 2, price: 290, registrationUrl: hugimUrl(0, 2), note: "ראשון וחמישי" },
  { mtnsLabel: 'טנ"ש ישוב מתקדמים 2', groupId: "bM8Yl9Az2vhFBQJ3CXJ4", sessionsPerWeek: 2, price: 290, registrationUrl: hugimUrl(0, 3), note: "הקבוצה מתאמנת 3 פעמים בשבוע — זה רישום חלקי" },
  { mtnsLabel: 'טנ"ש ישוב מתקדמים 3', groupId: "bM8Yl9Az2vhFBQJ3CXJ4", sessionsPerWeek: 3, price: 390, registrationUrl: hugimUrl(0, 4), note: "ראשון, שני וחמישי" },
  { mtnsLabel: 'טנ"ש כורזים מתחיל 1', groupId: "NVeFs6lOj2QgEaoB6DmO", sessionsPerWeek: 1, price: 190, registrationUrl: hugimUrl(3, 1), note: "שני או רביעי" },
  { mtnsLabel: 'טנ"ש כורזים מתחיל 2', groupId: "NVeFs6lOj2QgEaoB6DmO", sessionsPerWeek: 2, price: 290, registrationUrl: hugimUrl(3, 2), note: "שני ורביעי" },
  { mtnsLabel: 'טנ"ש כורזים בוגר 1', groupId: "SbtjPwNpIHRsLlOy2JwK", sessionsPerWeek: 1, price: 190, registrationUrl: hugimUrl(3, 4), note: "שני או רביעי 19:30-21:00" },
  { mtnsLabel: 'טנ"ש כורזים בוגרים 2', groupId: "SbtjPwNpIHRsLlOy2JwK", sessionsPerWeek: 2, price: 290, registrationUrl: hugimUrl(3, 5), note: "שני ורביעי 19:30-21:00" },
  { mtnsLabel: 'טנ"ש מבח"ר', groupId: "W0xfmRmSDEAzvM2E1ITF", sessionsPerWeek: 1, price: 100, registrationUrl: HUGIM_PARKINSON_URL, note: "יום ראשון 09:30-10:30 — בקובץ אין מספר ליד השם" },
  { mtnsLabel: 'טנ"ש סגל ליגות', groupId: "VyDxCfZhhzTMmDmUj0C1", sessionsPerWeek: 2, price: 290, registrationUrl: hugimUrl(0, 9), note: "בקובץ אין מספר ליד השם — זו האפשרות היחידה" },
  { mtnsLabel: 'טנ"ש סטודנטים דפנה 1', groupId: "6ROF53McGgHRz2VsQG6Z", sessionsPerWeek: 1, note: "לאשר — האם זו אותה קבוצה כמו דפנה בוגרים? אין עדיין קישור הרשמה" },
];

function PaymentMappingRow({ row, groups, onDraft, onCommitText, onCommitNow, onDelete }) {
  return e.createElement(
    "div",
    { className: "bg-white rounded-xl border border-slate-200 p-3 flex flex-col gap-2" },
    e.createElement("input", {
      value: row.mtnsLabel || "",
      onChange: (ev) => onDraft(row.id, { mtnsLabel: ev.target.value }),
      onBlur: () => onCommitText(row.id),
      placeholder: 'שם הקבוצה בקובץ המתנ"ס',
      className:
        "w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-2.5 text-sm text-right outline-none focus:border-emerald-400",
    }),
    e.createElement(
      "div",
      { className: "flex items-center gap-2" },
      e.createElement(
        "select",
        {
          value: row.groupId || "",
          onChange: (ev) => onCommitNow(row.id, { groupId: ev.target.value }),
          className:
            "flex-1 bg-slate-50 border border-slate-200 rounded-lg py-2 px-2 text-sm text-right outline-none focus:border-emerald-400",
        },
        e.createElement("option", { value: "" }, "-- קבוצה באפליקציה --"),
        groups.map((g) => e.createElement("option", { key: g.id, value: g.id }, g.name)),
      ),
      e.createElement("input", {
        type: "number",
        min: 0,
        value: row.sessionsPerWeek === null || row.sessionsPerWeek === undefined ? "" : row.sessionsPerWeek,
        onChange: (ev) =>
          onCommitNow(row.id, {
            sessionsPerWeek: ev.target.value === "" ? null : Number(ev.target.value),
          }),
        placeholder: "אימונים/שבוע",
        className:
          "w-28 bg-slate-50 border border-slate-200 rounded-lg py-2 px-2 text-sm text-center outline-none focus:border-emerald-400",
      }),
      e.createElement(
        "button",
        {
          onClick: () => onDelete(row.id),
          className: "min-w-[44px] min-h-[44px] rounded-full bg-red-50 flex items-center justify-center shrink-0",
          "aria-label": "מחק מיפוי",
        },
        e.createElement(Se, { className: "w-4 h-4 text-red-500" }),
      ),
    ),
    e.createElement(
      "div",
      { className: "flex items-center gap-2" },
      e.createElement("input", {
        value: row.registrationUrl || "",
        onChange: (ev) => onDraft(row.id, { registrationUrl: ev.target.value }),
        onBlur: () => onCommitText(row.id),
        placeholder: "קישור הרשמה למסלול הזה",
        dir: "ltr",
        className:
          "flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-lg py-2 px-2.5 text-xs text-left outline-none focus:border-emerald-400",
      }),
      e.createElement("input", {
        type: "number",
        min: 0,
        value: row.price === null || row.price === undefined ? "" : row.price,
        onChange: (ev) =>
          onCommitNow(row.id, {
            price: ev.target.value === "" ? null : Number(ev.target.value),
          }),
        placeholder: "מחיר ₪",
        className:
          "w-24 bg-slate-50 border border-slate-200 rounded-lg py-2 px-2 text-sm text-center outline-none focus:border-emerald-400",
      }),
    ),
    e.createElement("input", {
      value: row.note || "",
      onChange: (ev) => onDraft(row.id, { note: ev.target.value }),
      onBlur: () => onCommitText(row.id),
      placeholder: "הערה (לא חובה)",
      className: "w-full bg-transparent text-xs text-slate-400 text-right outline-none",
    }),
  );
}

// בחירת מסלול ההרשמה לפני פתיחת וואטסאפ, כשלקבוצה של השחקן יש יותר ממסלול אחד
// (פעם/פעמיים בשבוע וכו'). כל אפשרות היא קישור אמיתי, כדי שהדפדפן לא יחסום
// את הפתיחה של וואטסאפ כחלון קופץ.
function PaymentTrackPicker({ player, group, tracks, onClose }) {
  return e.createElement(
    "div",
    {
      className:
        "fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center p-3 z-50",
      onClick: onClose,
    },
    e.createElement(
      "div",
      {
        onClick: (ev) => ev.stopPropagation(),
        className:
          "bg-white rounded-2xl w-full max-w-sm p-4 flex flex-col gap-3 max-h-[85vh] overflow-y-auto",
      },
      e.createElement(
        "div",
        { className: "text-right" },
        e.createElement(
          "div",
          { className: "font-bold text-blue-950" },
          "איזה מסלול לשלוח?",
        ),
        e.createElement(
          "div",
          { className: "text-xs text-slate-500" },
          player.name,
          group ? ` · ${group.name}` : "",
        ),
      ),
      tracks.length === 0
        ? e.createElement(
            "p",
            { className: "text-xs text-amber-700 text-right leading-relaxed" },
            'לא הוגדר קישור הרשמה לקבוצה הזו. אפשר להוסיף אותו בטבלת "מיפוי קבוצות מתנ״ס" למטה, ואז הכפתור ישלח את ההודעה עם הקישור.',
          )
        : null,
      ...tracks.map((tr) =>
        e.createElement(
          "a",
          {
            key: tr.id,
            href: ne(normalizePhone(player.parentPhone), paymentMsg(player, group, tr)),
            target: "_blank",
            rel: "noreferrer",
            onClick: onClose,
            className:
              "border border-emerald-200 bg-emerald-50 rounded-xl px-3 py-3 min-h-[44px] flex items-center justify-between gap-2 active:scale-[0.98] transition-transform",
          },
          e.createElement(te, { className: "w-4 h-4 text-emerald-600 shrink-0" }),
          e.createElement(
            "div",
            { className: "text-right flex-1 min-w-0" },
            e.createElement(
              "div",
              { className: "text-sm font-semibold text-emerald-800" },
              trackLabel(tr) || tr.mtnsLabel,
            ),
            e.createElement(
              "div",
              { className: "text-xs text-emerald-700/70 break-words" },
              tr.mtnsLabel,
            ),
          ),
        ),
      ),
      // שליחת כל המסלולים בהודעה אחת, כשההורה הוא זה שיבחר
      tracks.length > 1 &&
        e.createElement(
          "a",
          {
            href: ne(
              normalizePhone(player.parentPhone),
              paymentMsg(player, group, tracks),
            ),
            target: "_blank",
            rel: "noreferrer",
            onClick: onClose,
            className:
              "border border-blue-200 bg-blue-50 rounded-xl px-3 py-3 min-h-[44px] flex items-center justify-between gap-2 active:scale-[0.98] transition-transform",
          },
          e.createElement(te, { className: "w-4 h-4 text-blue-700 shrink-0" }),
          e.createElement(
            "div",
            { className: "text-right flex-1 min-w-0" },
            e.createElement(
              "div",
              { className: "text-sm font-semibold text-blue-900" },
              tracks.length === 2
                ? "שליחת שתי האפשרויות יחד"
                : `שליחת כל ${tracks.length} האפשרויות יחד`,
            ),
            e.createElement(
              "div",
              { className: "text-xs text-blue-800/70" },
              "ההודעה תכלול את כל הקישורים וההורה יבחר",
            ),
          ),
        ),
      e.createElement(
        "a",
        {
          href: ne(normalizePhone(player.parentPhone), paymentMsg(player, group, null)),
          target: "_blank",
          rel: "noreferrer",
          onClick: onClose,
          className:
            "text-xs text-slate-500 underline text-right min-h-[44px] flex items-center justify-end",
        },
        "שליחה בלי קישור הרשמה",
      ),
      e.createElement(
        "button",
        {
          onClick: onClose,
          className:
            "text-sm text-slate-500 min-h-[44px] border border-slate-200 rounded-xl",
        },
        "ביטול",
      ),
    ),
  );
}

// 📝 בקשות הצטרפות מהטופס להורים (worker/src/join.js). הבקשות נכתבות רק בשרת של שולה; כאן המנהל
// מאשר (שחקן חדש בקבוצה), מחבר לשחקן קיים, או דוחה. בכל מקרה הבקשה נמחקת — לא שומרים פרטים מיותרים.
const JOIN_URL = "https://shula-whatsapp.shahar1987.workers.dev/join";
const joinNorm = (v) => String(v || "").replace(/["'׳״\-]/g, "").replace(/\s+/g, " ").trim();
function joinMatches(r, players) {
  let full = joinNorm(r.child),
    [f = "", ...rest] = full.split(" "),
    last = rest.join(" "),
    ph = r.phone ? normalizePhone(r.phone) : "";
  return players
    .filter((p) => !p.deleted)
    .filter((p) => {
      let n = joinNorm(p.name),
        [pf = "", ...pr] = n.split(" "),
        pl = pr.join(" ");
      return (
        n === full ||
        n === `${last} ${f}` ||
        // אותו טלפון הורה + שם משפחה לבד = כנראה אח/ות, לא אותו ילד — צריך גם שם פרטי דומה
        (ph && p.parentPhone && normalizePhone(p.parentPhone) === ph && pf.slice(0, 2) === f.slice(0, 2)) ||
        (last && pl === last && pf.slice(0, 2) === f.slice(0, 2))
      );
    })
    .slice(0, 3);
}
function JoinScreen({ groups: G, players: PL }) {
  // מי הבעלים קובעים החוקים (לפי האימייל); כאן רק מציגים
  return e.createElement(JoinOwnerScreen, { groups: G, players: PL });
}
function JoinOwnerScreen({ groups: G, players: PL }) {
  let [reqs, setReqs] = b(null),
    [cfg, setCfg] = b(null),
    [err, setErr] = b(""),
    [busy, setBusy] = b(""),
    [copied, setCopied] = b(!1),
    [pick, setPick] = b({}); // הקבוצה שהבעלים בחר לכל בקשה (ההורה לא בוחר)
  let onErr = (e2) => (setReqs([]), setErr(e2.code === "permission-denied" ? "בקשות ההצטרפות פתוחות רק לבעלים." : e2.message));
  j(() => {
    let a = ae(
        M(P, "joinRequests"),
        (sn) => setReqs(sn.docs.map((d) => ({ id: d.id, ...d.data() })).sort((x, y) => String(x.createdAt).localeCompare(String(y.createdAt)))),
        onErr,
      ),
      c2 = ae(S(P, "joinConfig", "main"), (d) => setCfg(d.exists() ? d.data() : {}), onErr);
    return () => (a(), c2());
  }, []);
  let save = (patch) => De(S(P, "joinConfig", "main"), patch, { merge: !0 }).catch((e2) => setErr("השמירה נכשלה: " + e2.message)),
    newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => "abcdefghjkmnpqrstuvwxyz23456789"[x % 31]).join(""),
    link = cfg && cfg.code ? `${JOIN_URL}?k=${cfg.code}` : "",
    groupName = (id) => (G.find((g) => g.id === id) || {}).name || "קבוצה שנמחקה",
    gidOf = (r) => pick[r.id] || (G.some((g) => g.id === r.groupId) ? r.groupId : ""),
    // הכתיבה לשחקן ומחיקת הבקשה באותה פעולה — אין כפילות ואין בקשה שנעלמת בלי שנשמר כלום
    act = async (r, fn) => {
      if (busy) return;
      setBusy(r.id);
      setErr("");
      try {
        let bt = Te(P);
        fn(bt);
        bt.delete(S(P, "joinRequests", r.id));
        await bt.commit();
      } catch (e2) {
        setErr("הפעולה נכשלה: " + e2.message);
      } finally {
        setBusy("");
      }
    },
    approve = (r, trial) =>
      gidOf(r) &&
      act(r, (bt) =>
        bt.set(S(P, "players", `join_${r.id}`), {
          name: r.child,
          groupId: gidOf(r),
          parentName: r.parent || "",
          parentPhone: r.phone ? normalizePhone(r.phone) : "",
          joinDate: E(),
          endDate: null,
          isActive: !0,
          ...(trial ? { trial: !0 } : {}),
        }),
      ),
    linkTo = (r, p) =>
      askConfirm(`${r.child} הוא ${p.name} שכבר באפליקציה? הבקשה תימחק ולא יתווסף ילד חדש.`, { yes: "כן, אותו ילד" }).then(
        (ok) =>
          ok &&
          act(r, (bt) => {
            let patch = {};
            if (!p.parentPhone && r.phone) patch.parentPhone = normalizePhone(r.phone);
            if (!p.parentName && r.parent) patch.parentName = r.parent;
            Object.keys(patch).length && bt.update(S(P, "players", p.id), patch);
          }),
      ),
    reject = (r) => askConfirm(`למחוק את הבקשה של ${r.child}?`, { yes: "כן, למחוק", danger: !0 }).then((ok) => ok && act(r, () => {})),
    on = !!(cfg && cfg.enabled && cfg.code);
  return e.createElement(
    "div",
    { className: "px-4 pt-4 pb-6 flex flex-col gap-4 text-right" },
    err && e.createElement("p", { className: "text-sm text-red-700 bg-red-50 rounded-xl p-3" }, err),
    e.createElement("h2", { className: "text-xl font-extrabold text-blue-950 px-1" }, "ממתינות לאישור", reqs && reqs.length ? ` (${reqs.length})` : ""),
    reqs === null
      ? e.createElement("p", { className: "text-sm text-slate-500 px-1" }, "טוען…")
      : reqs.length === 0
        ? e.createElement("p", { className: "text-sm text-slate-500 px-1" }, "אין בקשות חדשות")
        : reqs.map((r) => {
            let ms = joinMatches(r, PL);
            return e.createElement(
              "div",
              { key: r.id, className: "rounded-2xl bg-white ios-card p-4 flex flex-col gap-3" },
              e.createElement(
                "div",
                null,
                e.createElement("div", { className: "text-lg font-bold text-blue-950" }, r.child),
                e.createElement("div", { className: "text-sm text-slate-500" }, r.parent, " ", e.createElement("span", { dir: "ltr" }, r.phone)),
                r.note && e.createElement("div", { className: "text-sm text-slate-600 mt-1" }, "״", r.note, "״"),
              ),
              ms.map((p) =>
                e.createElement(
                  "button",
                  {
                    key: p.id,
                    disabled: busy === r.id,
                    onClick: () => linkTo(r, p),
                    className: "rounded-xl bg-amber-50 text-amber-800 text-sm font-semibold px-3 py-2.5 text-right disabled:opacity-50",
                  },
                  `נראה כמו ${p.name} (${groupName(p.groupId)}${p.isActive ? "" : ", בארכיון"}) — זה אותו ילד, לא להוסיף שוב`,
                ),
              ),
              e.createElement(
                "select",
                {
                  value: gidOf(r),
                  onChange: (ev) => setPick({ ...pick, [r.id]: ev.target.value }),
                  "aria-label": "קבוצה",
                  className: "min-h-[48px] rounded-xl bg-slate-50 px-3 text-right font-semibold text-blue-950 outline-none",
                },
                e.createElement("option", { value: "" }, "לאיזו קבוצה?"),
                G.map((g) => e.createElement("option", { key: g.id, value: g.id }, g.name)),
              ),
              e.createElement(
                "div",
                { className: "grid grid-cols-[1fr_1fr_auto] gap-2" },
                e.createElement(
                  "button",
                  { disabled: busy === r.id || !gidOf(r), onClick: () => approve(r), className: "min-h-[48px] rounded-full bg-emerald-600 text-white font-bold disabled:opacity-50" },
                  ms.length ? "בכל זאת ילד חדש — להוסיף" : "הוספה לקבוצה",
                ),
                e.createElement(
                  "button",
                  { disabled: busy === r.id || !gidOf(r), onClick: () => approve(r, !0), className: "min-h-[48px] rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold disabled:opacity-50" },
                  "לאימון ניסיון",
                ),
                e.createElement("button", { disabled: busy === r.id, onClick: () => reject(r), className: "min-h-[48px] px-4 rounded-full bg-slate-100 text-slate-600 font-semibold disabled:opacity-50" }, "דחייה"),
              ),
            );
          }),
    e.createElement("h2", { className: "text-xl font-extrabold text-blue-950 px-1 mt-2" }, "הטופס להורים"),
    cfg &&
      e.createElement(
        "div",
        { className: "rounded-2xl bg-white ios-card p-4 flex flex-col gap-4" },
        e.createElement(
          "label",
          { className: "flex items-center justify-between gap-3 min-h-[44px]" },
          e.createElement("span", { className: "font-bold text-blue-950" }, on ? "הטופס פתוח" : "הטופס סגור"),
          e.createElement("input", {
            type: "checkbox",
            checked: on,
            className: "w-6 h-6 accent-emerald-600",
            onChange: (ev) => save(ev.target.checked ? { enabled: !0, code: cfg.code || newCode() } : { enabled: !1 }),
          }),
        ),
        on &&
          e.createElement(
            "div",
            { className: "grid grid-cols-2 gap-2" },
            e.createElement(
              "button",
              {
                onClick: () => navigator.clipboard && navigator.clipboard.writeText(link).then(() => (setCopied(!0), setTimeout(() => setCopied(!1), 2e3))),
                className: "min-h-[48px] rounded-full bg-blue-900 text-white font-bold",
              },
              copied ? "הועתק ✓" : "העתקת קישור",
            ),
            e.createElement("a", { href: `${JOIN_URL}/print?k=${cfg.code}`, target: "_blank", rel: "noopener", className: "min-h-[48px] rounded-full bg-emerald-600 text-white font-bold grid place-items-center" }, "דף להדפסה"),
            e.createElement(
              "button",
              {
                onClick: () => askConfirm("ליצור קישור חדש? הברקוד והקישור הישנים יפסיקו לעבוד.", { yes: "כן, קישור חדש" }).then((ok) => ok && save({ code: newCode() })),
                className: "col-span-2 min-h-[44px] text-sm font-semibold text-slate-500",
              },
              "קישור חדש (מבטל את הישן)",
            ),
          ),
      ),
  );
}
function PaymentsScreen({ players: t, groups: s, readOnly: RO }) {
  let [a, l] = b(""),
    // "unpaid" | "paid" | "all" — נבחר מהמספרים הגדולים בראש המסך
    [view, setView] = b("unpaid"),
    [sync, setSync] = b(null),
    [syncRequest, setSyncRequest] = b(null),
    [mappings, setMappings] = b([]),
    [drafts, setDrafts] = b({}),
    [newLabel, setNewLabel] = b(""),
    [newGroupId, setNewGroupId] = b(""),
    [newSessions, setNewSessions] = b(""),
    // הצעות שכבר טופלו בלחיצה (אושרו או נדחו) — נעלמות מיד מהמסך, בלי לחכות
    // לסנכרון הבא שמחשב מחדש את רשימת ההצעות בשרת
    [handledSuggestions, setHandledSuggestions] = b({}),
    // הצעות שטופלו בעבר ונשמרו ב-Firestore — כדי שלא יחזרו אחרי יציאה וכניסה
    [syncIgnores, setSyncIgnores] = b([]),
    // השחקן שנבחר לשליחת הודעת תשלום, כשצריך לבחור בין כמה מסלולי הרשמה
    [payTarget, setPayTarget] = b(null),
    seededRef = e.useRef(!1),
    linksRef = e.useRef(!1);
  j(() => {
    let unsub = ae(S(P, "system", "paymentSyncIgnores"), (snap) =>
      setSyncIgnores((snap.exists() ? snap.data().keys : null) || []),
    );
    return unsub;
  }, []);
  j(() => {
    let unsub = ae(S(P, "system", "paymentSync"), (snap) =>
      setSync(snap.exists() ? snap.data() : null),
    );
    return unsub;
  }, []);
  j(() => {
    let unsub = ae(S(P, "system", "paymentSyncRequest"), (snap) =>
      setSyncRequest(snap.exists() ? snap.data() : null),
    );
    return unsub;
  }, []);
  j(() => {
    let unsub = ae(M(P, "paymentMappings"), (snap) => {
      let rows = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((x, y) => (x.mtnsLabel || "").localeCompare(y.mtnsLabel || "", "he"));
      setMappings(rows);
      if (!RO && snap.empty && !seededRef.current) {
        seededRef.current = !0;
        fsGetDoc(S(P, "system", "paymentMappingsSeeded")).then((flagSnap) => {
          if (flagSnap.exists()) return;
          let batch = Te(P);
          DEFAULT_PAYMENT_MAPPINGS.forEach((row, idx) =>
            batch.set(S(P, "paymentMappings", `seed-${idx}`), row),
          );
          batch.set(S(P, "system", "paymentMappingsSeeded"), {
            seededAt: new Date().toISOString(),
          });
          batch.set(S(P, "system", "paymentLinksSeeded"), {
            seededAt: new Date().toISOString(),
          });
          // 11.12: בלי זה, כישלון השאיר את הטבלה ריקה בלי שאף אחד ידע. ניסיון חוזר רק בכניסה הבאה למסך,
          // כי שמירה שנדחתה מחזירה את המסך לריק — ניסיון מיידי היה נכנס ללולאה של הודעות
          batch.commit().catch((err) => {
            console.warn("payment mappings seed failed:", err);
            askNotice("שמירת טבלת המסלולים והקישורים לתשלום נכשלה: " + (err.code || err.message) + ". אנסה שוב בכניסה הבאה למסך התשלומים.");
          });
        }).catch((err) => console.warn("payment mappings seed check failed:", err));
      }
      // השלמה של קישורי ההרשמה והמחירים לטבלה שכבר נזרעה בלי השדות האלה, ושל
      // שורות מסלול שחסרו בה לגמרי. רצה פעם אחת לכל גרסה (PAYMENT_LINKS_VERSION)
      // — כך אפשר לשגר תיקון לשמות/מחירים בלי לדרוס עריכה ידנית בכל טעינה.
      if (!RO && !snap.empty && !linksRef.current) {
        linksRef.current = !0;
        fsGetDoc(S(P, "system", "paymentLinksSeeded")).then((flagSnap) => {
          let seen = flagSnap.exists() ? Number(flagSnap.data().version) || 1 : 0;
          if (seen >= PAYMENT_LINKS_VERSION) return;
          let byLabel = new Map(
              rows.map((r) => [String(r.mtnsLabel || "").trim(), r]),
            ),
            batch = Te(P);
          DEFAULT_PAYMENT_MAPPINGS.forEach((def, idx) => {
            // שורה שנוצרה בגרסה קודמת תחת שם שגוי מזוהה לפי הכינוי הישן שלה,
            // ומקבלת את השם הנכון במקום ליצור כפילות
            let legacy = PAYMENT_LABEL_FIXES[def.mtnsLabel],
              existing =
                byLabel.get(def.mtnsLabel) || (legacy && byLabel.get(legacy));
            if (!existing) {
              batch.set(S(P, "paymentMappings", `link-${idx}`), def);
              return;
            }
            let patch = {};
            if (existing.mtnsLabel !== def.mtnsLabel)
              patch.mtnsLabel = def.mtnsLabel;
            if (def.registrationUrl && !existing.registrationUrl)
              patch.registrationUrl = def.registrationUrl;
            if (def.price && !existing.price) patch.price = def.price;
            if (Object.keys(patch).length)
              batch.set(S(P, "paymentMappings", existing.id), patch, {
                merge: !0,
              });
          });
          batch.set(S(P, "system", "paymentLinksSeeded"), {
            version: PAYMENT_LINKS_VERSION,
            seededAt: new Date().toISOString(),
          });
          // 11.12: בלי זה, כישלון השאיר את הודעות "לא שילם" בלי קישור הרשמה ומחיר, ואף אחד לא ידע
          batch.commit().catch((err) => {
            console.warn("payment links update failed:", err);
            askNotice("עדכון הקישורים והמחירים לתשלום נכשל: " + (err.code || err.message) + ". הודעות התשלום עלולות לצאת בלי קישור עד שזה יעבור. אנסה שוב בכניסה הבאה.");
          });
        }).catch((err) => console.warn("payment links check failed:", err));
      }
    });
    return unsub;
  }, [RO]);
  // מסלולי ההרשמה של קבוצה, לפי טבלת המיפוי: רק שורות עם קישור, מהזול ליקר
  let tracksFor = (groupId) =>
      mappings
        .filter((r) => r.groupId === groupId && r.registrationUrl)
        .sort(
          (r1, r2) => (r1.sessionsPerWeek || 0) - (r2.sessionsPerWeek || 0),
        ),
    mappableGroups = s.filter((g) => !isPaymentExcludedGroup(g)),
    excludedGroupIds = new Set(
      s.filter((g) => isPaymentExcludedGroup(g)).map((g) => g.id),
    ),
    multiKids = multiGroupKids(t, s, excludedGroupIds),
    familyFlags = (sync?.sameFamilyFlags || [])
      .map((f) => ({
        group: s.find((g) => g.id === f.groupId),
        names: (f.playerIds || [])
          .map((id) => t.find((p) => p.id === id)?.name)
          .filter(Boolean),
      }))
      .filter((f) => f.names.length >= 2),
    suggestions = (sync?.nameSuggestions || [])
      .map((sg) => ({
        fileName: sg.fileName,
        group: s.find((g) => g.id === sg.groupId),
        candidates: (sg.candidates || [])
          .map((c) => {
            let player = t.find((p) => p.id === c.playerId);
            return {
              ...c,
              player,
              // קבוצת השחקן באפליקציה — מוצגת כשהיא שונה מהקבוצה שבקובץ
              otherGroupName:
                player && player.groupId !== sg.groupId
                  ? s.find((g) => g.id === player.groupId)?.name || ""
                  : "",
            };
          })
          .filter(
            (c) =>
              c.player &&
              c.player.isActive &&
              !c.player.deleted &&
              !handledSuggestions[`${c.playerId}::${sg.fileName}`] &&
              !syncIgnores.includes(`${c.playerId}::${sg.fileName}`),
          ),
      }))
      .filter((sg) => sg.candidates.length > 0),
    markSuggestionHandled = (playerId, fileName) =>
      setHandledSuggestions((h) => ({ ...h, [`${playerId}::${fileName}`]: !0 })),
    // אישור הצעת תיקון: מעדכן את השם, מסמן ששילם ורושם ב-ignores בפעולה אטומית אחת
    applySuggestion = async (playerId, fileName, currentName) => {
      if (
        !(await askConfirm(
          currentName === fileName
            ? `לסמן ש"${fileName}" שילם?`
            : `לשנות את השם באפליקציה מ"${currentName}" ל"${fileName}" ולסמן ששילם?`,
        ))
      )
        return;
      // notPayingSource: "manual" — האישור שלך גובר על הסנכרון, כך שההרצה הבאה
      // לא תחזיר אותו לרשימת הלא-משלמים גם כשבקובץ הוא רשום תחת קבוצה אחרת
      let batch = Te(P);
      batch.update(S(P, "players", playerId), {
        name: fileName,
        notPaying: !1,
        notPayingSource: "manual",
      });
      batch.set(
        S(P, "system", "paymentSyncIgnores"),
        { keys: fsArrayUnion(`${playerId}::${fileName}`) },
        { merge: !0 },
      );
      batch
        .commit()
        .then(() => markSuggestionHandled(playerId, fileName))
        .catch((err) => askNotice("העדכון נכשל: " + (err.message || err)));
    },
    // רישום אטומי ב-Firestore שההצעה טופלה — בלי לדרוס סימונים מקבילים
    persistHandledSuggestion = (playerId, fileName) =>
      De(
        S(P, "system", "paymentSyncIgnores"),
        { keys: fsArrayUnion(`${playerId}::${fileName}`) },
        { merge: !0 },
      ),
    // דחיית הצעה
    ignoreSuggestion = (playerId, fileName) => {
      persistHandledSuggestion(playerId, fileName)
        .then(() => markSuggestionHandled(playerId, fileName))
        .catch((err) => askNotice("השמירה נכשלה: " + (err.message || err)));
    },
    syncPending =
      !!syncRequest?.requestedAt &&
      (!syncRequest.handledAt || syncRequest.handledAt < syncRequest.requestedAt),
    triggerManualSync = () => {
      De(
        S(P, "system", "paymentSyncRequest"),
        { requestedAt: new Date().toISOString() },
        { merge: !0 },
      ).catch((err) => askNotice("שליחת בקשת הרענון נכשלה: " + (err.message || err)));
    },
    updateDraft = (id, patch) =>
      setDrafts((d) => ({ ...d, [id]: { ...(d[id] || {}), ...patch } })),
    commitMappingNow = (id, patch) =>
      O(S(P, "paymentMappings", id), patch).catch((err) =>
        askNotice("שמירת המיפוי נכשלה: " + (err.message || err)),
      ),
    commitMappingText = (id) => {
      let patch = drafts[id];
      if (!patch) return;
      commitMappingNow(id, patch);
      setDrafts((d) => {
        let n = { ...d };
        delete n[id];
        return n;
      });
    },
    deleteMapping = (id) => {
      askConfirm("למחוק את שורת המיפוי הזו?", { yes: "כן, למחוק", danger: !0 }).then((ok) => ok &&
        Ee(S(P, "paymentMappings", id)).catch((err) =>
          askNotice("מחיקה נכשלה: " + (err.message || err)),
        ));
    },
    addMapping = () => {
      if (!newLabel.trim()) return;
      V(M(P, "paymentMappings"), {
        mtnsLabel: newLabel.trim(),
        groupId: newGroupId || null,
        sessionsPerWeek: newSessions === "" ? null : Number(newSessions),
        note: "",
      })
        .then(() => {
          setNewLabel("");
          setNewGroupId("");
          setNewSessions("");
        })
        .catch((err) => askNotice("הוספת מיפוי נכשלה: " + (err.message || err)));
    };
  let coveredGroupIds = new Set(mappings.map((m) => m.groupId)),
    toggle = (p) => {
      RO ||
        O(S(P, "players", p.id), {
          notPaying: !p.notPaying,
          notPayingSource: "manual",
        }).catch((err) => askNotice("שמירה נכשלה: " + (err.message || err)));
    },
    base = t
      .filter((m) => m.isActive && !m.deleted)
      .filter((m) => !excludedGroupIds.has(m.groupId))
      .filter((m) =>
        view === "all"
          ? !0
          : view === "paid"
            ? !m.notPaying && coveredGroupIds.has(m.groupId)
            : m.notPaying,
      )
      .filter(
        (m) =>
          (m.name || "").includes(a) || (m.parentName || "").includes(a),
      ),
    n = s
      .map((m) => ({ group: m, players: base.filter((o) => o.groupId === m.id) }))
      .filter((m) => m.players.length > 0),
    totalNotPaying = t.filter(
      (m) => m.isActive && !m.deleted && m.notPaying && !excludedGroupIds.has(m.groupId),
    ).length,
    // "שילמו" = שחקן פעיל בקבוצה שממופה לקובץ המתנ"ס שאינו מסומן כלא משלם,
    // כלומר הקובץ זיהה אותו כמשלם (או שאישרת אותו ידנית).
    paidByGroup = s
      .map((g) => ({
        group: g,
        players: t.filter(
          (p) =>
            p.isActive &&
            !p.deleted &&
            p.groupId === g.id &&
            coveredGroupIds.has(p.groupId) &&
            !excludedGroupIds.has(p.groupId) &&
            !p.notPaying,
        ),
      }))
      .filter((x) => x.players.length > 0),
    totalPaid = paidByGroup.reduce((n, x) => n + x.players.length, 0),
    // ילד שמתאמן ביותר מקבוצה אחת רשום כשחקן נפרד בכל קבוצה. מזהים אותו לפי שם זהה
    // + טלפון הורה זהה (בלי טלפון תקין לא מאחדים — שני ילדים באותו שם הם לא אותו ילד),
    // ומסכמים כמה אימונים בשבוע הוא מתאמן בכל הקבוצות יחד. קריאה בלבד.
    multiGroup = (() => {
      let by = {};
      t.filter((p) => p.isActive && !p.deleted && isValidPhone(p.parentPhone || "")).forEach((p) => {
        let k = normalizeHeName(p.name) + "|" + normalizePhone(p.parentPhone);
        (by[k] = by[k] || []).push(p);
      });
      return Object.values(by)
        .filter((ps) => new Set(ps.map((p) => p.groupId)).size > 1)
        .map((ps) => {
          let items = ps.map((p) => {
            let g = s.find((x) => x.id === p.groupId),
              n =
                (Array.isArray(p.trainingDays) && p.trainingDays.length) ||
                (g && Array.isArray(g.days) ? g.days.length : 0);
            return { p, g, n };
          });
          return { name: ps[0].name, items, total: items.reduce((a, x) => a + x.n, 0) };
        })
        .sort((a, c) => c.total - a.total);
    })(),
    // למה בדיוק השחקן הזה מסומן כלא משלם — בלי זה אי אפשר להבדיל בין
    // "באמת לא נרשם" לבין "נרשם, אבל השם בקובץ כתוב אחרת"
    reasonText = (id) => {
      let r = sync?.notPayingReasons?.[id];
      return r === "no-phone"
        ? "אין טלפון הורה תקין באפליקציה — אי אפשר להצליב מול הקובץ"
        : r === "phone-in-file"
          ? "הטלפון שלו כן מופיע בקובץ, אבל בשם אחר — כדאי לבדוק"
          : r === "not-in-file"
            ? "לא נמצא בקובץ הרישום"
            : "";
    },
    // מי שילם על פחות אימונים בשבוע ממה שהקבוצה שלו מתאמנת בפועל
    sessionGaps = (sync?.sessionGaps || [])
      .map((g) => ({
        ...g,
        player: t.find((p) => p.id === g.playerId),
        group: s.find((x) => x.id === g.groupId),
      }))
      .filter((g) => g.player && g.player.isActive && !g.player.deleted),
    exportNotPayingCsv = () => {
      let rows = [["שם", "קבוצה", "שם הורה", "טלפון", "סיבה"]];
      t.filter(
        (p) =>
          p.isActive &&
          !p.deleted &&
          p.notPaying &&
          !excludedGroupIds.has(p.groupId),
      ).forEach((p) =>
        rows.push([
          p.name || "",
          s.find((g) => g.id === p.groupId)?.name || "",
          p.parentName || "",
          p.parentPhone || "",
          reasonText(p.id),
        ]),
      );
      // downloadCsv: csvEscape (תא שמתחיל ב-= לא הופך לנוסחה באקסל), BOM, ושחרור הקישור באיחור (ספארי)
      downloadCsv(`לא-משלמים-${new Date().toLocaleDateString("en-CA")}.csv`, rows[0], rows.slice(1));
    };
  // 10.10: המסך סודר מחדש. למעלה שני מספרים גדולים (לא שילמו / שילמו) שהם גם הסינון,
  // מתחתם הרשימה עצמה. כל מה שאינו הרשימה — הצעות לבדיקה, סנכרון, מיפוי — מקופל.
  let fold = (title, count, tone, open, ...kids) =>
      e.createElement(
        "details",
        {
          open,
          className: `rounded-xl border ${tone === "amber" ? "bg-amber-50 border-amber-200" : "bg-white border-slate-200"}`,
        },
        e.createElement(
          "summary",
          {
            className: `cursor-pointer min-h-[52px] px-4 flex items-center justify-between gap-2 text-sm font-semibold ${tone === "amber" ? "text-amber-900" : "text-blue-950"}`,
          },
          title,
          count != null
            ? e.createElement(
                "span",
                {
                  className: `shrink-0 min-w-[28px] text-center rounded-full px-2 py-0.5 text-xs font-bold ${tone === "amber" ? "bg-amber-200 text-amber-900" : "bg-slate-100 text-slate-600"}`,
                },
                count,
              )
            : null,
        ),
        e.createElement("div", { className: "px-4 pb-4 flex flex-col gap-3" }, ...kids),
      ),
    stat = (key, num, label, color) =>
      e.createElement(
        "button",
        {
          onClick: () => setView(key),
          "aria-pressed": view === key,
          className: `flex-1 min-h-[88px] rounded-xl border-2 px-3 py-2 flex flex-col items-center justify-center transition-colors ${view === key ? (color === "red" ? "border-red-400 bg-red-50" : "border-emerald-400 bg-emerald-50") : "border-slate-200 bg-white"}`,
        },
        e.createElement(
          "span",
          { className: `text-3xl font-bold leading-none ${color === "red" ? "text-red-700" : "text-emerald-700"}` },
          num,
        ),
        e.createElement("span", { className: "text-sm font-semibold text-slate-700 mt-1" }, label),
      ),
    reviewCount =
      suggestions.length +
      (sync?.ambiguousNames?.length ? 1 : 0) +
      familyFlags.length +
      sessionGaps.length,
    subTitle = (txt) => e.createElement("p", { className: "text-sm font-semibold text-blue-950" }, txt),
    note = (txt) => e.createElement("p", { className: "text-xs text-slate-500 leading-relaxed" }, txt);
  return e.createElement(
    "div",
    { className: "desk-grid px-4 pt-4 pb-6 flex flex-col gap-4" },
    sync?.needsReview && sync?.partialFile
      ? e.createElement(
          "div",
          {
            className:
              "bg-red-50 border-2 border-red-300 rounded-xl px-4 py-3 flex flex-col gap-1",
          },
          e.createElement(
            "p",
            { className: "text-sm font-semibold text-red-900" },
            "הסנכרון נעצר — הקובץ בדרייב נראה חלקי",
          ),
          e.createElement(
            "p",
            { className: "text-xs text-red-700 leading-relaxed" },
            `בקובץ האחרון ${sync.partialFile.rows} שורות לעומת ${sync.partialFile.prevRows} בהרצה הקודמת. כדי לא לסמן בטעות שחקנים ששילמו, שום סימון לא שונה והרשימה למטה היא עדיין זו מהסנכרון הקודם. אם הקובץ באמת התעדכן — להעלות אותו שוב במלואו וללחוץ רענון.`,
          ),
        )
      : null,
    e.createElement(
      "div",
      { className: "flex flex-col gap-2" },
      e.createElement(
        "div",
        { className: "flex gap-3" },
        stat("unpaid", totalNotPaying, "לא שילמו", "red"),
        stat("paid", totalPaid, "שילמו", "green"),
      ),
      e.createElement(
        "p",
        { className: "text-xs text-slate-500 text-center" },
        syncPending
          ? "מתבצע רענון מהקובץ בדרייב. הרשימה תתעדכן לבד, בדרך כלל תוך כ-15 דקות"
          : sync
            ? `עודכן מהקובץ בדרייב: ${new Date(sync.updatedAt).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })}`
            : "עדיין לא בוצע עדכון מהקובץ בדרייב",
      ),
      sync?.reconciliation && !sync.reconciliation.fileBalanced
        ? e.createElement(
            "p",
            { className: "text-sm text-red-700 font-semibold leading-relaxed text-center" },
            "יש פער בין הקובץ לספירה. כדאי לבדוק ב\"סנכרון והגדרות\" לפני שמסיקים מסקנות",
          )
        : null,
      sync?.reconciliation?.lowCoverage
        ? e.createElement(
            "p",
            { className: "text-sm text-red-700 font-semibold leading-relaxed text-center" },
            "בקובץ הרבה פחות שורות ממספר השחקנים הפעילים. ייתכן שזה קובץ חלקי, אל תסיק שכולם לא משלמים.",
          )
        : null,
    ),
    !RO &&
      reviewCount > 0 &&
      fold(
        "שמות שכדאי לבדוק",
        reviewCount,
        "amber",
        !1,
        suggestions.length > 0 &&
          e.createElement(
            "div",
            { className: "flex flex-col gap-2" },
            subTitle(`${suggestions.length} שמות בקובץ שכנראה כתובים אחרת באפליקציה`),
            note(
              "לכל שורה: השם כפי שהוא בקובץ המתנ\"ס, ומתחת השחקן באפליקציה. אישור משנה את השם באפליקציה לשם שבקובץ ומסמן שהוא שילם.",
            ),
        suggestions.map((sg, idx) =>
          e.createElement(
            "div",
            {
              key: idx,
              className: "bg-white border border-blue-200 rounded-lg p-2.5 flex flex-col gap-2",
            },
            e.createElement(
              "p",
              { className: "text-xs font-semibold text-slate-800" },
              `בקובץ: ${sg.fileName}`,
              sg.group
                ? e.createElement(
                    "span",
                    { className: "font-normal text-slate-400" },
                    ` \xB7 ${sg.group.name}`,
                  )
                : null,
            ),
            sg.candidates.map((c) =>
              e.createElement(
                "div",
                {
                  key: c.playerId,
                  className: "flex items-center justify-between gap-2 flex-wrap",
                },
                e.createElement(
                  "span",
                  { className: "text-xs text-slate-600" },
                  `באפליקציה: ${c.player.name}`,
                  c.otherGroupName
                    ? e.createElement(
                        "span",
                        { className: "text-xs text-slate-400" },
                        ` \xB7 בקבוצה ${c.otherGroupName}`,
                      )
                    : null,
                  e.createElement(
                    "span",
                    {
                      className:
                        c.kind === "typo" || c.kind === "other-group"
                          ? "text-xs text-emerald-600"
                          : c.kind === "phone-family"
                            ? "text-xs text-blue-600"
                            : "text-xs text-amber-600",
                    },
                    c.kind === "phone-family"
                      ? " \xB7 אותו טלפון בקובץ — לוודא מי מבני המשפחה"
                      : c.kind === "typo"
                      ? " \xB7 כנראה אותו אדם"
                      : c.kind === "other-group"
                        ? " \xB7 שם זהה לגמרי, רק הקבוצה שונה"
                        : c.kind === "other-group-typo"
                          ? " \xB7 שם דומה בקבוצה אחרת"
                          : " \xB7 רק שם משפחה זהה",
                  ),
                ),
                e.createElement(
                  "span",
                  { className: "flex items-center gap-1.5" },
                  e.createElement(
                    "button",
                    {
                      onClick: () =>
                        applySuggestion(c.playerId, sg.fileName, c.player.name),
                      className:
                        "bg-emerald-600 text-white text-xs font-semibold rounded-md px-2.5 py-1.5",
                    },
                    "עדכן וסמן ששילם",
                  ),
                  e.createElement(
                    "button",
                    {
                      onClick: () => ignoreSuggestion(c.playerId, sg.fileName),
                      className: "text-xs text-slate-400 underline px-1",
                    },
                    "לא רלוונטי",
                  ),
                ),
              ),
            ),
          ),
        ),
          ),
        sync?.ambiguousNames?.length
          ? e.createElement(
              "div",
              { className: "flex flex-col gap-1" },
              subTitle("שני שחקנים עם אותו שם בדיוק באותה קבוצה"),
              note(
                sync.ambiguousNames.join(", ") +
                  ". עד שהשמות יהיו שונים אי אפשר לדעת מי מהם שילם, ולכן שניהם נשארים ברשימת הלא משלמים.",
              ),
            )
          : null,
        familyFlags.length > 0 &&
          e.createElement(
            "div",
            { className: "flex flex-col gap-1" },
            subTitle("אותו שם משפחה אצל כמה משלמים באותה קבוצה"),
            note("כדאי לוודא שהשמות באפליקציה ברורים ומובחנים."),
            familyFlags.map((f, idx) =>
              e.createElement(
                "p",
                { key: idx, className: "text-xs text-slate-700" },
                `${f.group?.name || "קבוצה"}: ${f.names.join(" \xB7 ")}`,
              ),
            ),
          ),
        sessionGaps.length > 0 &&
          e.createElement(
            "div",
            { className: "flex flex-col gap-1" },
            subTitle(`${sessionGaps.length} שחקנים שילמו על פחות אימונים ממה שהקבוצה מתאמנת`),
            note(
              "זה לא בהכרח חוב. יש מי שנרשם בכוונה לפעם בשבוע, אבל שווה לוודא.",
            ),
            sessionGaps.map((g, idx) =>
              e.createElement(
                "p",
                { key: idx, className: "text-xs text-slate-700" },
                `${g.player.name} \xB7 ${g.group?.name || "קבוצה"} \xB7 שילם על ${g.paid} בשבוע, הקבוצה מתאמנת ${g.actual}`,
                g.label
                  ? e.createElement(
                      "span",
                      { className: "text-slate-500" },
                      ` \xB7 בקובץ: ${g.label}`,
                    )
                  : null,
              ),
            ),
          ),
      ),
    multiKids.length > 0 &&
      e.createElement(
        "details",
        { className: "bg-white rounded-xl border border-slate-200 px-4 py-3 text-right" },
        e.createElement(
          "summary",
          { className: "text-sm font-semibold text-blue-950 cursor-pointer min-h-[28px]" },
          `ילדים בכמה קבוצות (${multiKids.length})`,
        ),
        e.createElement(
          "div",
          { className: "flex flex-col divide-y divide-slate-100 mt-2" },
          multiKids.map((k, idx) =>
            e.createElement(
              "div",
              { key: idx, className: "py-2 flex flex-col gap-0.5" },
              e.createElement(
                "p",
                { className: "text-sm font-medium text-blue-950" },
                k.name,
                k.total !== null &&
                  e.createElement("span", { className: "font-bold" }, ` \xB7 ${k.total} אימונים בשבוע`),
                k.notPaying &&
                  e.createElement("span", { className: "text-red-700 font-semibold" }, " \xB7 לא שילם"),
              ),
              e.createElement(
                "p",
                { className: "text-xs text-slate-600" },
                k.parts
                  .map((x) => `${x.group?.name || "קבוצה"}${x.sessions !== null ? ` (${x.sessions})` : ""}`)
                  .join(" \xB7 "),
              ),
            ),
          ),
        ),
      ),
    e.createElement(
      "div",
      { className: "relative" },
      e.createElement(Ne, {
        className:
          "w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2",
      }),
      e.createElement("input", {
        value: a,
        onChange: (m) => l(m.target.value),
        placeholder: "חיפוש לפי שם שחקן או הורה",
        className:
          "w-full bg-white border border-slate-200 rounded-xl py-3 pr-9 pl-3 text-base text-right outline-none focus:border-emerald-400",
      }),
    ),
    !RO &&
      e.createElement(
        "button",
        {
          onClick: () => setView((v) => (v === "all" ? "unpaid" : "all")),
          className: "self-start text-sm text-blue-900 underline min-h-[44px]",
        },
        view === "all" ? "חזרה לרשימת מי שלא שילם" : "הצג את כל השחקנים, כדי לסמן ידנית",
      ),
    n.length === 0 &&
      e.createElement(
        "p",
        { className: "text-center text-sm text-slate-500 py-8" },
        a
          ? "לא נמצאו תוצאות"
          : view === "paid"
            ? "עדיין אף אחד לא זוהה כמשלם"
            : view === "unpaid"
              ? "כל השחקנים שילמו 🎉"
              : "לא נמצאו שחקנים",
      ),
    n.map(({ group: m, players: o }) =>
      e.createElement(
        "div",
        { key: m.id, className: "desk-half flex flex-col gap-1.5" },
        e.createElement(
          "h3",
          { className: "text-sm font-semibold text-slate-600 px-1 flex items-center gap-2" },
          m.name,
          e.createElement("span", { className: "text-xs font-normal text-slate-400" }, o.length),
        ),
        e.createElement(
          "div",
          {
            className:
              "bg-white rounded-xl border border-slate-200 divide-y divide-slate-100",
          },
          o.map((x) =>
            e.createElement(
              "div",
              {
                key: x.id,
                className: "px-4 py-3 flex items-center justify-between gap-3",
              },
              e.createElement(
                "div",
                { className: "text-right flex-1 min-w-0" },
                e.createElement(
                  "div",
                  { className: "text-base font-semibold text-blue-950 flex items-center gap-1.5" },
                  x.name,
                  view === "all" && x.notPaying
                    ? e.createElement(
                        "span",
                        { className: "text-xs font-normal bg-red-100 text-red-700 rounded-full px-2 py-0.5" },
                        "לא שילם",
                      )
                    : null,
                ),
                x.parentName || x.parentPhone
                  ? e.createElement(
                      "div",
                      { className: "text-xs text-slate-500" },
                      x.parentName ? x.parentName + " \xB7 " : "",
                      e.createElement("span", { dir: "ltr" }, x.parentPhone || ""),
                    )
                  : null,
                x.notPaying && reasonText(x.id)
                  ? e.createElement(
                      "div",
                      { className: "text-xs text-slate-500 leading-snug mt-0.5" },
                      reasonText(x.id),
                    )
                  : null,
                x.notPayingSource === "manual"
                  ? e.createElement(
                      "div",
                      { className: "text-xs text-slate-400 mt-0.5" },
                      x.notPaying ? "סומן ידנית כלא משלם" : "אושר ידנית",
                    )
                  : null,
              ),
              e.createElement(
                "div",
                { className: "flex items-center gap-2 shrink-0" },
                x.notPaying &&
                  isValidPhone(x.parentPhone) &&
                  (tracksFor(x.groupId).length === 1
                    ? // מסלול יחיד (פרקינסון, סגל ליגות) — פתיחה ישירה בלי חלונית
                      e.createElement(
                        "a",
                        {
                          href: ne(
                            normalizePhone(x.parentPhone),
                            paymentMsg(x, m, tracksFor(x.groupId)[0]),
                          ),
                          target: "_blank",
                          rel: "noreferrer",
                          className:
                            "min-w-[48px] min-h-[48px] rounded-full bg-emerald-50 flex items-center justify-center",
                          "aria-label": "שליחת הודעת תשלום בוואטסאפ",
                          title: "שליחת הודעת תשלום בוואטסאפ",
                        },
                        e.createElement(te, { className: "w-5 h-5 text-emerald-600" }),
                      )
                    : e.createElement(
                        "button",
                        {
                          onClick: () => setPayTarget({ player: x, group: m }),
                          className:
                            "min-w-[48px] min-h-[48px] rounded-full bg-emerald-50 flex items-center justify-center active:scale-95 transition-transform",
                          "aria-label": "שליחת הודעת תשלום בוואטסאפ",
                          title: "שליחת הודעת תשלום בוואטסאפ",
                        },
                        e.createElement(te, { className: "w-5 h-5 text-emerald-600" }),
                      )),
                // אחרי שיחה שבה התשלום הוסדר: לחיצה אחת מורידה את השחקן מהרשימה.
                // נשמר כסימון ידני, ולכן הסנכרון מהקובץ לא יחזיר אותו.
                !RO && x.notPaying &&
                  e.createElement(
                    "button",
                    {
                      onClick: () =>
                        askConfirm(`לסמן ש"${x.name}" הסדיר את התשלום? הוא יוסר מהרשימה.`, { yes: "כן, הוסדר" }).then((ok) => ok &&
                        O(S(P, "players", x.id), {
                          notPaying: !1,
                          notPayingSource: "manual",
                          paymentSettledAt: new Date().toISOString(),
                        }).catch((err) => alert("שמירה נכשלה: " + (err.message || err)))),
                      className:
                        "min-h-[48px] rounded-full bg-emerald-600 text-white text-sm font-semibold px-4 active:scale-95 transition-transform",
                    },
                    "הוסדר ✓",
                  ),
                !RO && !x.notPaying &&
                  e.createElement(
                    "button",
                    {
                      onClick: () => toggle(x),
                      className:
                        "min-h-[48px] rounded-full border border-slate-300 text-slate-600 text-sm px-4 active:scale-95 transition-transform",
                    },
                    "לא שילם",
                  ),
              ),
            ),
          ),
        ),
      ),
    ),
    multiGroup.length > 0 &&
      fold(
        "ילדים שמתאמנים ביותר מקבוצה אחת",
        multiGroup.length,
        "plain",
        !1,
        note(
          'זוהו לפי שם זהה וטלפון הורה זהה. המספר הוא כמה אימונים בשבוע הילד מתאמן בכל הקבוצות יחד, להשוואה מול מה שנרשם אליו במתנ"ס.',
        ),
        multiGroup.map((c) =>
          e.createElement(
            "div",
            { key: c.items.map((x) => x.p.id).join("-"), className: "border-t border-slate-100 pt-2 flex flex-col gap-0.5" },
            e.createElement(
              "div",
              { className: "flex items-center justify-between gap-2 text-sm" },
              e.createElement("span", { className: "font-semibold text-blue-950" }, c.name),
              e.createElement("span", { className: "font-bold text-blue-950 shrink-0" }, `${c.total} אימונים בשבוע`),
            ),
            c.items.map((x) =>
              e.createElement(
                "p",
                { key: x.p.id, className: "text-xs text-slate-600" },
                `${x.g ? x.g.name : "קבוצה לא ידועה"} \xB7 ${x.n} בשבוע`,
                x.p.notPaying
                  ? e.createElement("span", { className: "font-semibold text-red-700" }, " \xB7 לא משלם")
                  : null,
              ),
            ),
          ),
        ),
      ),
    !RO &&
      fold(
        "סנכרון והגדרות",
        null,
        "plain",
        !1,
        e.createElement(
          "div",
          { className: "flex flex-wrap gap-2" },
          e.createElement(
            "button",
            {
              onClick: triggerManualSync,
              disabled: syncPending,
              className:
                "min-h-[48px] flex items-center gap-2 bg-blue-900 text-white text-sm font-semibold rounded-xl px-4 disabled:opacity-50",
            },
            e.createElement(RefreshIcon, {
              className: `w-4 h-4 ${syncPending ? "animate-spin" : ""}`,
            }),
            syncPending ? "רענון בתהליך..." : "רענון מהקובץ בדרייב",
          ),
          e.createElement(
            "button",
            {
              onClick: exportNotPayingCsv,
              disabled: totalNotPaying === 0,
              className:
                "min-h-[48px] text-sm font-semibold text-blue-900 border border-blue-200 bg-white rounded-xl px-4 disabled:opacity-40",
            },
            "ייצוא לאקסל",
          ),
        ),
        e.createElement(
          "a",
          {
            href: "https://github.com/shahar1987/ttc-mvh-attendance/actions/workflows/sync-payments.yml",
            target: "_blank",
            rel: "noreferrer",
            className: "self-start text-sm text-slate-600 underline inline-flex items-center min-h-[44px]",
          },
          "הרצה מיידית של הסנכרון (GitHub)",
        ),
        sync?.unmatchedNames?.length
          ? note("לא זוהו בוודאות מהקובץ: " + sync.unmatchedNames.join(", "))
          : null,
        sync?.reconciliation
          ? note(
              `בקרה: ${sync.reconciliation.paid} משלמים + ${sync.reconciliation.notPaying} לא משלמים = ${sync.reconciliation.activeCovered} שחקנים פעילים בקבוצות ממופות \xB7 ${sync.reconciliation.fileRows} שורות בקובץ, ${sync.reconciliation.fileAccounted} מהן נספרו`,
            )
          : null,
        sync?.fileDiff && !sync.fileDiff.isFirstRun
          ? note(
              `שינויים מול הקובץ הקודם: ${sync.fileDiff.added} נרשמים חדשים, ${sync.fileDiff.removed} שנעלמו, ${(sync.fileDiff.changed || []).length} ששינו תדירות או קבוצה`,
            )
          : null,
        e.createElement(
          "div",
          { className: "border-t border-slate-100 pt-3 flex flex-col gap-2" },
          subTitle(`מיפוי קבוצות מתנ"ס (${mappings.length})`),
          note(
            'לאיזו קבוצה באפליקציה מתאים כל שם קבוצה בקובץ המתנ"ס, וכמה אימונים בשבוע הרישום מכסה. קבוצת "' +
              PAYMENT_EXCLUDED_GROUP_NAME +
              '" לא נכללת במסך הזה.',
          ),
        mappings.map((row) =>
          e.createElement(PaymentMappingRow, {
            key: row.id,
            row: { ...row, ...(drafts[row.id] || {}) },
            groups: mappableGroups,
            onDraft: updateDraft,
            onCommitText: commitMappingText,
            onCommitNow: commitMappingNow,
            onDelete: deleteMapping,
          }),
        ),
        mappings.length === 0 &&
          e.createElement(
            "p",
            { className: "text-xs text-slate-400 text-center py-2" },
            "אין עדיין שורות מיפוי",
          ),
        e.createElement(
          "div",
          { className: "bg-emerald-50 border border-emerald-200 rounded-xl p-3 flex flex-col gap-2" },
          e.createElement(
            "p",
            { className: "text-xs font-semibold text-emerald-800" },
            "הוספת שורת מיפוי חדשה",
          ),
          e.createElement("input", {
            value: newLabel,
            onChange: (ev) => setNewLabel(ev.target.value),
            placeholder: 'שם הקבוצה בקובץ המתנ"ס (למשל: טנ"ש דפנה בוגרים 1)',
            className:
              "w-full bg-white border border-emerald-200 rounded-lg py-2 px-2.5 text-sm text-right outline-none",
          }),
          e.createElement(
            "div",
            { className: "flex items-center gap-2" },
            e.createElement(
              "select",
              {
                value: newGroupId,
                onChange: (ev) => setNewGroupId(ev.target.value),
                className:
                  "flex-1 bg-white border border-emerald-200 rounded-lg py-2 px-2 text-sm text-right outline-none",
              },
              e.createElement("option", { value: "" }, "-- קבוצה באפליקציה --"),
              mappableGroups.map((g) => e.createElement("option", { key: g.id, value: g.id }, g.name)),
            ),
            e.createElement("input", {
              type: "number",
              min: 0,
              value: newSessions,
              onChange: (ev) => setNewSessions(ev.target.value),
              placeholder: "אימונים/שבוע",
              className:
                "w-28 bg-white border border-emerald-200 rounded-lg py-2 px-2 text-sm text-center outline-none",
            }),
          ),
          e.createElement(
            "button",
            {
              onClick: addMapping,
              disabled: !newLabel.trim(),
              className:
                "self-start flex items-center gap-1 text-xs font-semibold text-emerald-700 disabled:opacity-40",
            },
            e.createElement(K, { className: "w-3.5 h-3.5" }),
            "הוספה",
          ),
        ),
        ),
      ),
    payTarget &&
      e.createElement(PaymentTrackPicker, {
        player: payTarget.player,
        group: payTarget.group,
        tracks: tracksFor(payTarget.player.groupId),
        onClose: () => setPayTarget(null),
      }),
  );
}
// בדיקת החשבון האישי בלבד, ללא נתוני שחקנים או שליחה לצד שלישי.
async function readOwnEmailVerification(user, currentAuth) {
  if (!user || currentAuth.currentUser?.uid !== user.uid) return "unavailable";
  try {
    await user.reload();
    if (currentAuth.currentUser?.uid !== user.uid) return "unavailable";
    const claims = (await user.getIdTokenResult(true)).claims;
    if (currentAuth.currentUser?.uid !== user.uid) return "unavailable";
    const profileVerified = user.emailVerified;
    const claimVerified = claims?.email_verified;
    if (profileVerified === true && claimVerified === true) return "verified";
    if (profileVerified === false && claimVerified === false) return "unverified";
    return "unavailable";
  } catch (_) {
    return "unavailable";
  }
}
function OwnEmailVerification({ authUser }) {
  const [status, setStatus] = b("idle");
  const check = async () => {
    setStatus("checking");
    setStatus(await readOwnEmailVerification(authUser, D));
  };
  const labels = {
    idle: "בדיקת אימות המייל שלי",
    checking: "בודק אימות…",
    verified: "המייל שלי מאומת",
    unverified: "המייל שלי עדיין לא מאומת",
    unavailable: "לא ניתן לאמת כרגע — נסו שוב",
  };
  return e.createElement(
    "button",
    {
      type: "button",
      onClick: check,
      disabled: status === "checking",
      className: "mt-2 text-xs font-medium text-slate-600 underline underline-offset-2 disabled:opacity-50 text-right",
      "aria-live": "polite",
    },
    labels[status],
  );
}
function dt({
  open: t,
  onClose: s,
  isAdmin: a,
  isViewer: VW,
  profile: PR,
  view: l,
  setView: i,
  onLogout: c,
  userName: n,
  authUser,
}) {
  return e.createElement(
    e.Fragment,
    null,
    e.createElement("div", {
      className: `fixed inset-0 bg-black/40 z-40 lg:hidden transition-opacity ${t ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}`,
      onClick: s,
    }),
    e.createElement(
      "aside",
      {
        dir: "rtl",
        className: `fixed top-0 right-0 h-full w-72 bg-white z-50 lg:z-20 shadow-xl lg:shadow-none lg:border-l lg:border-slate-200 flex flex-col transition-transform drawer-ease no-print ${t ? "translate-x-0" : "translate-x-full"} lg:translate-x-0`,
      },
      e.createElement(
        "div",
        { className: "bg-slate-50 text-blue-950 px-5 pt-6 pb-4 safe-top" },
        e.createElement(
          "div",
          { className: "text-sm font-bold leading-snug" },
          X,
        ),
        e.createElement(
          "div",
          { className: "text-xs text-slate-500 mt-0.5" },
          W,
        ),
        e.createElement(
          "div",
          { className: "text-sm text-slate-600 mt-2" },
          n,
          " \xB7 ",
          a ? "מנהל" : VW ? "צופה" : "מאמן",
        ),
        a && authUser && PR?.id === authUser.uid &&
          e.createElement(OwnEmailVerification, { key: authUser.uid, authUser }),
      ),
      e.createElement(
        "nav",
        { className: "flex-1 py-2 overflow-y-auto" },
        MENU_SECTIONS.map((sec) => ({ sec, items: sectionItems(sec, a, VW, PR) }))
          .filter((x) => x.items.length)
          .map(({ sec, items }) => {
            let on = items.some((it) => it.key === l);
            return e.createElement(
              "button",
              {
                key: sec.label,
                onClick: () => (on || i(items[0].key), s()),
                className: `w-[calc(100%-1rem)] mx-2 rounded-xl px-4 py-4 flex items-center gap-3 justify-start text-right ${on ? "bg-emerald-50 text-emerald-700" : "text-slate-600 active:bg-slate-100"}`,
              },
              e.createElement(sec.icon, { className: "w-5 h-5 shrink-0" }),
              e.createElement("span", { className: "font-semibold text-base" }, sec.label),
            );
          }),
        // קישורים החוצה (תחרויות) בשורה קטנה בתחתית התפריט
        STAFF_MENU_ITEMS.filter((it) => it.external && menuItemVisible(it, a, VW, PR)).map((it) =>
          e.createElement(
            "button",
            {
              key: it.key,
              onClick: () => (window.open(it.external, "_blank", "noopener"), s()),
              className: "w-full px-5 py-3 mt-2 border-t border-slate-100 flex items-center gap-3 justify-start text-right text-slate-500",
            },
            e.createElement(it.icon, { className: "w-4 h-4 shrink-0" }),
            e.createElement("span", { className: "text-sm" }, it.label, " ↗"),
          ),
        ),
      ),
      e.createElement(
        "button",
        {
          onClick: c,
          className:
            "px-5 py-4 flex items-center gap-3 justify-start text-right border-t border-slate-100 text-red-500",
        },
        e.createElement(Ce, { className: "w-4 h-4 shrink-0" }),
        e.createElement(
          "span",
          { className: "font-medium text-sm" },
          "יציאה",
        ),
      ),
    ),
  );
}
// "אחרי האימון": נתוני הקבוצה מתחת לרשימת הנוכחות. קריאה בלבד — לא כותב כלום.
// גרף נוכחות שבועי ל-8 שבועות, ולכל שחקן רצועה של 8 האימונים האחרונים
// (מלא = הגיע, ריבוע ריק = לא הגיע, אפור = אין רישום), החלשים קודם.
function TrainingSummary({ roster, attendance, groupId, date }) {
  let sm = e.useMemo(() => trainingSummary(roster, attendance, groupId, date), [roster, attendance, groupId, date]);
  if (!sm) return null;
  let names = (list) => list.map((p) => p.name).join(" \xB7 ");
  return e.createElement(
    "section",
    { className: "bg-white rounded-xl border border-slate-200 p-4 flex flex-col gap-1.5 text-right" },
    e.createElement("h2", { className: "font-bold text-blue-950" }, "סיכום האימון"),
    e.createElement(
      "p",
      { className: "text-sm text-slate-700" },
      "הגיעו ",
      e.createElement("span", { className: "font-bold text-blue-950" }, sm.present),
      sm.avg !== null ? ` \xB7 ממוצע 8 האימונים הקודמים: ${sm.avg}` : "",
    ),
    sm.returned.length > 0 &&
      e.createElement("p", { className: "text-sm text-emerald-800" }, "חזרו אחרי היעדרות: " + names(sm.returned)),
    sm.secondMiss.length > 0 &&
      e.createElement(
        "p",
        { className: "text-sm font-semibold text-red-700" },
        "חסרו פעם שנייה ברצף: " + names(sm.secondMiss),
      ),
  );
}
function GroupInsights({ group: g, players: roster, attendance: all }) {
  let recs = all.filter((r) => r.groupId === g.id);
  if (!roster.length || !recs.length) return null;
  let todayMs = new Date(E() + "T00:00:00").getTime(),
    weekOf = (d) => Math.floor((todayMs - new Date(d + "T00:00:00").getTime()) / 864e5 / 7),
    weeks = Array.from({ length: 8 }, (_, w) => {
      let wr = recs.filter((r) => weekOf(r.date) === w),
        pr = wr.filter((r) => r.status === "Present").length;
      return { w, pct: wr.length ? Math.round((pr / wr.length) * 100) : null };
    }),
    dates = Array.from(new Set(recs.map((r) => r.date))).sort().reverse().slice(0, 8),
    rows = roster
      .map((p) => {
        let cells = dates.map((d) => {
            let r = recs.find((x) => x.date === d && x.playerId === p.id);
            return { d, st: r ? r.status : null };
          }),
          marked = cells.filter((c) => c.st),
          pct = marked.length
            ? Math.round((marked.filter((c) => c.st === "Present").length / marked.length) * 100)
            : null;
        return { p, cells, pct };
      })
      .sort((x, y) => (x.pct ?? 101) - (y.pct ?? 101)),
    shortDate = (d) => d.slice(8, 10) + "." + d.slice(5, 7),
    latest = weeks.find((w) => w.pct !== null);
  return e.createElement(
    "section",
    { className: "bg-white rounded-2xl ios-card p-4 flex flex-col gap-4 text-right" },
    e.createElement(
      "div",
      null,
      e.createElement("h2", { className: "text-xl font-extrabold text-blue-950" }, "נתוני הקבוצה"),
      latest &&
        e.createElement(
          "p",
          { className: "text-sm text-slate-600 mt-0.5" },
          latest.w === 0 ? "השבוע " : "בשבוע האחרון שהיו בו אימונים ",
          e.createElement("span", { className: "font-bold text-blue-950" }, latest.pct + "%"),
          " נוכחות",
        ),
    ),
    e.createElement(
      "div",
      { "aria-label": "נוכחות שבועית ב-8 השבועות האחרונים", role: "img" },
      e.createElement(
        "div",
        { className: "h-24 flex items-end gap-1.5" },
        weeks.map((w) =>
          e.createElement(
            "div",
            {
              key: w.w,
              className: "flex-1 h-full flex flex-col justify-end items-center",
              title: (w.w === 0 ? "השבוע" : `לפני ${w.w} שבועות`) + ": " + (w.pct === null ? "אין אימונים" : w.pct + "%"),
            },
            w === latest &&
              e.createElement("span", { className: "text-xs font-semibold text-slate-700 mb-0.5" }, w.pct + "%"),
            w.pct === null
              ? e.createElement("span", { className: "text-xs text-slate-400 mb-1" }, "–")
              : e.createElement("div", {
                  className: `w-full max-w-[28px] rounded-t-md rounded-b-sm ${w === latest ? "bg-blue-900" : "bg-emerald-100"}`,
                  style: { height: Math.max(w.pct, 3) + "%" },
                }),
          ),
        ),
      ),
      e.createElement(
        "div",
        { className: "flex justify-between text-xs text-slate-500 mt-1" },
        e.createElement("span", null, "השבוע"),
        e.createElement("span", null, "לפני 8 שבועות"),
      ),
    ),
    e.createElement(
      "div",
      { className: "flex flex-col gap-1" },
      e.createElement(
        "div",
        { className: "flex items-center justify-between text-xs text-slate-500 pb-1" },
        e.createElement("span", null, `${dates.length} האימונים האחרונים, החדש מימין`),
        e.createElement(
          "span",
          { className: "flex items-center gap-2" },
          e.createElement("span", { className: "inline-block w-3 h-3 rounded-[3px] bg-emerald-300" }),
          "הגיע",
          e.createElement("span", { className: "inline-block w-3 h-3 rounded-[3px] border-2 border-red-400 bg-white" }),
          "לא הגיע",
        ),
      ),
      rows.map(({ p, cells, pct }) =>
        e.createElement(
          "div",
          { key: p.id, className: "flex items-center gap-2 min-h-[36px] border-t border-slate-100" },
          e.createElement("div", { className: "flex-1 min-w-0 truncate text-sm text-blue-950" }, p.name),
          e.createElement(
            "div",
            { className: "flex gap-0.5 shrink-0" },
            cells.map((c) =>
              e.createElement("span", {
                key: c.d,
                title: shortDate(c.d) + " · " + (c.st === "Present" ? "הגיע" : c.st === "Absent" ? "לא הגיע" : "אין רישום"),
                className: `w-4 h-4 rounded-[4px] ${c.st === "Present" ? "bg-emerald-300" : c.st === "Absent" ? "border-2 border-red-400 bg-white" : "bg-slate-100"}`,
              }),
            ),
          ),
          e.createElement(
            "div",
            { className: `w-11 text-left text-sm tabular-nums shrink-0 ${pct !== null && pct < 60 ? "font-bold text-red-700" : "text-slate-700"}` },
            pct === null ? "–" : pct + "%",
          ),
        ),
      ),
    ),
  );
}
function re({
  group: t,
  profile: s,
  players: a,
  attendance: l,
  users: US,
  onBack: i,
  onArchivePlayer: c,
  onEditPlayer: EP,
  onWhatsapp: WA,
  onAddPlayer: AP,
  cancellations: CX,
  initialDate: ID,
  initialNonce: IN,
  readOnly: RO,
  loadError: LE,
}) {
  // רשימת השחקנים לפי א"ב — המאמן מוצא את מי שחסר בלי לחפש. הסדר משפיע רק
  // על התצוגה; השמירה עובדת לפי מזהה שחקן.
  let n = a
      .filter((p) => p.groupId === t.id && p.isActive && !p.deleted)
      .sort((x, y) => (x.name || "").localeCompare(y.name || "", "he")),
    today = E(),
    defDay = attDefaultDay(),
    minDate = "2026-09-07",
    [selDate, setSelDate] = b(ID || defDay),
    [, setDayTick] = b(""),
    [showDatePicker, setShowDatePicker] = b(!!ID && ID !== defDay),
    m = selDate,
    isPast = m !== today,
    o = l.some((p) => p.groupId === t.id && p.date === m),
    // 18.10: יום שהקבוצה לא מתאמנת בו לא נפתח כשכולם "הגיעו" — לחיצה אחת שמרה נוכחות ליום בלי אימון.
    // קבוצה בלי ימים מוגדרים נחשבת מתאמנת בכל יום, כמו קודם.
    trainsOn = !Y(t) || t.days.includes(new Date(m + "T12:00:00Z").getUTCDay()),
    lStat = l.filter((r) => !r.excused),
    existingDayRecords = () => l.filter((p) => p.groupId === t.id && p.date === m),
    staffName = (uid) => ((US || []).find((u) => u.id === uid) || {}).name || "לא ידוע",
    confirmOverwrite = () => {
      let recs = existingDayRecords();
      if (recs.length === 0) return Promise.resolve(!0);
      let names = [...new Set(recs.map((r) => staffName(r.markedBy)))].join(", "),
        latest = recs.reduce(
          (mx, r) => (r.updatedAt && (!mx || r.updatedAt > mx) ? r.updatedAt : mx),
          null,
        ),
        whenTxt = latest ? new Date(latest).toLocaleString("he-IL") : "לא ידוע",
        who = names || "לא ידוע";
      return askConfirm(
        `נוכחות לתאריך ${Ke(m)} בקבוצת ${t.name} כבר מולאה ע"י ${who} (${whenTxt}). לערוך ולשמור מחדש?`,
        { yes: "כן, לערוך" },
      );
    },
    cancelled = findCancellation(CX, t.id, m),
    [showCancel, setShowCancel] = b(!1),
    [cancelErr, setCancelErr] = b(""),
    undoCancel = async () => {
      if (
        !(await askConfirm(
          "להחזיר את האימון? היום יחזור להיספר בחישובי הנוכחות, וכל נוכחות שכבר נרשמה לו תחזור כמו שהייתה.",
          { yes: "כן, להחזיר את האימון", no: "חזרה" },
        ))
      )
        return;
      setCancelErr("");
      try {
        await undoCancellation(cancelled);
      } catch (e2) {
        setCancelErr("ביטול הביטול נכשל: " + e2.message);
      }
    },
    rosterKey = n
      .map((p) => p.id)
      .sort()
      .join(","),
    [x, h] = b({}),
    [u, f] = b(RO ? !1 : !o),
    [g, r] = b(!1),
    [y, N] = b(""),
    [savedNote, setSavedNote] = b("");
  let daySig = l
      .filter((v) => v.groupId === t.id && v.date === m)
      .map((v) => v.playerId + ":" + v.status)
      .sort()
      .join("|"),
    dayKey = t.id + "|" + m,
    dirtyRef = attDirtyRef,
    // מזהי שחקנים שסומנו בפועל בסשן העריכה הנוכחי (בניגוד לכלל הרשאה — זה מעקב
    // עריכה מקומי). נשמרים רק אלה כדי שמאמן שני שפותח את אותה קבוצה/תאריך לא
    // ידרוס בשמירה שלו שחקנים שהוא עצמו לא נגע בהם (ראו פונקציית A למטה).
    touchedRef = e.useRef(new Set()),
    // שחקנים שסומנו "הגיע" אוטומטית בפתיחת היום ועוד לא נגעו בהם
    autoRef = e.useRef(new Set()),
    isDirty = () => dirtyRef.current === dayKey,
    dayKeyRef = e.useRef(dayKey),
    // מחזיר Promise<boolean>: בלי סימונים פתוחים — מיד true
    confirmLeave = () =>
      isDirty()
        ? askConfirm("יש סימונים שעדיין לא נשמרו. לצאת בלי לשמור?", { yes: "כן, לצאת בלי לשמור", no: "להישאר" })
        : Promise.resolve(!0);
  dayKeyRef.current = dayKey;
  j(() => () => ((attDirtyKey = null), (dayKeyRef.current = null)), []);
  // "נשמר במכשיר" שייך ליום שנשמר — לא נשאר כשעוברים ליום או לקבוצה אחרים
  j(() => setSavedNote(""), [dayKey]);
  let prevDateKey = e.useRef(t.id + "|" + (ID || "") + "|" + (IN || 0));
  j(() => {
    let dateKey = t.id + "|" + (ID || "") + "|" + (IN || 0);
    if (prevDateKey.current !== dateKey) {
      setSelDate(ID || defDay);
      setShowDatePicker(!!ID && ID !== defDay);
    }
    prevDateKey.current = dateKey;
  }, [t.id, ID, IN]);
  // מסך שנשאר פתוח אחרי חצות (טאבלט של המועדון): "היום" מתעדכן, ואם המאמן היה
  // על היום הקודם בלי סימונים שלא נשמרו — עוברים ליום החדש. עם סימונים פתוחים
  // לא נוגעים בכלום.
  let dayRef = e.useRef(defDay),
    selRef = e.useRef(selDate);
  selRef.current = selDate;
  j(() => {
    let roll = () => {
        let nd = attDefaultDay(),
          od = dayRef.current;
        // "היום" (לכותרת ולתאריך המקסימלי) מתחלף בחצות, ברירת המחדל ב-04:00
        setDayTick(E());
        if (nd === od) return;
        dayRef.current = nd;
        selRef.current === od && dirtyRef.current == null && setSelDate(nd);
      },
      vis = () => document.visibilityState === "visible" && roll(),
      iv = setInterval(roll, 60000);
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("focus", roll);
    return () => {
      clearInterval(iv);
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("focus", roll);
    };
  }, []);
  j(() => {
    if (isDirty()) {
      // באמצע עריכה הגיעו רישומים ממכשיר אחר (מאמן שני שמר). שחקן שעדיין
      // מסומן אצלנו "הגיע" רק בגלל המילוי האוטומטי מקבל את מה שנשמר בשרת,
      // ויוצא מרשימת השמירה — אחרת השמירה שלנו הייתה דורסת "לא הגיע" אמיתי.
      // שחקנים שהמאמן הזה סימן בעצמו לא משתנים.
      let upd = {};
      autoRef.current.forEach((pid) => {
        let k = l.find(
          (v) => v.groupId === t.id && v.date === m && v.playerId === pid,
        );
        k &&
          ((upd[pid] = k.status),
          autoRef.current.delete(pid),
          touchedRef.current.delete(pid));
      });
      Object.keys(upd).length && h((cur) => ({ ...cur, ...upd }));
      return;
    }
    let p = {},
      // יום שעדיין אין לו רישום נפתח כשכולם מסומנים "הגיע" — המאמן מתקן רק
      // את הנעדרים ושומר. ברוב האימונים רוב השחקנים מגיעים, אז זה חוסך
      // עשר הקשות. השחקנים נכנסים ל-touched כדי שהשמירה תכתוב אותם.
      prefill = !o && !RO && trainsOn;
    // אין עריכה פתוחה — מתחילים את רשימת ה-touched מחדש. בלי זה, כשרישומים של
    // היום מגיעים ממכשיר אחר אחרי מילוי אוטומטי, נשארו ב-touched שחקנים שערכם
    // עכשיו ריק, והשמירה ניסתה למחוק אותם — מחיקה מותרת רק למנהל, וכל השמירה נדחתה.
    touchedRef.current = new Set();
    autoRef.current = new Set();
    (n.forEach((w) => {
      let k = l.find(
        (v) => v.groupId === t.id && v.date === m && v.playerId === w.id,
      );
      p[w.id] = k ? k.status : prefill ? "Present" : null;
      prefill && touchedRef.current.add(w.id);
      !k && prefill && autoRef.current.add(w.id);
    }),
      h(p),
      f(RO ? !1 : !o));
  }, [t.id, rosterKey, m, daySig]);
  let C = (p, w) => {
      if (!u) return;
      // רטט קצר באנדרואיד — "נקלט" בלי להסתכל על המסך
      try {
        navigator.vibrate && navigator.vibrate(10);
      } catch (e2) {}
      // 27.9: כולם נפתחים כ"הגיע". מאמן שלוחץ "הגיע" על ילד שנכנס לאולם
      // מאשר אותו — אסור שהלחיצה תבטל את הסימון, כי ריק בשמירה = מחיקת הרישום.
      // לחיצה שנייה על סימון שהמאמן עצמו בחר עדיין מנקה אותו, כמו קודם.
      let auto = autoRef.current.has(p);
      autoRef.current.delete(p);
      ((dirtyRef.current = dayKey),
        touchedRef.current.add(p),
        h((k) => ({ ...k, [p]: k[p] === w ? (auto ? w : null) : w })));
    },
    A = async () => {
      (r(!0), N(""));
      try {
        // לפני שכותבים — מה באמת שמור בשרת ליום הזה. בלי זה מסך שלא התעדכן
        // (ויפי חלש, מאמן אחר שמר, ההאזנה נפלה) דרס "לא הגיע" אמיתי ב"הגיע".
        let srvDay = null,
          // אופליין ידוע: לא מחכים 4+6 שניות על "שומר…" — ישר למסלול "נשמר במכשיר"
          off = navigator.onLine === !1;
        if (!off) try {
          let snap = await Promise.race([
            fsGetDocsFromServer(
              fsQuery(M(P, "attendance"), fsWhere("groupId", "==", t.id), fsWhere("date", "==", m)),
            ),
            new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 4000)),
          ]);
          srvDay = {};
          snap.docs.forEach((d) => (srvDay[d.data().playerId] = d.data()));
        } catch (e2) {
          // לא עוצרים את המאמן: ממשיכים עם מה שכבר נטען במכשיר. רק משאירים עקבות במקום לבלוע בשקט
          console.warn("attendance server check skipped:", e2 && (e2.code || e2.message));
        }
        if (
          !srvDay &&
          LE &&
          !(await askConfirm(
            "אין חיבור לשרת, ונתוני הנוכחות לא נטענו. שמירה עכשיו עלולה לדרוס סימונים של מאמן אחר. לשמור בכל זאת?",
            { yes: "כן, לשמור", no: "לא עכשיו" },
          ))
        )
          return;
        let p = Te(P),
          saved = { ...x };
        // רק שחקנים שנגעו בהם בפועל בעריכה הזו נכתבים לשרת — לא כל השחקנים
        // בקבוצה. אחרת מאמן ששומר שני, בזמן שהמסך שלו לא התעדכן מהמאמן
        // הראשון (ראו isDirty למעלה), היה דורס בשקט את הסימונים של הראשון
        // לכל שחקן שהוא עצמו לא סימן.
        Array.from(touchedRef.current).forEach((pid) => {
          let w = n.find((p2) => p2.id === pid);
          if (!w) return;
          let k = S(P, "attendance", `${m}_${t.id}_${w.id}`),
            prev =
              (srvDay && srvDay[w.id]) ||
              l.find(
                (v) => v.groupId === t.id && v.date === m && v.playerId === w.id,
              ),
            st2 = x[w.id] || null;
          // מילוי אוטומטי לא דורס רישום אמיתי שכבר בשרת (ממאמן אחר)
          if (autoRef.current.has(pid) && prev) {
            saved[w.id] = prev.status;
            return;
          }
          if (!st2) {
            // ריק = מחיקת הרישום. רק מנהל רשאי למחוק (ראו firestore.rules), ומחיקה
            // שנדחית מפילה את כל השמירה — אז מאמן לא שולח מחיקה בכלל.
            prev && isAdminRole(s) && p.delete(k);
            // הרישום נשאר בשרת — המסך מציג אותו כמו שהוא, לא "ריק"
            prev && !isAdminRole(s) && (saved[w.id] = prev.status);
            return;
          }
          let rec = {
            date: m,
            playerId: w.id,
            groupId: t.id,
            status: st2,
            markedBy: s.id,
            updatedAt: new Date().toISOString(),
          };
          (st2 === "Absent" &&
            prev &&
            prev.msgSentAt &&
            ((rec.msgSentAt = prev.msgSentAt),
            (rec.msgSentBy = prev.msgSentBy || "")),
            st2 === "Absent" && prev && prev.excused && (rec.excused = !0),
            // ב-Absent משתמשים ב-merge כדי ששמירה אופליינית בלי prev מקומי לא תמחק msgSentAt/excused שמאמן אחר שמר בשרת
            st2 === "Absent" ? p.set(k, rec, { merge: !0 }) : p.set(k, rec));
        });
        // 27.9: commit() נפתר רק כשהשרת מאשר. בוויפי של אולם שמחובר אבל לא מעביר
        // כלום, הכפתור נשאר על "שומר…" לנצח, אף שהרישום כבר שמור במכשיר ויישלח
        // לבד. אחרי 6 שניות מספרים למאמן את האמת: נשמר במכשיר. אם השרת ידחה
        // אחר כך, הוא יראה זאת.
        let committed = p.commit(),
          srv = committed.then(() => "server");
        srv.catch(() => {});
        let how = off
          ? "local"
          : await Promise.race([
              srv,
              new Promise((res) => setTimeout(() => res("local"), 6000)),
            ]);
        if (how === "local") {
          setSavedNote("נשמר במכשיר · יישלח לשרת כשהרשת תחזור");
          // 18.10: עד שהשרת מאשר שומרים עותק של הסימונים. כשהשרת דוחה, Firestore מוחק את
          // הרישומים מהמסך והיום היה נפתח מחדש עם כולם "הגיע" — עכשיו הסימונים חוזרים לעריכה.
          let keep = { marks: { ...x }, touched: new Set(touchedRef.current), auto: new Set(autoRef.current) },
            myKey = dayKey;
          committed.then(
            () => dayKeyRef.current === myKey && setSavedNote(""),
            (err) => {
              setSavedNote("");
              if (dayKeyRef.current !== myKey || dirtyRef.current != null) {
                N("השמירה לשרת נכשלה: " + err.message + " — צריך לפתוח את היום ולשמור שוב.");
                return;
              }
              dirtyRef.current = myKey;
              touchedRef.current = keep.touched;
              autoRef.current = keep.auto;
              h(keep.marks);
              f(!0);
              N("השמירה לשרת נכשלה: " + err.message + " — הסימונים חזרו למסך, צריך לשמור שוב.");
            },
          );
        } else setSavedNote("");
        (dirtyRef.current = null),
          touchedRef.current.clear(),
          h(saved),
          f(!1);
      } catch (p) {
        N(
          "השמירה נכשלה: " +
            p.message,
        );
      } finally {
        r(!1);
      }
    },
    // תג "2 היעדרויות" בשורה — אותו סינון כמו בכרטיס "דורש תשומת לב" (absenceAlerts): לא אחרי "טופל",
    // ולא על היעדרות ביום שאינו יום האימון של השחקן. מחושב פעם אחת ולא בכל הקשה.
    alertDates = e.useMemo(() => {
      let o2 = {};
      absenceAlerts(n, [], lStat).forEach((r2) => (o2[r2.player.id] = r2.dates));
      return o2;
    }, [a, l, t.id]),
    I = n.filter((p) => x[p.id] === "Present").length,
    unmarked = n.filter((p) => !x[p.id]).length,
    // יום בלי אימון ועוד לא סומן כלום: במקום "מי לא הגיע" — הסבר וכפתור למקרה שבכל זאת היה אימון
    offDayEmpty = u && !trainsOn && !o && n.length > 0 && unmarked === n.length,
    fillAll = () => {
      dirtyRef.current = dayKey;
      let add = {};
      n.forEach((w) => {
        x[w.id] || ((add[w.id] = "Present"), touchedRef.current.add(w.id), autoRef.current.add(w.id));
      });
      h((k) => ({ ...k, ...add }));
    },
    backBtn =
      i &&
      e.createElement(
        "button",
        {
          onClick: () => {
            confirmLeave().then((ok) => ok &&
              ((dirtyRef.current = null), touchedRef.current.clear(), i()));
          },
          className:
            "spin-back flex items-center gap-1.5 text-sm text-slate-600 self-start min-h-[44px]",
        },
        e.createElement(je, { className: "w-4 h-4" }),
        "חזרה לרשימת הקבוצות",
      ),
    // בחירת תאריך — זמינה גם כשהאימון של היום בוטל, כדי שאפשר יהיה להשלים נוכחות ליום אחר
    datePickerRow = e.createElement(
      "div",
      {
        className:
          "mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap",
      },
      showDatePicker || isPast || offDayEmpty
        ? e.createElement(
            e.Fragment,
            null,
            e.createElement("input", {
              type: "date",
              value: m,
              max: today,
              min: minDate,
              dir: "ltr",
              onChange: (v) => {
                let d = v.target.value;
                d &&
                  confirmLeave().then((ok) => ok &&
                  ((dirtyRef.current = null),
                  touchedRef.current.clear(),
                  setSelDate(d)));
              },
              className:
                "border border-slate-200 rounded-lg py-1.5 px-2 text-xs outline-none focus:border-emerald-400",
            }),
            (m !== defDay || showDatePicker) &&
            e.createElement(
              "button",
              {
                onClick: () => {
                  confirmLeave().then((ok) => ok &&
                    ((dirtyRef.current = null),
                    touchedRef.current.clear(),
                    // היום של המסך מתחלף ב-04:00 (attDefaultDay), לא בחצות
                    setSelDate(defDay),
                    setShowDatePicker(!1)));
                },
                className: "text-xs font-semibold text-blue-900",
              },
              "חזרה להיום",
            ),
          )
        : e.createElement(
            "button",
            {
              onClick: () => setShowDatePicker(!0),
              className:
                "flex items-center gap-1.5 text-sm font-semibold text-blue-900 min-h-[44px]",
            },
            e.createElement(ge, { className: "w-3.5 h-3.5" }),
            RO ? "צפייה ביום אחר" : "עדכון נוכחות ליום שלא מולא",
          ),
    );
  if (cancelled)
    return e.createElement(
      "div",
      { className: "flex flex-col gap-4" },
      backBtn,
      e.createElement(
        "div",
        { className: "bg-white rounded-xl border border-slate-200 p-4" },
        e.createElement(
          "div",
          { className: "flex items-center justify-between" },
          e.createElement(
            "span",
            {
              className:
                "text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-500",
            },
            "בוטל",
          ),
          e.createElement(
            "div",
            { className: "text-right" },
            e.createElement(
              "div",
              { className: "font-bold text-blue-950" },
              t.name,
            ),
            e.createElement(
              "div",
              { className: "text-xs text-slate-500" },
              Ke(m),
            ),
          ),
        ),
        datePickerRow,
      ),
      e.createElement(
        "div",
        {
          className:
            "bg-slate-100 border border-slate-200 rounded-xl p-6 flex flex-col items-center gap-3 text-center",
        },
        e.createElement(BanIcon, { className: "w-8 h-8 text-slate-400" }),
        e.createElement(
          "div",
          { className: "font-bold text-slate-700" },
          "האימון בוטל — ",
          cancellationLabel(cancelled),
        ),
        e.createElement(
          "p",
          { className: "text-xs text-slate-500 leading-relaxed" },
          "היום לא ייספר בחישובי הנוכחות של הקבוצה.",
        ),
        !RO &&
        e.createElement(
          "button",
          {
            onClick: undoCancel,
            className:
              "mt-1 bg-white border border-slate-300 text-blue-900 rounded-xl px-5 py-3 min-h-[44px] text-sm font-semibold flex items-center gap-2 active:scale-[0.98] transition-transform",
          },
          e.createElement(UndoIcon, { className: "w-4 h-4" }),
          "ביטול הביטול",
        ),
      ),
      cancelErr &&
        e.createElement(
          "p",
          { className: "text-xs text-red-600 text-right" },
          cancelErr,
        ),
    );
  return e.createElement(
    "div",
    { className: "spin-form flex flex-col gap-4" },
    backBtn,
    // 29.9: כיוון "רק מי שחסר" — כולם נפתחים כהגיעו, והמסך שואל שאלה אחת
    offDayEmpty &&
      e.createElement(
        "div",
        { className: "spin-off px-1 text-right flex flex-col gap-2" },
        e.createElement(
          "h2",
          { className: "text-2xl font-bold text-blue-950 leading-tight" },
          isPast ? `אין אימון ב־${Ke(m)}` : "אין אימון היום",
        ),
        e.createElement(
          "p",
          { className: "text-sm text-slate-600" },
          `ימי האימון של הקבוצה: ${q(t)}. אפשר לבחור תאריך אחר.`,
        ),
        e.createElement(
          "button",
          {
            onClick: fillAll,
            className: "spin-open self-start bg-white border border-slate-300 text-blue-900 rounded-xl px-4 min-h-[44px] text-sm font-semibold active:scale-[0.98] transition-transform",
          },
          "אימון חריג · סימון כולם כהגיעו",
        ),
      ),
    u &&
      n.length > 0 &&
      !offDayEmpty &&
      e.createElement(
        "div",
        { className: "px-1 text-right" },
        e.createElement(
          "h2",
          { className: "text-2xl font-bold text-blue-950 leading-tight" },
          isPast ? `מי לא הגיע ב־${Ke(m)}?` : "מי לא הגיע?",
        ),
        e.createElement(
          "p",
          { className: "text-sm text-slate-600 mt-1" },
          "נגעו רק במי שחסר. כל השאר נרשמים כהגיעו.",
        ),
      ),
    e.createElement(
      "div",
      { className: "hm-att-card bg-white rounded-xl border border-slate-200 p-4" },
      e.createElement(
        "div",
        { className: "flex items-center justify-between" },
        e.createElement(
          "span",
          {
            className: `text-xs font-semibold px-2.5 py-1 rounded-full ${o && !u ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"}`,
          },
          o && !u
            ? isPast
              ? "נשמר ✓"
              : "נשמר להיום ✓"
            : RO
              ? "לא מולא"
              : "טרם נשמר",
        ),
        e.createElement(
          "div",
          { className: "text-right" },
          e.createElement(
            "div",
            { className: "font-bold text-blue-950" },
            t.name,
          ),
          e.createElement(
            "div",
            {
              className: `text-xs ${isPast ? "text-blue-700 font-semibold" : "text-slate-500"}`,
            },
            isPast ? `עריכה ל־${Ke(m)}` : Ke(m),
          ),
        ),
      ),
      datePickerRow,
      n.length > 0 &&
        e.createElement(
          "div",
          {
            className:
              "hm-att-count mt-2 pt-2 border-t border-slate-100 text-xs text-slate-500 text-right",
          },
          "הגיעו ",
          I,
          " מתוך ",
          n.length,
          e.createElement("span", {className:"spin-meter","aria-hidden":true}, e.createElement("i", {style:{width:(100*I/n.length)+"%"}})),
        ),
    ),
    cancelErr &&
      e.createElement(
        "p",
        { className: "text-xs text-red-600 text-right" },
        cancelErr,
      ),
    showCancel &&
      e.createElement(CancelTrainingModal, {
        group: t,
        date: m,
        hasAttendance: o,
        onClose: () => setShowCancel(!1),
        onConfirm: (reason, note) =>
          cancelTraining({
            date: m,
            groupId: t.id,
            reason,
            note,
            userId: s.id,
          }),
      }),
    e.createElement(
      "div",
      {
        // 28.10: רשימה אחת מקובצת בכרטיס לבן, כמו ב-Apple Health
        className: "spin-roster flex flex-col lg:grid lg:grid-cols-2 lg:gap-x-6 bg-white rounded-2xl ios-card overflow-hidden divide-y lg:divide-y-0 divide-slate-100",
      },
      n.map((p) => {
        let w = x[p.id] || null,
          k = alertDates[p.id] || null,
          savedRec = l.find(
            (v) => v.groupId === t.id && v.date === m && v.playerId === p.id,
          ),
          showWa = !!savedRec && savedRec.status === "Absent" && !savedRec.excused,
          waSent = !!(savedRec && savedRec.msgSentAt),
          isOffDay =
            Array.isArray(p.trainingDays) &&
            p.trainingDays.length > 0 &&
            !p.trainingDays.includes(new Date(m + "T00:00:00").getDay());
        // שורה עליונה: השם המלא + כפתורי הגיע/לא הגיע. שורה תחתונה: כל התגים
        // והפעולות המשניות. קודם הכל היה בשורה אחת, והשם — האלמנט היחיד שהיה
        // גמיש — נחתך ("מוריס מ") ברגע שהופיע תג ההיעדרויות.
        let secondary = [
          // מוצדק (מחלה וכו'): נוסף לרישום "לא הגיע" שכבר נשמר; הסטטוס והחוזה לא משתנים
          savedRec && savedRec.status === "Absent" && !RO
            ? e.createElement(
                "button",
                {
                  key: "excused",
                  onClick: () =>
                    O(S(P, "attendance", `${m}_${t.id}_${p.id}`), { excused: !savedRec.excused }).catch((err) =>
                      N("השמירה נכשלה: " + err.message),
                    ),
                  "aria-pressed": !!savedRec.excused,
                  className: `min-h-[44px] rounded-full px-3 text-sm font-semibold shrink-0 active:scale-95 transition-transform ${savedRec.excused ? "bg-slate-600 text-white" : "bg-white border border-slate-300 text-slate-600"}`,
                },
                savedRec.excused ? "✓ מוצדק" : "מוצדק?",
              )
            : null,
          p.trial && !RO
            ? e.createElement(
                "button",
                {
                  key: "permanent",
                  onClick: () =>
                    askConfirm(`להפוך את ${p.name} לשחקן קבוע?`, { yes: "כן, קבוע" }).then(
                      (ok) => ok && O(S(P, "players", p.id), { trial: !1, registeredAt: E() }).catch((err) => N("השמירה נכשלה: " + err.message)),
                    ),
                  className:
                    "min-h-[44px] rounded-full px-3 text-sm font-semibold shrink-0 bg-blue-50 text-blue-800 border border-blue-200 active:scale-95 transition-transform",
                },
                "להפוך לקבוע",
              )
            : null,
          k && !RO
            ? e.createElement(
                "button",
                {
                  key: "abs",
                  onClick: () =>
                    WA
                      ? WA(p)
                      : window.open(ne(normalizePhone(p.parentPhone), Ve(p.parentName, p.name, isAdultGroup(t), playerGender(p))), "_blank"),
                  className: "min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center shrink-0 text-amber-700 active:scale-95 transition-transform",
                  "aria-label": "2 היעדרויות · שליחת הודעת וואטסאפ להורה",
                },
                e.createElement(te, { className: "w-5 h-5" }),
              )
            : null,
          showWa && WA && !RO
            ? e.createElement(
                "button",
                {
                  key: "wa",
                  onClick: () => WA(p, "absence", t.id, m),
                  className: `min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center shrink-0 active:scale-95 transition-transform ${waSent ? "bg-slate-100" : "bg-emerald-500"}`,
                  "aria-label": waSent
                    ? "הודעה נשלחה — שליחה חוזרת"
                    : "שליחת הודעת וואטסאפ על היעדרות",
                  title: waSent ? "הודעה נשלחה" : "שליחת הודעה על היעדרות",
                },
                e.createElement(te, {
                  className: `w-4 h-4 ${waSent ? "text-slate-400" : "text-white"}`,
                }),
              )
            : null,
          // 27.9: בזמן סימון הנוכחות עיפרון וארכיון בכל שורה הכפילו את גובה הרשימה.
          // בזמן הסימון לוחצים על השם כדי לערוך; אחרי השמירה הם חוזרים לשורה.
          EP && !RO && !u
            ? e.createElement(
                "button",
                {
                  key: "edit",
                  onClick: () => EP(p),
                  className:
                    "min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 shrink-0",
                  "aria-label": "עריכת פרטי שחקן",
                },
                e.createElement($e, { className: "w-4 h-4" }),
              )
            : null,
          c && !u
            ? e.createElement(
                "button",
                {
                  key: "arch",
                  onClick: () => {
                    askConfirm(
                      `להעביר את ${p.name} לארכיון? ההיסטוריה שלו תישמר.`,
                      { yes: "כן, לארכיון" },
                    ).then((ok) => ok && c(p.id));
                  },
                  className:
                    "min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 shrink-0",
                  "aria-label": "העברה לארכיון",
                },
                e.createElement(Ae, { className: "w-4 h-4" }),
              )
            : null,
        ].filter(Boolean);
        // 28.10: פחות רעש בשורה — מידע משני בשורה שקטה אחת מתחת לשם, בלי תגים
        let sub = [k && "2 היעדרויות", isOffDay && `ימים קבועים: ${playerDaysLabel(p)}`].filter(Boolean).join(" · ");
        let absent = w === "Absent";
        // 29.9: כל השורה היא כפתור אחד — נגיעה מסמנת "לא הגיע", נגיעה נוספת מחזירה ל"הגיע".
        // מטרה של 56px לכל הרוחב, במקום שני כפתורים צמודים שקל לפספס ביד רועדת.
        return e.createElement(
          "div",
          {
            key: p.id,
            className: `px-2 py-1 flex flex-col gap-1 transition-colors duration-200 ${absent ? "bg-red-50" : "bg-white"}`,
          },
          e.createElement(
            "div",
            // 23.10 (שולה): התגים והפעולות באותה שורה מול השם, לא בשורה מתחת — פחות גלילה.
            // שורה חדשה רק כשאין מקום (שם ארוך + תג היעדרויות), כדי שהשם לא ייחתך.
            { className: "flex items-center gap-1 flex-wrap" },
            e.createElement(
              "button",
              {
                onClick: () => C(p.id, absent ? "Present" : "Absent"),
                disabled: !u || g,
                "aria-pressed": absent,
                className: `flex-1 basis-36 min-h-[56px] flex items-center gap-3 px-2 text-right ${u ? "active:scale-[0.99] transition-transform" : ""}`,
              },
              e.createElement(
                "span",
                {
                  "aria-hidden": "true",
                  className: `w-[30px] h-[30px] rounded-full grid place-items-center shrink-0 text-sm font-bold ${absent ? "bg-red-50 border-2 border-red-400 text-red-500" : w === "Present" ? "spin-in bg-emerald-600 text-white" : "bg-white border-2 border-slate-300"}`,
                },
                absent ? "✕" : w === "Present" ? "✓" : "–",
              ),
              e.createElement(
                "span",
                { className: "flex-1 min-w-0" },
                e.createElement(
                  "span",
                  { className: `block text-[17px] font-semibold break-words ${absent ? "text-red-800" : "text-blue-950"}` },
                  p.name,
                  p.trial &&
                    e.createElement("span", { className: "ms-2 align-middle text-xs font-semibold text-blue-800 bg-blue-50 rounded-full px-2 py-0.5" }, "ניסיון"),
                ),
                sub && e.createElement("span", { className: "block text-[13px] text-slate-400 mt-0.5" }, sub),
              ),
            ),
            EP && !RO && u
              ? e.createElement(
                  "button",
                  {
                    onClick: () => EP(p),
                    className:
                      "min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 shrink-0",
                    "aria-label": `${p.name} · עריכת פרטי שחקן`,
                  },
                  e.createElement($e, { className: "w-4 h-4" }),
                )
              : null,
            ...secondary,
          ),
        );
      }),
      n.length === 0 &&
        e.createElement(
          "p",
          { className: "text-center text-xs text-slate-400 py-6" },
          "אין שחקנים פעילים בקבוצה זו",
        ),
    ),
    // פעולות משניות מתחת לרשימה — המשימה העיקרית (סימון) באה קודם
    !RO &&
      e.createElement(
        "div",
        { className: "spin-tools grid grid-cols-2 gap-2" },
        AP
          ? e.createElement(
              "button",
              {
                onClick: () => AP(t),
                className:
                  "bg-white border border-emerald-300 text-emerald-700 rounded-xl py-3 min-h-[44px] text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform",
              },
              e.createElement(K, { className: "w-4 h-4" }),
              "הוספת שחקן",
            )
          : e.createElement("span", null),
        AP &&
          e.createElement(
            "button",
            {
              onClick: () => AP(t, !0),
              className:
                "col-span-2 order-last bg-white border border-blue-200 text-blue-800 rounded-xl py-3 min-h-[44px] text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-transform",
            },
            e.createElement(K, { className: "w-4 h-4" }),
            "ילד בניסיון",
          ),
        e.createElement(
          "button",
          {
            onClick: () => setShowCancel(!0),
            className:
              "bg-white border border-slate-200 text-slate-600 rounded-xl py-3 min-h-[44px] text-sm font-medium flex items-center justify-center gap-2 active:scale-[0.98] transition-transform",
          },
          e.createElement(BanIcon, { className: "w-4 h-4 text-slate-400" }),
          "האימון בוטל",
        ),
      ),
    y &&
      e.createElement("p", { className: "text-sm text-red-700 text-right" }, y),
    savedNote &&
      e.createElement("p", { className: "text-sm text-emerald-800 text-right font-semibold" }, savedNote),
    u &&
      unmarked > 0 &&
      n.length > 0 &&
      !offDayEmpty &&
      e.createElement(
        "p",
        { className: "text-xs text-amber-700 text-right leading-relaxed" },
        `${unmarked} שחקנים ללא סימון — הם יישארו ללא רישום נוכחות ${isPast ? `ל־${Ke(m)}` : "להיום"}.`,
      ),
    // רק אחרי שמירה (לא במצב סימון) — לא מאט את המאמן באמצע האימון
    !u && o && e.createElement(TrainingSummary, { roster: n, attendance: lStat, groupId: t.id, date: m }),
    e.createElement(GroupInsights, {
      group: t,
      players: n.filter((p) => !p.trial),
      attendance: lStat.filter((r) => !n.some((p) => p.trial && p.id === r.playerId)),
    }),
    !RO && !offDayEmpty &&
    e.createElement(
      "div",
      { className: "hm-save",
      },
      u
        ? e.createElement(
            "button",
            {
              onClick: A,
              disabled: g || n.length === 0 || offDayEmpty,
              className:
                "w-full bg-blue-900 disabled:opacity-60 text-white text-lg font-bold rounded-2xl py-4 active:scale-[0.98] transition-transform shadow-lg",
            },
            g
              ? "שומר…"
              : I === n.length
                ? "כולם הגיעו · שמירה"
                : `שמירה · ${I} הגיעו, ${n.length - I - unmarked} ${n.length - I - unmarked === 1 ? "חסר" : "חסרים"}`,
          )
        : e.createElement(
            "button",
            {
              onClick: () =>
                confirmOverwrite().then((ok) => ok &&
                (touchedRef.current.clear(), autoRef.current.clear(), f(!0))),
              className:
                "w-full bg-blue-900 text-white font-semibold rounded-xl py-3.5 active:scale-[0.98] transition-transform shadow-lg",
            },
            "עריכה מחדש",
          ),
    ),
  );
}
function mt({
  profile: t,
  groups: s,
  players: a,
  attendance: l,
  rosterPlayers: RP,
  rosterAttendance: RA,
  users: US,
  isAdmin: i,
  onEditPlayer: EP,
  onWhatsapp: WA,
  onAddPlayer: AP,
  selectedGroupId: SG,
  onSelectGroup: onSelectGroup,
  cancellations: CX,
  onFillDate: onFillDate,
  pendingDate: ID,
  pendingNonce: IN,
  readOnly: RO,
  onOpenPayments: OP,
  calendar,
  loadError: LE,
}) {
  let [editGroup, setEditGroup] = b(null),
    c = i || RO ? s : s.filter((r) => isGroupCoach(r, t.id)),
    myAlerts = absenceAlerts(
      a,
      s,
      l,
      c.map((r) => r.id),
    ),
    myMissing = missingAttendanceDays(c, l, CX),
    o = c.length === 1 ? c[0].id : null,
    x = SG || o,
    h = c.find((r) => r.id === x),
    u = E(),
    f = (r) => l.some((y) => y.groupId === r.id && y.date === u),
    fc = (r) => !!findCancellation(CX, r.id, u),
    g = [...c].sort((r, y) => {
      let N = (d) => (ee(d) ? (f(d) || fc(d) ? 1 : 0) : 2),
        C = N(r) - N(y);
      return C !== 0 ? C : r.name.localeCompare(y.name, "he");
    }),
    otherGroups = g,
    countIn = (r) => a.filter((d) => d.groupId === r.id && d.isActive && !d.deleted).length,
    // אותה ספירה כמו במסך "מי לא משלם"
    notPayingCount = OP
      ? a.filter(
          (m) =>
            m.isActive &&
            !m.deleted &&
            m.notPaying &&
            !s.some((gr) => gr.id === m.groupId && isPaymentExcludedGroup(gr)),
        ).length
      : 0;
  useLocalAlertNotice
(myAlerts, "נוכחות מועדון");
  return c.length === 0
    ? e.createElement(
        "p",
        {
          className:
            "text-center text-sm text-slate-400 py-10 px-6 leading-relaxed",
        },
        i
          ? 'אין עדיין קבוצות. הוסף קבוצה במסך "ניהול קבוצות".'
          : "לא שויכה אליך קבוצה עדיין. פנה למנהל המועדון.",
      )
    : h
      ? e.createElement(
          "div",
          { className: "px-4 pt-4 pb-6 flex flex-col gap-4" },
          e.createElement(MissingDaysCard, {
            items: myMissing.filter((r) => r.group.id === h.id),
            actionLabel: "מילוי",
            onAction: RO ? null : (r) => onFillDate && onFillDate(r.group.id, r.date),
          }),
          e.createElement(re, {
            group: h,
            profile: t,
            players: RP || a,
            attendance: RA || l,
            users: US,
            onBack: o ? null : () => onSelectGroup(null),
            onEditPlayer: EP,
            onWhatsapp: WA,
            onAddPlayer: AP,
            cancellations: CX,
            initialDate: ID,
            initialNonce: IN,
            readOnly: RO,
            loadError: LE,
          }),
          // התראות והודעות ממתינות אחרי הרשימה — לא לפני המשימה העיקרית
          !RO &&
          e.createElement(AlertsCard, {
            alerts: myAlerts.filter((r) => r.player.groupId === h.id),
            onWhatsapp: WA,
            onEdit: EP,
          }),
          i &&
            e.createElement(
              "button",
              {
                onClick: () => setEditGroup(h),
                className:
                  "self-start flex items-center gap-1.5 text-sm text-blue-900 font-medium min-h-[44px]",
              },
              e.createElement($e, { className: "w-4 h-4" }),
              "עריכת פרטי הקבוצה",
            ),
          editGroup &&
            e.createElement(nt, {
              group: editGroup,
              users: US || [],
              isAdmin: i,
              onClose: () => setEditGroup(null),
            }),
        )
      : e.createElement(
          "div",
          { className: "px-4 pt-4 pb-6 flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start" },
          e.createElement("div", { className: "contents lg:flex lg:flex-col lg:gap-4 lg:min-w-0" },
          e.createElement(HermonDay, { profile: t, groups: c, players: a, attendance: l, records: RA || l,
            cancellations: CX, open: onFillDate, calendar, readOnly: RO }),
          (myMissing.length > 0 || (OP && notPayingCount > 0)) &&
            e.createElement(
              "div",
              { className: "flex gap-2 flex-wrap" },
              myMissing.length > 0 &&
                e.createElement("span", { className: "rounded-full bg-amber-50 text-amber-700 text-sm font-semibold px-3 py-1.5" }, myMissing.length, " ימים לא דווחו"),
              OP && notPayingCount > 0 &&
                e.createElement("button", { onClick: OP, className: "rounded-full bg-red-50 text-red-700 text-sm font-semibold px-3 min-h-[36px]" }, notPayingCount, " לא שילמו ‹"),
            ),
          e.createElement(MissingDaysCard, {
            items: myMissing,
            actionLabel: "מילוי",
            onAction: RO ? null : (r) => onFillDate && onFillDate(r.group.id, r.date),
          }),
          otherGroups.length > 0 &&
            e.createElement(
              "details",
              { className: "rounded-xl bg-white border border-slate-200" },
              e.createElement(
                "summary",
                { className: "cursor-pointer min-h-[52px] px-4 flex items-center justify-between gap-2 font-semibold text-blue-950" },
                "כל הקבוצות",
                e.createElement("span", { className: "shrink-0 min-w-[28px] text-center rounded-full px-2 py-0.5 text-xs font-bold bg-slate-100 text-slate-600" }, otherGroups.length),
              ),
              e.createElement(
                "div",
                { className: "divide-y divide-slate-100 border-t border-slate-100" },
                otherGroups.map((r) =>
                  e.createElement(
                    "button",
                    {
                      key: r.id,
                      onClick: () => onSelectGroup(r.id),
                      className: "w-full min-h-[56px] px-4 py-3 text-right block active:bg-slate-50",
                    },
                    e.createElement("div", { className: "font-semibold text-blue-950 truncate" }, r.name),
                    e.createElement("div", { className: "text-sm text-slate-500 truncate" }, q(r), " \xB7 ", countIn(r), " שחקנים"),
                  ),
                ),
              ),
            ),
          ),
          e.createElement("div", { className: "contents lg:flex lg:flex-col lg:gap-4 lg:min-w-0" },
          !RO &&
          e.createElement(AlertsCard, {
            alerts: myAlerts,
            onWhatsapp: WA,
            onEdit: EP,
          }),
          ),
        );
}
function ut() {
  let [t, s] = b(typeof navigator > "u" ? !0 : navigator.onLine);
  return (
    j(() => {
      let a = () => s(!0),
        l = () => s(!1);
      return (
        window.addEventListener("online", a),
        window.addEventListener("offline", l),
        () => {
          (window.removeEventListener("online", a),
            window.removeEventListener("offline", l));
        }
      );
    }, []),
    t
  );
}
function ct() {
  return e.createElement(
    "div",
    {
      className: "bg-amber-100 border-b border-amber-300 px-4 py-2 text-center",
    },
    e.createElement(
      "p",
      { className: "text-xs text-amber-900 leading-snug" },
      "אין חיבור לאינטרנט — אפשר להמשיך לסמן נוכחות, והנתונים יסונכרנו אוטומטית כשהחיבור יחזור.",
    ),
  );
}
// שומר שהשדות הנגזרים בקבוצות (מאמנים ושמותיהם) תמיד תואמים למצב האמיתי של המשתמשים.
// כל שינוי — תפקיד, שם, מחיקת משתמש — מתוקן מיד בפעם הבאה שמנהל פותח את האפליקציה.
function useCoachFieldsHealer(on, groups, users) {
  let lastFix = e.useRef("");
  j(() => {
    if (!on || !groups.length || !users.length) return;
    let fixes = [];
    groups.forEach((g) => {
      let cur = groupCoachIds(g),
        valid = cur.filter((id) => {
          let u = users.find((x) => x.id === id);
          return u && isStaffMember(u);
        }),
        names = coachNamesFor(valid, users),
        stored = Array.isArray(g.coachNames) ? g.coachNames : null,
        same =
          valid.length === cur.length &&
          valid.every((v, i) => v === cur[i]) &&
          (g.coachId || "") === (valid[0] || "") &&
          stored &&
          stored.length === names.length &&
          names.every((n, i) => n === stored[i]);
      same || fixes.push({ g: g, valid: valid, names: names });
    });
    if (!fixes.length) return;
    let sig = fixes.map((f) => f.g.id + ":" + f.valid.join(",") + ":" + f.names.join(",")).join("|");
    if (lastFix.current === sig) return;
    lastFix.current = sig;
    let batch = Te(P);
    fixes.forEach((f) =>
      batch.update(S(P, "groups", f.g.id), {
        coachIds: f.valid,
        coachId: f.valid[0] || "",
        coachNames: f.names,
      }),
    );
    batch.commit().catch((err) => console.warn("coach fields sync failed:", err));
  }, [on, groups, users]);
}
// 12.11 "בשבילך": רק למנהל, בראש הדשבורד. אריחים קטנים (מספר + שם), שלושה בשורה; לחיצה פותחת חלון עם הרשימה.
// מה השתנה מטופס הבקרה (system/sheetChanges, נכתב ב-scripts/status_sheet.mjs), מי הצטרף השבוע, מי באימון ניסיון,
// ומי בטופס עדיין לא רשום, לא שילם או מחכה לבדיקה.
const SHEET_FIELD_HE = { name: "שם", parentName: "הורה", parentPhone: "טלפון", joinDate: "תאריך הצטרפות" };
const OWNER_NUM = { info: "text-blue-700", todo: "text-amber-800", sheet: "text-emerald-700" };
const OWNER_TONE = { info: "bg-blue-50 text-blue-700", todo: "bg-amber-50 text-amber-800", sheet: "bg-emerald-50 text-emerald-700" };
// Only compare explicit statuses from Tal's sheet, never infer payments from missing names.
const SHEET_PAYMENT_STATUS = {
  paid: "✓ רשום ושילם", unpaid: "◐ רשום, לא שילם",
  notReg: "✗ לא רשום", check: "⏳ לבדיקה", off: "— לא במעקב"
};
function ownerPaymentReconcile(report, players, groups) {
  if (!report || report.version !== 1 || !Array.isArray(report.rows) ||
      !Array.isArray(report.tabs) || !Number.isFinite(Date.parse(report.checkedAt))) return null;
  const normal = x => String(x || "").trim().replace(/\s+/g, " ").replace("קובצת", "קבוצת");
  const active = players.filter(p => p && p.isActive !== false && !p.deleted);
  const activeIds = new Set(active.map(p => p.id));
  const names = new Map(groups.map(g => [g.id, normal(g.name)]));
  const tabs = new Set(report.tabs.map(normal));
  const byId = new Map();
  for (const r of report.rows) {
    if (!r || !r.id) continue;
    const list = byId.get(r.id) || [];
    list.push(r);
    byId.set(r.id, list);
  }
  const cats = { paid: [], unpaid: [], notReg: [], check: [], off: [], missing: [] };
  for (const p of active) {
    const tab = names.get(p.groupId);
    const matches = byId.get(p.id) || [];
    let category, note;
    if (!tab || !tabs.has(tab)) {
      category = "check"; note = "אין לשונית קבוצה תואמת בגיליון";
    } else if (!matches.length) {
      category = "missing"; note = "אין שורה עם מזהה השחקן בגיליון; אין להסיק שלא שילם";
    } else if (matches.length > 1) {
      category = "check"; note = "מזהה מופיע יותר מפעם אחת בגיליון";
    } else if (normal(matches[0].tab) !== tab) {
      category = "check"; note = "הקבוצה בגיליון שונה מהקבוצה באפליקציה";
    } else {
      const status = matches[0].status;
      category = Object.keys(SHEET_PAYMENT_STATUS).find(k => SHEET_PAYMENT_STATUS[k] === status) || "check";
      note = status || "סטטוס חסר";
      if ((category === "paid" && p.notPaying === true) ||
          (["unpaid", "notReg"].includes(category) && p.notPaying === false)) {
        category = "check"; note = status + " · סימון התשלום באפליקציה שונה";
      }
    }
    cats[category].push({ key: p.id, p, sub: tab || "", note });
  }
  return {
    cats,
    checkedAt: report.checkedAt,
    activeCount: active.length,
    sourcePaid: report.rows.filter(r => r && r.status === SHEET_PAYMENT_STATUS.paid).length,
    sheetOnly: [...byId.keys()].filter(id => !activeIds.has(id)).length,
    unlinked: Number.isSafeInteger(report.unlinked) && report.unlinked >= 0 ? report.unlinked : 0
  };
}
function OwnerBoard({ players, groups, onEditPlayer, onOpenPayments, onOpenReports, onPickPlayer, owner }) {
  let [doc, setDoc] = b(null),
    [openKey, setOpenKey] = b(null);
  j(() => (owner ? ae(S(P, "system", "sheetChanges"), (snap) => setDoc(snap.exists() ? snap.data() : null), () => setDoc(null)) : void 0), [owner]);
  let byId = new Map(players.map((p) => [p.id, p])),
    groupName = new Map(groups.map((g) => [g.id, g.name])),
    live = (p) => p && p.isActive !== !1 && !p.deleted,
    weekAgo = new Date(Date.now() - 7 * 864e5),
    fromDay = E(weekAgo),
    when = (iso) => new Date(iso).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }),
    what = (x) =>
      x.kind === "status" ? x.status
      : x.kind === "trial" ? "עבר מניסיון לקבוצה"
      : x.kind === "created" ? "נוסף מהטופס"
      : "עודכן: " + (x.fields || []).map((f) => SHEET_FIELD_HE[f] || f).join(", "),
    pick = (ids) => (ids || []).map((id) => byId.get(id)).filter(live),
    row = (p) => ({ key: p.id, p, sub: groupName.get(p.groupId) || "" }),
    audit = ownerPaymentReconcile(doc && doc.paymentReport, players, groups),
    cats = [
      { key: "sheet", label: "שינויים מהטופס", tone: "sheet",
        rows: ((doc && doc.items) || []).filter((x) => x.at >= weekAgo.toISOString() && live(byId.get(x.id))).reverse()
          .map((x, k) => ({ key: "c" + k, p: byId.get(x.id), sub: when(x.at), note: what(x) + " · " + (groupName.get(byId.get(x.id).groupId) || "") })) },
      { key: "joined", label: "הצטרפו השבוע", tone: "info",
        rows: players.filter((p) => live(p) && String(p.joinDate || "") >= fromDay).sort((x, y) => String(y.joinDate).localeCompare(String(x.joinDate))).map(row) },
      { key: "trial", label: "באימון ניסיון", tone: "info", rows: players.filter((p) => live(p) && p.trial).map(row) },
      ...(audit ? [
        { key: "paid", label: "שילמו לפי גיליון טל", tone: "sheet", pay: !0, rows: audit.cats.paid },
        { key: "unpaid", label: "רשומים, לא שילמו לפי הגיליון", tone: "todo", pay: !0, rows: audit.cats.unpaid },
        { key: "notReg", label: "לא רשומים לפי הגיליון", tone: "todo", pay: !0, rows: audit.cats.notReg },
        { key: "missing", label: "חסרים בגיליון", tone: "todo", pay: !0, rows: audit.cats.missing },
        { key: "check", label: "פערים / לבדיקה", tone: "todo", pay: !0, rows: audit.cats.check },
        { key: "off", label: "לא במעקב תשלום", tone: "info", pay: !0, rows: audit.cats.off },
      ] : [
        { key: "notReg", label: "לא רשומים (סנכרון קודם)", tone: "todo", pay: !0, rows: pick(doc && doc.notRegistered).map(row) },
        { key: "unpaid", label: "לא שילמו (סנכרון קודם)", tone: "todo", pay: !0, rows: pick(doc && doc.unpaid).map(row) },
        { key: "check", label: "לבדיקה (סנכרון קודם)", tone: "todo", pay: !0, rows: pick(doc && doc.check).map(row) }
      ]),
    ].filter((c) => owner && (c.rows.length || (audit && c.pay))),
    open = cats.find((c) => c.key === openKey),
    total = cats.filter(c => c.key !== "paid" && c.key !== "off").reduce((n, c) => n + c.rows.length, 0),
    close = () => setOpenKey(null);
  if (!owner && !cats.length && !onOpenReports) return null;
  // 14.11: במקום שורת אריחים ולשוניות: שני כפתורים. "בשבילך" פותח חלון עם הקטגוריות, ומשם רשימת השחקנים.
  let big = "flex-1 min-h-[56px] px-4 rounded-2xl bg-white ios-card flex items-center justify-between gap-2 active:scale-95 transition-transform",
    head = (title, num, tone, back) =>
      e.createElement(
        "div",
        { className: "flex items-center justify-between gap-3 pr-3 pl-3 pt-4 pb-3 border-b border-slate-100" },
        e.createElement(
          "div",
          { className: "flex items-center gap-2 min-w-0" },
          back ? e.createElement("button", { type: "button", onClick: back, "aria-label": "חזרה", className: "w-11 h-11 rounded-full flex items-center justify-center text-2xl leading-none text-slate-500" }, "›") : e.createElement("span", { className: "w-2" }),
          num != null ? e.createElement("span", { className: `min-w-[2rem] h-8 px-2 rounded-full flex items-center justify-center text-sm font-bold tabular-nums ${OWNER_TONE[tone]}` }, num) : null,
          e.createElement("h2", { className: "text-lg font-bold text-slate-900 truncate" }, title),
        ),
        e.createElement("button", { type: "button", onClick: close, "aria-label": "סגירה", className: "w-11 h-11 rounded-full flex items-center justify-center text-2xl leading-none text-slate-500" }, "×"),
      ),
    body = openKey === "menu"
      ? [
          head("בשבילך", null),
          e.createElement(
            "div",
            { key: "m", className: "overflow-y-auto px-5 py-1" },
            e.createElement("div", { className: "py-3 text-sm text-slate-600 space-y-1" },
              audit
                ? e.createElement(e.Fragment, null,
                    e.createElement("p", null, "מקור: הגיליון המשותף עם טל · נבדק " + when(audit.checkedAt)),
                    e.createElement("p", null, audit.activeCount + " שיוכים פעילים באפליקציה (לא מספר אנשים ייחודיים). בגיליון " + audit.sourcePaid + " רשומות מסומנות כשולמו; בהצלבה פערים מופיעים בנפרד."),
                    Date.now() - Date.parse(audit.checkedAt) > 3 * 3600000 ? e.createElement("p", { className: "text-amber-800 font-semibold" }, "הגיליון טרם נסרק לאחרונה; אין להסיק מסקנות לגבי תשלום חדש.") : null,
                    audit.sheetOnly || audit.unlinked ? e.createElement("p", { className: "text-amber-800" }, audit.sheetOnly + " מזהים בגיליון ללא שחקן פעיל באפליקציה · " + audit.unlinked + " שורות ללא מזהה.", " ", e.createElement("a", { href: "https://docs.google.com/spreadsheets/d/13xzdQCpxGrJj4oMm3CQwee44bQRIRqw9s60G08ooVj4/edit#gid=115", target: "_blank", rel: "noopener noreferrer", className: "underline" }, "דוח המקור")) : null,
                    e.createElement("p", null, "הסטטוס משקף את מה שרשום בגיליון, לא אישור עסקה; פערים אינם חוב מוכח.")
                  )
                : e.createElement("p", { className: "text-amber-800" }, "ממתין להצלבה מלאה מול גיליון טל; מוצגים נתוני הסנכרון הקודם בלבד."),
            ),
            cats.map((c) =>
              e.createElement(
                "button",
                { key: c.key, type: "button", onClick: () => setOpenKey(c.key), className: "w-full min-h-[56px] flex items-center justify-between gap-3 border-b border-slate-100 last:border-b-0 text-right" },
                e.createElement("span", { className: "text-base text-slate-900" }, c.label),
                e.createElement(
                  "span",
                  { className: "flex items-center gap-2" },
                  e.createElement("span", { className: `min-w-[2rem] h-8 px-2 rounded-full flex items-center justify-center text-sm font-bold tabular-nums ${OWNER_TONE[c.tone]}` }, c.rows.length),
                  e.createElement("span", { className: "text-xl text-slate-400" }, "‹"),
                ),
              ),
            ),
          ),
        ]
      : open
      ? [
          head(open.label, open.rows.length, open.tone, () => setOpenKey("menu")),
          e.createElement(
            "div",
            { key: "l", className: "overflow-y-auto px-5 py-1" },
            !open.rows.length && e.createElement("p", { className: "py-5 text-center text-slate-500" }, "אין רשומות בקטגוריה זו."),
            open.rows.map((r) =>
              e.createElement(
                "button",
                { key: r.key, type: "button", onClick: () => (close(), onEditPlayer && onEditPlayer(r.p)), className: "w-full min-h-[52px] py-2 text-right border-b border-slate-100 last:border-b-0" },
                e.createElement(
                  "div",
                  { className: "flex items-baseline justify-between gap-3" },
                  e.createElement("span", { className: "text-base text-slate-900 truncate" }, r.p.name, r.p.trial && open.key !== "trial" ? e.createElement("span", { className: "text-xs font-medium text-amber-700 mr-2" }, "ניסיון") : null),
                  e.createElement("span", { className: "text-xs text-slate-500 shrink-0" }, r.sub),
                ),
                r.note ? e.createElement("div", { className: "text-sm text-slate-600 mt-0.5" }, r.note) : null,
              ),
            ),
          ),
          open.pay && onOpenPayments
            ? e.createElement(
                "div",
                { key: "p", className: "p-4 border-t border-slate-100" },
                e.createElement("button", { type: "button", onClick: () => (close(), onOpenPayments()), className: "w-full min-h-[52px] rounded-2xl bg-blue-900 text-white text-base font-bold" }, "מי לא משלם"),
              )
            : null,
        ]
      : null;
  let search = onPickPlayer ? e.createElement("div", { dir: "rtl", className: "px-4 pt-3 no-print" }, e.createElement(PlayerSearch, { players, groups, onPick: onPickPlayer })) : null;
  return e.createElement(
    e.Fragment,
    null,
    e.createElement(
    "div",
    { dir: "rtl", className: "px-4 pt-4 flex gap-2 no-print" },
    owner
      ? e.createElement(
          "button",
          { type: "button", onClick: () => setOpenKey("menu"), className: big },
          e.createElement("span", { className: "text-base font-bold text-slate-900" }, "בשבילך"),
          e.createElement("span", { className: "min-w-[2rem] h-8 px-2 rounded-full flex items-center justify-center text-sm font-bold tabular-nums bg-amber-50 text-amber-800" }, audit ? total : "…"),
        )
      : null,
    onOpenReports
      ? e.createElement(
          "button",
          { type: "button", onClick: onOpenReports, className: big },
          e.createElement("span", { className: "text-base font-bold text-slate-900" }, "דוחות"),
          e.createElement(ReportsIcon, { className: "w-5 h-5 text-blue-700" }),
        )
      : null,
    body &&
      e.createElement(
        "div",
        { role: "dialog", "aria-modal": "true", "aria-label": openKey === "menu" ? "בשבילך" : open.label, className: "fixed inset-0 z-[60] bg-black/40 flex items-end justify-center", onClick: (ev) => ev.target === ev.currentTarget && close() },
        e.createElement("div", { className: "w-full max-w-md bg-white rounded-t-3xl max-h-[80vh] flex flex-col shadow-xl" }, body),
      ),
    ),
    search,
  );
}

function Q() {
  let { authUser: t, profile: s, profileError: a } = Ye(),
    staffMode = !!s && (isAdminRole(s) || isCoachRole(s) || isViewerRole(s)),
    allRoster = canDo(s, "reports") || canDo(s, "manageGroups"),
    // Payment mapping uses club-wide group metadata; it must not widen the player's roster.
    allGroups = allRoster || canDo(s, "payments"),
    allAttendance = canDo(s, "reports") || canDo(s, "manageGroups"),
    { data: staffUsers } = L("users", null, t?.uid, staffMode && canDo(s, "manageGroups")),
    l = canDo(s, "manageGroups") ? staffUsers : s ? [s] : [],
    { data: i, loading: iLoading, error: iError } = L("groups", null, t?.uid, staffMode && (allGroups || isCoachRole(s)), undefined, !allGroups && isCoachRole(s)),
    coachGroupIds = isCoachRole(s) ? i.filter((g) => isGroupCoach(g, s.id)).map((g) => g.id) : [],
    rosterScope = allRoster ? null : coachGroupIds,
    attendanceScope = allAttendance ? null : coachGroupIds,
    [histFrom, setHistFrom] = b(() => attHistoryFrom()),
    { data: c, loading: cLoading, error: cError } = L("players", rosterScope, t?.uid, staffMode),
    { data: rawAttendance, loading: aLoading, error: aError } = L("attendance", attendanceScope, t?.uid, staffMode, attendanceScope ? undefined : ["date", ">=", histFrom]),
    { data: cancellations, loading: xLoading, error: xError } = L("cancellations", attendanceScope, t?.uid, staffMode),
    [olderFrom, setOlderFrom] = b(null),
    [olderAtt, setOlderAtt] = b([]),
    n = excludeCancelled(allAttendance && olderAtt.length ? olderAtt.concat(rawAttendance) : rawAttendance, cancellations),
    // ילד בניסיון (trial) מופיע רק במסך הסימון ובספר הטלפונים; הדשבורד, הדוחות, הקבוצות והתשלומים לא רואים אותו
    trialIds = new Set(c.filter((p) => p.trial).map((p) => p.id)),
    statAllPlayers = trialIds.size ? c.filter((p) => !trialIds.has(p.id)) : c,
    // 9.12: קבוצה בארכיון (isActive:false, למשל מחנה חנוכה) יורדת מהמסכים היומיים; הנתונים נשארים, והיא מופיעה בדוחות ובניהול קבוצות
    archivedIds = new Set(i.filter((g) => g.isActive === false).map((g) => g.id)),
    liveGroups = archivedIds.size ? i.filter((g) => !archivedIds.has(g.id)) : i,
    liveC = archivedIds.size ? c.filter((p) => !archivedIds.has(p.groupId)) : c,
    statPlayers = archivedIds.size ? statAllPlayers.filter((p) => !archivedIds.has(p.groupId)) : statAllPlayers,
    // היעדרות מוצדקת (excused — מחלה וכו') לא נספרת: לא באחוזים, לא בהודעות להורים ולא ב"לא מגיעים"
    statAtt = onlyHeldTrainings(n).filter((r) => !r.excused && !trialIds.has(r.playerId)),
    // שגיאת האזנה לנוכחות: לא נותנים לסמן ולשמור על בסיס נתונים חסרים
    loadFailure = aError || cError || iError || xError,
    dataError = loadFailure ? "לא ניתן לטעון את נתוני הנוכחות (" + (loadFailure.code || loadFailure.message || loadFailure) + "). רענן את הדף לפני שמירה." : "",
    coreLoading = iLoading || cLoading || aLoading || xLoading,
    booting = t === void 0 || (t && s === void 0) || (t && s && coreLoading),
    [calendarOpen, setCalendarOpen] = b(false),
    [m, o] = b("dashboard"),
    [attGroupId, setAttGroupId] = b(null),
    [pendingDate, setPendingDate] = b(null),
    [pendingNonce, setPendingNonce] = b(0),
    profileRef = e.useRef(null),
    screenRef = e.useRef(null),
    [x, h] = b(!1),
    [playerModal, setPlayerModal] = b(null),
    [reportPick, setReportPick] = b(null),
    [waPlayer, setWaPlayer] = b(null),
    g = ut(),
    openAddPlayer = (group, trial) =>
      setPlayerModal({ player: null, groupId: group?.id || null, trial: !!trial }),
    openEditPlayer = (player) => setPlayerModal({ player }),
    openWhatsapp = (player, mode, groupId, date) =>
      setWaPlayer({
        player,
        mode: mode || "",
        groupId: groupId || "",
        date: date || "",
      }),
    goToScreen = async (v) => {
      if (!(await confirmLeaveUnsaved())) return;
      (o(v), setAttGroupId(null));
      try {
        history.pushState({ screen: v, attGroup: null }, "");
      } catch (e2) {}
    },
    goToGroup = (v) => {
      (setAttGroupId(v), setPendingDate(null));
      try {
        history.pushState({ screen: "attendance", attGroup: v }, "");
      } catch (e2) {}
    },
    goToGroupScreen = (v) => {
      (o("attendance"), setAttGroupId(v), setPendingDate(null));
      try {
        history.pushState({ screen: "attendance", attGroup: v }, "");
      } catch (e2) {}
    },
    goToGroupDate = async (v, dateStr) => {
      if (!(await confirmLeaveUnsaved())) return;
      (o("attendance"),
        setAttGroupId(v),
        setPendingDate(dateStr),
        setPendingNonce((z) => z + 1));
      try {
        history.pushState({ screen: "attendance", attGroup: v }, "");
      } catch (e2) {}
    };
  profileRef.current = s || null;
  // מעבר רך בין מסכים: התוכן החדש עולה בעדינות למקומו. לא מרכיבים את המסך מחדש — סימונים שלא נשמרו נשארים.
  j(() => {
    let el = screenRef.current;
    if (el) window.scrollTo(0, 0);
    if (!el || !el.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 380, easing: "cubic-bezier(.32,.72,0,1)" });
  }, [m, attGroupId]);
  useCoachFieldsHealer(!!s && isAdminRole(s), i, l);
  ATT_HISTORY_FROM = histFrom;
  j(() => {
    let syncHist = () => {
        let next = attHistoryFrom();
        setHistFrom((cur) => (cur === next ? cur : next));
      },
      vis = () => document.visibilityState === "visible" && syncHist();
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("focus", syncHist);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("focus", syncHist);
    };
  }, []);
  // דוח על טווח שמתחיל לפני חלון ההאזנה של המנהל — טוענים את החלק הישן פעם אחת
  let olderOn = staffMode && allAttendance;
  j(() => {
    if (!olderOn) { setOlderFrom(null); setOlderAtt([]); return; }
    olderAttReq = (from) => setOlderFrom((cur) => (!cur || from < cur ? from : cur));
    return () => (olderAttReq = null);
  }, [olderOn]);
  j(() => {
    if (!olderFrom || !olderOn || olderFrom >= histFrom) return;
    let active = true;
    fsGetDocs(
      fsQuery(M(P, "attendance"), fsWhere("date", ">=", olderFrom), fsWhere("date", "<", histFrom)),
    )
      .then((snap) => active && setOlderAtt(snap.docs.map((d) => ({ id: d.id, ...d.data() }))))
      .catch((err) => { if (active) { setOlderAtt([]); console.warn("older attendance load failed:", err); } });
    return () => { active = false; };
  }, [olderFrom, olderOn, histFrom, t?.uid]);
  if (
    (j(() => {
      s?.id && qe(s.id);
    }, [s?.id]),
    j(() => {
      s && !canDo(s, "reports") && o("attendance");
    }, [s?.role, allAttendance, canDo(s, "reports")]),
    j(() => {
      let ignorePop = !1,
        onPop = async (ev) => {
        if (ignorePop) return void (ignorePop = !1);
        // קישור תזכורת (#group=) — fromHash שואל על סימונים שלא נשמרו, לא שואלים פעמיים
        if (/^#group=/.test(location.hash)) return;
        // "חזרה" של הדפדפן/אנדרואיד כשיש סימונים שלא נשמרו: שואלים, ואם נשארים — מחזירים את ההיסטוריה צעד קדימה
        if (!(await confirmLeaveUnsaved())) return void ((ignorePop = !0), history.go(1));
        let st = ev.state || {},
          scr = st.screen || "dashboard",
          pr = profileRef.current;
        (pr && !isAdminRole(pr) && !isViewerRole(pr) && (scr = "attendance"),
          o(scr),
          setAttGroupId(st.attGroup || null),
          setPendingDate(null));
      };
      if (!history.state)
        try {
          history.replaceState({ screen: "dashboard", attGroup: null }, "");
        } catch (e2) {}
      return (
        window.addEventListener("popstate", onPop),
        () => window.removeEventListener("popstate", onPop)
      );
    }, []),
    // קישור מתזכורת המאמן (worker/src/reminders.js): ‎#group=<id> פותח ישר את מסך הסימון של הקבוצה.
    // קבוצה שאינה של המאמן לא נמצאת ב-mt ולכן נשארים ברשימת הקבוצות.
    j(() => {
      let fromHash = async () => {
        let id = (location.hash.match(/^#group=([\w-]+)$/) || [])[1];
        if (!id) return;
        // סימונים שלא נשמרו: שואלים קודם. נשארים — רק מורידים את ה-hash מהכתובת
        let ok = await confirmLeaveUnsaved();
        ok && goToGroupScreen(id);
        try {
          history.replaceState(ok ? { screen: "attendance", attGroup: id } : history.state, "", location.pathname + location.search);
        } catch (e2) {}
      };
      return (
        fromHash(),
        window.addEventListener("hashchange", fromHash),
        () => window.removeEventListener("hashchange", fromHash)
      );
    }, []),
    j(() => {
      let N;
      return (
        F.then((C) => {
          C &&
            (N = Fe(C, () => {}));
        }),
        () => N && N()
      );
    }, []),
    // מסך הפתיחה (#splash ב-index.html) מתנגן מהציור הראשון; כאן רק מסתירים אותו כשהטעינה נגמרת.
    // בפתיחה קרה הוא נשאר עד 2.5 שניות מתחילת הטעינה, כדי שההגשה תגיע ללוגו.
    j(() => {
      let el = document.getElementById("splash");
      if (!el) return;
      if (booting) return void el.classList.remove("done");
      el.dataset.ready = "1";
      const delay = el.dataset.skip || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : Math.max(0, 2500 - performance.now());
      let tm = setTimeout(() => el.classList.add("done"), delay);
      return () => clearTimeout(tm);
    }, [booting]),
    booting)
  )
    return e.createElement("div", { className: "min-h-screen bg-blue-950" });
  if (!t) return e.createElement(transitionState(location, t, false) === "login-closed" ? LegacyAttendanceClosed : tt, null);
  if (!s) {
    let N =
      a &&
      (a.code === "permission-denied" || /permission/i.test(a.message || ""));
    return e.createElement(
      "div",
      {
        dir: "rtl",
        className:
          "min-h-screen bg-blue-950 flex flex-col items-center justify-center gap-4 px-6 text-center",
      },
      N
        ? e.createElement(
            e.Fragment,
            null,
            e.createElement(
              "p",
              { className: "text-white text-sm leading-relaxed" },
              "ההתחברות הצליחה, אבל כללי האבטחה של Firestore חוסמים את קריאת הפרופיל.",
            ),
            e.createElement(
              "p",
              { className: "text-blue-300 text-xs leading-relaxed" },
              "יש לפרסם את כללי האבטחה בקונסולה (Firestore → Rules → Publish).",
            ),
          )
        : e.createElement(
            "p",
            { className: "text-white text-sm leading-relaxed" },
            "החשבון מחובר, אבל עדיין אין לו הרשאה במערכת. פנה למנהל המועדון לקבלת הרשאה.",
            e.createElement("br", null),
            e.createElement(
              "span",
              { className: "text-blue-300 text-xs" },
              "מזהה למנהל: users/",
              t.uid,
            ),
          ),
      e.createElement(
        "button",
        {
          onClick: () => window.location.reload(),
          className: "bg-emerald-500 text-white text-sm rounded-xl px-5 py-2.5",
        },
        "נסה שוב",
      ),
      e.createElement(
        "button",
        { onClick: () => logoutAndClearCache(), className: "text-blue-300 text-sm underline" },
        "התנתקות",
      ),
    );
  }
  // פורטל ההורים הוסר: חשבון הורה/שחקן ישן רואה הודעה ויכול רק להתנתק
  if (!staffMode)
    return e.createElement(
      "div",
      {
        dir: "rtl",
        className:
          "min-h-screen bg-blue-950 flex flex-col items-center justify-center gap-4 px-6 text-center",
      },
      e.createElement(
        "p",
        { className: "text-white text-sm leading-relaxed" },
        "אין לחשבון תפקיד צוות מורשה. לפרטים פנו למנהל המועדון.",
      ),
      e.createElement(
        "button",
        { onClick: () => logoutAndClearCache(), className: "text-blue-300 text-sm underline" },
        "התנתקות",
      ),
    );
  let r = isAdminRole(s),
    vw = isViewerRole(s),
    scheduleGroups = allAttendance ? liveGroups : liveGroups.filter((group) => isGroupCoach(group, s.id)),
    calendar = () => setCalendarOpen(true),
    home = m === "dashboard",
    initials = (s.name || "").trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("");
  return e.createElement(
    "div",
    { dir: "rtl", className: "min-h-screen bg-slate-50" },
    e.createElement(
      "div",
      {
        className:
          "hm-shell lg:mr-72 min-h-screen bg-slate-50 relative",
      },
      e.createElement("header", { className: "hm-top no-print" },
        e.createElement("img", { src: "./logo.png", alt: "", width: 46, height: 46 }),
        e.createElement("div", { className: "flex-1 min-w-0" },
          e.createElement("div", { className: "text-xl font-bold leading-tight truncate" },
            home ? "מבואות החרמון" : STAFF_MENU_ITEMS.find((it) => it.key === m)?.label || X),
          e.createElement("div", { className: "text-sm text-slate-500 font-semibold truncate" },
            home ? "טניס שולחן ע״ש רוני גלבוע" : "מבואות החרמון")),
        home && canDo(s, "reports") && e.createElement("button", { type: "button",
          "aria-label": "חיפוש שחקנים ועדכונים", onClick: () => document.getElementById("hm-tools")?.scrollIntoView({ block: "start" }) },
          e.createElement(Ne, { size: 20 })),
        e.createElement("button", { type: "button", className: "hm-menu", onClick: () => h(!0), "aria-label": "תפריט" },
          e.createElement(Pe, { size: 22 })),
        e.createElement("span", { className: "hm-avatar", title: s.name }, initials)),
      isLegacyAttendanceHost(location) && e.createElement(LegacyAttendanceActiveNotice, null),
      !g && e.createElement(ct, null),
      e.createElement("div", { className: "desk-screen" }, e.createElement(SectionTabs, { view: m, setView: goToScreen, isAdmin: r, isViewer: vw, profile: s })),
      dataError &&
        e.createElement(
          "div",
          { className: "bg-red-100 border-b border-red-300 px-4 py-2 text-center" },
          e.createElement("p", { className: "text-xs text-red-800 leading-snug" }, dataError),
        ),
      e.createElement(
        "div",
        { ref: screenRef, className: "desk-screen" },
      home && canDo(s, "reports") && e.createElement("div", { className: "hm-intro" },
        e.createElement(HermonDay, { profile: s, groups: scheduleGroups, players: statPlayers,
          attendance: statAtt, records: n, cancellations, open: goToGroupDate, calendar, readOnly: vw })),
      home && e.createElement("div", { id: "hm-tools" }),
      canDo(s, "reports") && m === "dashboard" &&
        e.createElement(OwnerBoard, {
          players: liveC,
          groups: liveGroups,
          owner: !!(r && canDo(s, "payments")),
          onEditPlayer: openEditPlayer,
          onOpenPayments: () => goToScreen("payments"),
          onOpenReports: canDo(s, "reports") ? () => (setReportPick(null), goToScreen("reports")) : null,
          // שחקן בניסיון אין לו דוח — פותחים את הכרטיס שלו; כל השאר נפתחים ב"דוח שחקן"
          onPickPlayer: canDo(s, "reports")
            ? (p) => (p.trial ? (vw ? null : openEditPlayer(p)) : (setReportPick({ id: p.id, n: Date.now() }), goToScreen("reports")))
            : null,
        }),
      canDo(s, "reports") &&
        m === "dashboard" &&
        e.createElement(st, {
          users: l,
          groups: liveGroups,
          players: statPlayers,
          attendance: statAtt,
          onOpenAddPlayer: openAddPlayer,
          currentUserId: s.id,
          onEditPlayer: openEditPlayer,
          onWhatsapp: openWhatsapp,
          onOpenGroup: goToGroupScreen,
          onOpenGroupDate: goToGroupDate,
          cancellations,
          readOnly: vw,
          isAdmin: r,
        }),
      canDo(s, "manageGroups") &&
        m === "groups" &&
        e.createElement(it, { groups: i, users: l, players: statAllPlayers, readOnly: vw, isAdmin: r }),
      canDo(s, "phonebook") &&
        m === "phonebook" &&
        e.createElement(lt, {
          players: liveC,
          groups: liveGroups,
          onEditPlayer: vw ? null : openEditPlayer,
        }),
      canDo(s, "reports") &&
        m === "reports" &&
        e.createElement(ReportsScreen, {
          key: reportPick ? reportPick.n : "r",
          initialPick: reportPick,
          groups: i,
          users: l,
          players: statAllPlayers,
          attendance: statAtt,
          // דוח יומי מראה גם היעדרות מוצדקת, שלא נספרת בשאר הדוחות
          dailyAttendance: onlyHeldTrainings(n).filter((r) => !trialIds.has(r.playerId)),
          cancellations,
          readOnly: vw,
        }),
      canDo(s, "payments") &&
        m === "payments" &&
        e.createElement(PaymentsScreen, { players: statPlayers, groups: liveGroups, readOnly: vw }),
      r &&
        m === "permissions" &&
        e.createElement(ot, { users: l, groups: liveGroups, currentUserId: s.id, uid: t?.uid }),
      r && m === "join" && e.createElement(JoinScreen, { groups: liveGroups, players: c }),
      canDo(s, "manageGroups") &&
        !vw &&
        m === "import" &&
        e.createElement(ImportScreen, { groups: liveGroups, players: c }),
      m === "after" &&
        e.createElement(PostTrainingScreen, {
          groups: scheduleGroups,
          players: statPlayers,
          attendance: statAtt,
          onWhatsapp: vw ? null : openWhatsapp,
          onOpenGroup: goToGroupScreen,
        }),
      m === "attendance" &&
        e.createElement(mt, {
          profile: s,
          groups: scheduleGroups,
          players: statPlayers,
          attendance: statAtt,
          rosterPlayers: c,
          rosterAttendance: n,
          users: l,
          isAdmin: r,
          onEditPlayer: vw ? null : openEditPlayer,
          onWhatsapp: openWhatsapp,
          onAddPlayer: openAddPlayer,
          calendar,
          selectedGroupId: attGroupId,
          onSelectGroup: goToGroup,
          onFillDate: goToGroupDate,
          pendingDate,
          pendingNonce,
          cancellations,
          readOnly: vw,
          onOpenPayments: canDo(s, "payments") ? () => goToScreen("payments") : null,
          loadError: !!loadFailure,
        }),
      ),
      e.createElement(HermonNav, { profile: s, view: m, navigate: goToScreen, calendar, menu: () => h(true) }),
      calendarOpen && e.createElement(HermonWeek, { groups: scheduleGroups, players: statPlayers, records: n,
        cancellations, open: goToGroupDate, close: () => setCalendarOpen(false), readOnly: vw }),
      e.createElement(dt, {
        open: x,
        onClose: () => h(!1),
        isAdmin: r,
        isViewer: vw,
        profile: s,
        view: m,
        setView: goToScreen,
        userName: s.name,
        authUser: t,
        onLogout: async () => {
          if (!(await confirmLeaveUnsaved())) return;
          (h(!1), logoutAndClearCache());
        },
      }),
      playerModal &&
        e.createElement(at, {
          groups: liveGroups,
          players: c,
          player: playerModal.player,
          defaultGroupId: playerModal.groupId,
          trial: playerModal.trial,
          allowedGroupIds: r || canDo(s, "manageGroups")
            ? null
            : liveGroups.filter((G2) => isGroupCoach(G2, s.id)).map((G2) => G2.id),
          // כל מאמן מוחק שחקנים בקבוצות שלו; הסינון לפי קבוצה בכרטיס השחקן
          canDelete: !0,
          onClose: () => setPlayerModal(null),
        }),
      waPlayer &&
        e.createElement(WhatsappModal, {
          player: waPlayer.player,
          mode: waPlayer.mode,
          date: waPlayer.date,
          adult: playerIsAdult(waPlayer.player, i),
          onClose: () => setWaPlayer(null),
          onSent: () => {
            if (waPlayer.mode === "absence") {
              markAbsenceMsgSent(
                waPlayer.date,
                waPlayer.groupId,
                waPlayer.player.id,
                s.id,
              ).catch((err) => console.warn("Message log not saved:", err));
              return;
            }
            let dates = lastTwoAbsences(n, waPlayer.player.id);
            dates &&
              markAlertHandled(waPlayer.player.id, dates[0]).catch((err) =>
                console.warn("Alert handling not saved:", err),
              );
          },
        }),
    ),
  );
}
bt(document.getElementById("root")).render(xt.createElement(Q, null));
