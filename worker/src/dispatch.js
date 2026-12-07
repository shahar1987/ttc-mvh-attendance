// ⚡ "תריץ עכשיו" בלי לחכות ל-cron של GitHub (שמתעכב לפעמים בעשרות דקות): כל רבע שעה ה-worker בודק אם יש
// בקשה ממתינה, ואם כן מפעיל את ה-workflow ב-workflow_dispatch. פועל רק אם הוגדר הסוד GH_DISPATCH_TOKEN
// (טוקן GitHub עם הרשאת Actions: write לריפו הזה בלבד). בלי הסוד — לא עושה כלום, והבדיקות הקבועות ב-GitHub
// (כל 10/15 דקות) ממשיכות כרגיל.
//   agents.yml        — בקשות מהבוט (agentReports/bot.requests, run_agent_now): input agent לכל סוכן
//   sync-payments.yml — "רענון עכשיו" באפליקציה (system/paymentSyncRequest ממתין)
//   admin-tools.yml   — משימות ניהול ממתינות (adminTasks עם status=pending)
//   board-members.yml / gameday.yml — הפורטל, כל שעה (סעיף 4)
//   agents.yml (autosend)  — הודעות להורים כל ערב (dispatchEvening). 3.11: ה-cron של GitHub רץ פעם בשעות
const ALLOWED = new Set(["scan", "bugcheck", "ideas", "supervisor", "content", "insights", "autosend"]);

async function dispatch(env, workflow, inputs) {
  const repo = env.GH_REPO || "shahar1987/ttc-mvh-attendance";
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "shula-whatsapp-worker", "content-type": "application/json" },
    body: JSON.stringify({ ref: env.GH_REF || "main", ...(inputs ? { inputs } : {}) }),
  });
  if (r.status !== 204 && !r.ok) throw new Error(`GitHub dispatch ${workflow}: ${r.status}`);
}

export async function dispatchWorkflows(env, store) {
  if (!env.GH_DISPATCH_TOKEN) return "no token";
  const done = [];
  const errors = [];

  // 1. בקשות "תריץ עכשיו" מהבוט — קודם לוקחים אותן מהתור (כתיבה מותנית, כמו requests.mjs), כדי שבדיקת
  //    ה-10 דקות ב-GitHub לא תריץ אותן שוב. מה שנכשל בהפעלה חוזר לתור.
  let taken = [];
  await store.update("agentReports/bot", (bot) => {
    taken = [...new Set((bot.requests || []).filter((r) => ALLOWED.has(r)))];
    return taken.length ? { requests: [] } : null;
  });
  const failed = [];
  for (const agent of taken) {
    try {
      await dispatch(env, "agents.yml", { agent });
      done.push(`agents:${agent}`);
    } catch (e) {
      failed.push(agent);
      errors.push(e.message);
    }
  }
  if (failed.length) await store.update("agentReports/bot", (bot) => ({ requests: [...new Set([...(bot.requests || []), ...failed])] }));

  const bot = (await store.get("agentReports/bot")) || {};
  const sent = bot.dispatched || {};
  const mark = {};

  // 2. רענון התשלומים — פעם אחת לכל בקשה (לפי requestedAt)
  try {
    const req = await store.get("system/paymentSyncRequest");
    const pending = req && req.requestedAt && (!req.handledAt || req.handledAt < req.requestedAt);
    if (pending && sent.payments !== req.requestedAt) {
      await dispatch(env, "sync-payments.yml");
      mark.payments = req.requestedAt;
      done.push("sync-payments");
    }
  } catch (e) {
    errors.push(e.message);
  }

  // 3. משימות ניהול חשבונות — פעם אחת לכל קבוצת משימות ממתינות
  try {
    const ids = (await store.where("adminTasks", "status", "pending")).map((t) => t.id).sort().join(",");
    if (ids && sent.admin !== ids) {
      await dispatch(env, "admin-tools.yml");
      mark.admin = ids;
      done.push("admin-tools");
    }
  } catch (e) {
    errors.push(e.message);
  }

  // 4. הפורטל (לוח המועדון): ה-cron של GitHub ל-board-members.yml ול-gameday.yml לא רץ כמעט אף פעם (20.10.2026).
  //    board-members (התאמת נרשמים, ייצוא הרשמות, התראות מדף הניהול) ו-gameday — פעם בשעה.
  //    6.11: הורד מכל 14 דקות: כל ריצה קוראת כ-400 מסמכים, וזה היה רוב מכסת 50 אלף הקריאות ביום.
  //    שניהם בטוחים להרצה חוזרת. לפי זמן ההפעלה האחרון ב-dispatched, כך ששתי הפעלות צמודות לא כופלות.
  const now = Date.now(), age = (k) => now - (Date.parse(sent[k] || "") || 0);
  for (const [key, workflow, every] of [["board", "board-members.yml", 55 * 6e4], ["gameday", "gameday.yml", 55 * 6e4]]) {
    if (age(key) < every) continue;
    try {
      await dispatch(env, workflow);
      mark[key] = new Date(now).toISOString();
      done.push(workflow.replace(".yml", ""));
    } catch (e) {
      errors.push(e.message);
    }
  }

  if (Object.keys(mark).length) await store.update("agentReports/bot", (cur) => ({ dispatched: { ...(cur.dispatched || {}), ...mark } }));
  if (errors.length) throw new Error(errors.join(" · "));
  return done.join(",") || "nothing pending";
}

