// 📴 שולה כבויה לבעלים: notifyOwner לא שולח, ההודעה נכנסת ל-ownerFeed ומועתקת ל-shula-tools
import { test } from "node:test";
import assert from "node:assert/strict";
import { notifyOwner, sendImage, sendVoice, sendText, waConfig, setOwnerFeed } from "../../agents/lib/whatsapp.mjs";
import { pushOwnerFeed, mirrorOwnerFeed, FEED_KEY } from "../src/ownerFeed.js";

const memStore = () => {
  const doc = {};
  return { doc, update: async (_p, fn) => Object.assign(doc, fn(doc) || {}), merge: async (_p, v) => Object.assign(doc, v) };
};

test("OWNER_WHATSAPP=off — notifyOwner לא שולח ומעביר ל-feed", async () => {
  const cfg = waConfig({ WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_ID: "p", OWNER_PHONE: "1", OWNER_WHATSAPP: "off", CODEX_OWNER_SHA256: "synthetic-connected" });
  assert.equal(cfg.ownerOff, true);
  const got = [];
  setOwnerFeed(async (m) => got.push(m));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("must not send"); };
  try {
    assert.equal(await notifyOwner(cfg, { text: "שלום", template: "agent_alert", templateParam: "x", key: "github" }), "duet");
    assert.equal(await sendImage(cfg, { lastOwnerMsgAt: new Date().toISOString(), b64: "" }), "closed");
    assert.equal(await sendVoice(cfg, { lastOwnerMsgAt: new Date().toISOString(), b64: "" }), "closed");
  } finally {
    globalThis.fetch = realFetch;
    setOwnerFeed(null);
  }
  assert.deepEqual(got, [{ text: "שלום", key: "github" }]);
});

test("owner off does not change explicit staff delivery", async () => {
  const cfg = waConfig({ WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_ID: "p", OWNER_PHONE: "1", OWNER_WHATSAPP: "off", CODEX_OWNER_SHA256: "synthetic-connected" });
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options) => {
    sent.push(JSON.parse(options.body).to);
    return Response.json({ messages: [{ id: "synthetic-message" }] });
  };
  try {
    await sendText(cfg, "2", "synthetic staff message");
    assert.deepEqual(sent, ["2"]);
  } finally { globalThis.fetch = realFetch; }
});

test("בלי OWNER_WHATSAPP — הוואטסאפ לבעלים פתוח כמו קודם", () => {
  assert.equal(waConfig({ WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_ID: "p", OWNER_PHONE: "1" }).ownerOff, false);
});

test("pushOwnerFeed שומר עד 60 אחרונות", async () => {
  const store = memStore();
  for (let i = 0; i < 65; i++) await pushOwnerFeed(store, { text: `m${i}`, key: "k" }, new Date(1_800_000_000_000 + i));
  assert.equal(store.doc.ownerFeed.length, 60);
  assert.equal(store.doc.ownerFeed.at(-1).text, "m64");
  assert.equal(await pushOwnerFeed(store, { text: "  " }), "empty");
});

test("mirrorOwnerFeed כותב רק כשיש חדש", async () => {
  const calls = [];
  const env = { SHULA_AGENT: { idFromName: (n) => n, get: () => ({ fetch: async (_u, init) => (calls.push(JSON.parse(init.body)), { ok: true }) }) } };
  const store = memStore();
  await pushOwnerFeed(store, { text: "תזכורת", key: "scheduled" });
  assert.match(await mirrorOwnerFeed(env, store, store.doc), /owner_feed: 1/);
  assert.equal(calls[0].key, FEED_KEY);
  const item = JSON.parse(calls[0].value)[0];
  assert.equal(item.key, "tasks");
  assert.equal(item.count, 1);
  assert.notEqual(item.text, "תזכורת");
  assert.match(await mirrorOwnerFeed(env, store, store.doc), /nothing new/);
  assert.equal(calls.length, 1);
});

test("absenceDigest — בלי קישורים: רק מי שלא קיבל הודעה אוטומטית, ולמי מהמאמנים יצאה תזכורת", async () => {
  const { absenceDigest } = await import("../src/reminders.js");
  const item = { key: "repeat:2026-12-10:g1:p1", kind: "repeat", date: "2026-12-10", playerId: "p1", playerName: "ילד בדיקה", groupName: "מתחילים", adult: false, gender: "m", genderKnown: true, phone: "972500000000", whenText: "ביום חמישי" };
  const text = absenceDigest([item, { ...item, playerName: "בלי טלפון", phone: "" }], ["מאמן א (2 הודעות) ✓", "מאמן ב: אין טלפון שמור"]);
  assert.doesNotMatch(text, /wa\.me|https?:/);
  assert.doesNotMatch(text, /972500000000/);
  assert.match(text, /לא יצאה הודעה אוטומטית.*ילד בדיקה \(מתחילים\), בלי טלפון \(מתחילים\) — אין טלפון של הורה/);
  assert.match(text, /המאמנים קיבלו תזכורת: מאמן א \(2 הודעות\)/);
  assert.match(text, /לא יצאה: מאמן ב: אין טלפון שמור/);
  assert.equal(absenceDigest([], []), "");
});

test("pruneFilledAttendance: התראה על נוכחות שמולאה בינתיים יוצאת מהרשימה, ומה שעדיין לא מולא נשאר", async () => {
  const { pruneFilledAttendance } = await import("../src/ownerFeed.js");
  const doc = {
    ownerFeed: [
      { id: "1", key: "attendance", text: "a", meta: { date: "2026-12-13", groups: ["g1"] } },
      { id: "2", key: "attendance", text: "b", meta: { date: "2026-12-13", groups: ["g1", "g2"] } },
      { id: "3", key: "github", text: "c" },
    ],
  };
  const store = {
    where: async (_c, _f, date) => (date === "2026-12-13" ? [{ groupId: "g1" }] : []),
    update: async (_p, fn) => Object.assign(doc, fn(doc) || {}),
  };
  const { bot, removed } = await pruneFilledAttendance(store, doc);
  assert.equal(removed, 1);
  assert.deepEqual(bot.ownerFeed.map((x) => x.id), ["2", "3"]);
  assert.deepEqual(doc.ownerFeed.map((x) => x.id), ["2", "3"]);
});

test("pushOwnerFeed שומר meta תקין בלבד", async () => {
  const store = memStore();
  await pushOwnerFeed(store, { text: "x", key: "attendance", meta: { date: "2026-12-13", groups: ["g1", "bad id!"] } });
  await pushOwnerFeed(store, { text: "y", meta: { date: "nope", groups: ["g1"] } });
  assert.deepEqual(store.doc.ownerFeed[0].meta, { date: "2026-12-13", groups: ["g1"] });
  assert.equal(store.doc.ownerFeed[1].meta, undefined);
});
