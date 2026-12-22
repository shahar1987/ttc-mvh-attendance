// 📥 הדיווח של הסוכן השבועי מועתק ל-state של shula-tools רק כשיש גרסה חדשה
import { test } from "node:test";
import assert from "node:assert/strict";
import { mirrorWeekly, WEEKLY_KEY } from "../src/weeklyReport.js";

const fakeEnv = () => {
  const calls = [];
  return { calls, SHULA_AGENT: { idFromName: (n) => n, get: () => ({ fetch: async (_u, init) => (calls.push(JSON.parse(init.body)), { ok: true }) }) } };
};
const fakeStore = () => {
  const merged = [];
  return { merged, merge: async (path, v) => merged.push([path, v]) };
};
const report = { at: "2026-12-11T09:30:00.000Z", date: "2026-12-11", status: "pending", text: "סיכום", delivery: { sent: 0, left: 3 } };

test("גרסה חדשה נכתבת ל-weekly_report ומסומנת", async () => {
  const env = fakeEnv(), store = fakeStore();
  assert.equal(await mirrorWeekly(env, store, { weeklyReport: report }), "weekly_report: privacy summary");
  assert.equal(env.calls[0].op, "set");
  assert.equal(env.calls[0].key, WEEKLY_KEY);
  assert.equal(JSON.parse(env.calls[0].value).status, "available-in-app");
  assert.equal(JSON.parse(env.calls[0].value).delivery, undefined);
  assert.deepEqual(store.merged, [["agentReports/bot", { weeklyMirrored: "privacy-v2:"+report.at }]]);
});
test("אותה גרסה לא נכתבת שוב", async () => {
  const env = fakeEnv(), store = fakeStore();
  await mirrorWeekly(env, store, { weeklyReport: report, weeklyMirrored: "privacy-v2:"+report.at });
  assert.equal(env.calls.length, 0);
  assert.equal(store.merged.length, 0);
});
test("בלי החיבור ל-shula-tools — לא נוגע בכלום", async () => {
  const store = fakeStore();
  assert.match(await mirrorWeekly({}, store, { weeklyReport: report }), /nothing new/);
  assert.equal(store.merged.length, 0);
});