// ❌ ריצות שנכשלו ב-GitHub — נבדק כאן כל רבע שעה, כי GitHub מדלג על רוב הריצות המתוזמנות של המפקח השעתי.
// ראשון עד שישי, 20:40 עד 22:59 שעון ישראל, פעם בשעה. אותן שעות כמו ה-cron של agents.yml, שנשאר כגיבוי:
// הנעילה והיומן ב-autosend.mjs מונעים שליחה כפולה.
export function eveningSlot(now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jerusalem", hourCycle: "h23", weekday: "short", hour: "numeric", minute: "numeric" }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  return p.weekday !== "Sat" && +p.hour >= 20 && +p.hour <= 22 && +p.minute >= 40;
}

// סריקת בוקר (07:00), נתוני פרסום ליליים (04:00) וסיכום שבועי בשישי (09:30): ה-cron של GitHub מאחר לעתים 6–11 שעות,
// ולכן ה-worker מפעיל אותם פעם ביום כשהשעה מגיעה; כל סוכן מדלג בריצת schedule אם כבר רץ היום, וה-cron נשאר גיבוי.
function israelParts(now) {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", hourCycle: "h23", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "numeric" })
      .formatToParts(new Date(now))
      .map((x) => [x.type, x.value]),
  );
}

async function dispatchDailyOnce(env, store, now, specs) {
  if (!env.GH_DISPATCH_TOKEN) return "not now";
  const p = israelParts(now);
  const today = `${p.year}-${p.month}-${p.day}`;
  const dueSpecs = specs.filter((s) => s.ready(p));
  if (!dueSpecs.length) return "not now";
  let prev = {}, due = [];
  await store.update("agentReports/bot", (bot) => { // כתיבה מותנית מרוכזת: שאילתה אחת לכל הסוכנים היומיים
    const sent = bot.dispatched || {};
    due = dueSpecs.filter((s) => sent[s.key] !== today);
    if (!due.length) return null;
    prev = Object.fromEntries(due.map((s) => [s.key, sent[s.key] ?? null]));
    return { dispatched: { ...sent, ...Object.fromEntries(due.map((s) => [s.key, today])) } };
  });
  if (!due.length) return "already";
  const ok = [], fail = [], errors = [];
  for (const s of due) {
    try {
      await dispatch(env, "agents.yml", { agent: s.agent });
      ok.push(s.key);
    } catch (e) {
      fail.push(s.key);
      errors.push(e.message);
    }
  }
  if (fail.length) {
    await store.update("agentReports/bot", (bot) => ({
      dispatched: { ...(bot.dispatched || {}), ...Object.fromEntries(fail.map((k) => [k, prev[k]])) },
    }));
    throw new Error(errors.join(" · "));
  }
  return ok.join(",");
}

