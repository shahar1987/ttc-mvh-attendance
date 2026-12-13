// 📥 אישורים מ-Claude Duet: owner_inbox ב-shula-tools ← ה-worker מבצע רק פקודות רישום/טופל, ומחזיר תוצאה ל-owner_feed
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCommand, runOwnerInbox, INBOX_KEY } from "../src/ownerInbox.js";

test("parseCommand — רק הצורות הנתמכות", () => {
  assert.deepEqual(parseCommand("אשר ר1,ר3").args, { numbers: [1, 3], approve: true });
  assert.deepEqual(parseCommand(" דחה ר2 ").args, { numbers: [2], approve: false });
  assert.deepEqual(parseCommand("אשר ר1, ר2, ר3, ר4").args.numbers, [1, 2, 3, 4]);
  assert.equal(parseCommand("טופל 1,2").tool, "skip_messages");
  assert.equal(parseCommand("שלח הכל"), null);
  assert.equal(parseCommand("שלח 1"), null);
  assert.equal(parseCommand("אשר הכל"), null);
  assert.equal(parseCommand("אשר ר1 ותשלח להורים"), null);
});

const setup = (inbox, latestDate = "2026-12-13") => {
  const docs = { "agentReports/bot": {}, "agentReports/latest": { date: latestDate } };
  const store = {
    docs,
    get: async (p) => docs[p],
    merge: async (p, v) => (docs[p] = { ...(docs[p] || {}), ...v }),
    update: async (p, fn) => (docs[p] = { ...(docs[p] || {}), ...(fn(docs[p] || {}) || {}) }),
  };
  const asked = [];
  const env = {
    SHULA_AGENT: {
      idFromName: (n) => n,
      get: () => ({ fetch: async (_u, init) => (asked.push(JSON.parse(init.body)), { ok: true, json: async () => (inbox === null ? null : JSON.stringify(inbox)) }) }),
    },
  };
  const calls = [];
  const tools = (ctx) => ({
    resolve_registration: async (a) => (calls.push({ ctx, tool: "reg", a }), "ר1. בוצע"),
    skip_messages: async (a) => (calls.push({ ctx, tool: "skip", a }), "סומנו"),
  });
  return { store, env, calls, asked, tools };
};

const NOW = Date.parse("2026-12-13T09:00:00Z");

test("מבצע פקודה מאושרת פעם אחת בלבד ומחזיר תוצאה ל-feed", async () => {
  const s = setup([{ id: "a1", text: "אשר ר1,ר2", at: "2026-12-13T08:00:00Z", reportDate: "2026-12-13" }]);
  assert.equal(await runOwnerInbox(s.env, s.store, s.store.docs["agentReports/bot"], NOW, s.tools), "owner_inbox: 1");
  assert.equal(s.asked[0].op, "get");
  assert.equal(s.asked[0].key, INBOX_KEY);
  assert.deepEqual(s.calls[0].a, { numbers: [1, 2], approve: true });
  assert.equal(s.calls[0].ctx.lastOwnerText, "אשר ר1,ר2");
  assert.match(s.store.docs["agentReports/bot"].ownerFeed.at(-1).text, /ביצעתי.*\n.*אשר ר1,ר2\nר1. בוצע/s);
  // ריצה שנייה — כבר בוצע
  assert.equal(await runOwnerInbox(s.env, s.store, s.store.docs["agentReports/bot"], NOW, s.tools), "owner_inbox: 0");
  assert.equal(s.calls.length, 1);
});

test("דוח שהתחלף, פקודה ישנה או לא נתמכת — לא מבצעים", async () => {
  const s = setup([
    { id: "b1", text: "אשר ר1", at: "2026-12-13T08:00:00Z", reportDate: "2026-12-12" },
    { id: "b2", text: "דחה ר1", at: "2026-12-10T08:00:00Z", reportDate: "2026-12-13" },
    { id: "b3", text: "שלח הכל", at: "2026-12-13T08:00:00Z", reportDate: "2026-12-13" },
  ]);
  await runOwnerInbox(s.env, s.store, s.store.docs["agentReports/bot"], NOW, s.tools);
  assert.equal(s.calls.length, 0);
  const text = s.store.docs["agentReports/bot"].ownerFeed.at(-1).text;
  assert.match(text, /הדוח היומי התחלף/);
  assert.match(text, /ישנה מיומיים/);
  assert.match(text, /אפשר רק/);
});

test("אין בקשות — לא כותב כלום", async () => {
  const s = setup(null);
  assert.equal(await runOwnerInbox(s.env, s.store, {}, NOW, s.tools), "owner_inbox: 0");
  assert.equal(s.store.docs["agentReports/bot"].ownerFeed, undefined);
});