export const dispatchMorningScan = (env, store, now = Date.now()) =>
  dispatchDailyOnce(env, store, now, [{ key: "scan", agent: "scan", ready: (p) => +p.hour >= 7 }]);

export const dispatchDailyAgents = (env, store, now = Date.now()) =>
  dispatchDailyOnce(env, store, now, [
    { key: "insights", agent: "insights", ready: (p) => +p.hour >= 4 },
    { key: "scan", agent: "scan", ready: (p) => +p.hour >= 7 },
    { key: "weekly", agent: "weekly", ready: (p) => p.weekday === "Fri" && (+p.hour > 9 || (+p.hour === 9 && +p.minute >= 30)) },
  ]);

export async function dispatchEvening(env, store, now = Date.now()) {
  if (!env.GH_DISPATCH_TOKEN || !eveningSlot(now)) return "not now";
  let previous, due = false;
  await store.update("agentReports/bot", (bot) => { // כתיבה מותנית: Cloudflare מריץ לפעמים את אותו cron פעמיים
    const sent = bot.dispatched || {};
    previous = sent.autosend || null;
    due = now - (Date.parse(previous || "") || 0) >= 50 * 6e4;
    return due ? { dispatched: { ...sent, autosend: new Date(now).toISOString() } } : null;
  });
  if (!due) return "already";
  try {
    await dispatch(env, "agents.yml", { agent: "autosend", evening: "true" });
  } catch (e) {
    await store.update("agentReports/bot", (bot) => ({ dispatched: { ...(bot.dispatched || {}), autosend: previous } })); // ינסה שוב ברבע השעה הבא
    throw e;
  }
  return "autosend";
}

// הריפו ציבורי, אז אין צורך בטוקן (אם יש GH_DISPATCH_TOKEN — משתמשים בו בשביל מכסת בקשות גבוהה יותר).
// מחזיר שורה לכל ריצה שעוד לא דווחה, ואת כל הריצות שנכשלו ב-6 השעות האחרונות (ids) לסימון אחרי השליחה.
export async function failedRuns(env, store) {
  const repo = env.GH_REPO || "shahar1987/ttc-mvh-attendance";
  const since = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/runs?per_page=100&created=>=${since}`, {
    headers: { accept: "application/vnd.github+json", "user-agent": "shula-whatsapp-worker", ...(env.GH_DISPATCH_TOKEN ? { authorization: `Bearer ${env.GH_DISPATCH_TOKEN}` } : {}) },
  });
  if (r.status === 403 || r.status === 429) return { lines: [], ids: null }; // מכסה — ננסה ברבע השעה הבא
  if (!r.ok) throw new Error(`GitHub runs: ${r.status}`);
  // מדווחים רק על מה שעדיין שבור ב-main: הריצה האחרונה של אותו workflow ב-main נכשלה.
  // ענפי ניסיון של Claude (נמחקים אחרי שעבדו) וכישלון שתוקן כבר בריצה ירוקה אחריו — לא מגיעים לבעלים.
  const newest = new Map();
  for (const x of (await r.json()).workflow_runs || []) {
    if (x.head_branch !== "main" || x.event === "pull_request") continue;
    // ריצה מתוזמנת לא מכסה על ריצה מתוזמנת אחרת: ל-agents.yml ול-sync-payments.yml יש גם cron של */10 דקות
    // שמצליח תמיד, והוא היה מסתיר כישלון של המפקח או של הסנכרון היומי. לכן כל ריצה מתוזמנת נשפטת לבדה.
    const key = x.event === "schedule" ? x.id : x.workflow_id;
    const cur = newest.get(key);
    if (!cur || x.created_at > cur.created_at) newest.set(key, x);
  }
  const runs = [...newest.values()].filter((x) => x.status === "completed" && x.conclusion === "failure");
  const seen = new Set(((await store.get("agentReports/bot")) || {}).reportedRuns || []);
  const fresh = runs.filter((x) => !seen.has(x.id));
  return { lines: fresh.map((x) => `• ${x.name}: ${x.html_url}`), ids: fresh.length ? runs.map((x) => x.id) : null };
}
