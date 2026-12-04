// הודעה קולית שחיכתה לחלון פתוח יוצאת ברגע שהבעלים עונה, והרשימה מתנקה
import assert from "node:assert/strict";
import { flushVoice } from "../src/index.js";

const docs = { "agentReports/voice_a": { b64: Buffer.from("x").toString("base64"), mime: "audio/ogg" }, "agentReports/bot": { pendingVoice: ["a", "gone"] } };
const store = {
  async get(p) { return docs[p] || null; },
  async merge(p, d) { docs[p] = { ...(docs[p] || {}), ...d }; },
};
const calls = [];
globalThis.fetch = async (url, init) => {
  calls.push(String(url));
  return new Response(JSON.stringify(String(url).endsWith("/media") ? { id: "m1" } : { messages: [{ id: "w1" }] }), { status: 200 });
};
const wa = { token: "t", phoneId: "p", owner: "o" };
assert.equal(await flushVoice(store, wa, []), 0);
assert.equal(await flushVoice(store, wa, ["a", "gone"]), 1);
assert.deepEqual(docs["agentReports/bot"].pendingVoice, []);
assert.equal(docs["agentReports/voice_a"].how, "voice");
assert.equal(calls.filter((u) => u.endsWith("/media")).length, 1);
// העלאה שנכשלה באמצע לא מוחקת את ההקלטה מהרשימה
docs["agentReports/voice_b"] = { b64: Buffer.from("y").toString("base64"), mime: "audio/ogg" };
docs["agentReports/voice_c"] = { b64: Buffer.from("z").toString("base64"), mime: "audio/ogg" };
let n = 0;
globalThis.fetch = async (url) => {
  if (String(url).endsWith("/media") && n++ === 0) return new Response(JSON.stringify({ error: { message: "down" } }), { status: 500 });
  return new Response(JSON.stringify(String(url).endsWith("/media") ? { id: "m2" } : { messages: [{ id: "w2" }] }), { status: 200 });
};
assert.equal(await flushVoice(store, wa, ["b", "c"]), 1);
assert.deepEqual(docs["agentReports/bot"].pendingVoice, ["b"]);
assert.equal(docs["agentReports/voice_c"].how, "voice");
assert.ok(docs["agentReports/voice_b"].b64);
console.log("voice ok");

// 🖼️ עיצוב שחיכה לחלון יוצא כתמונה עם הכפתורים (inbox.js שומר kind "image")
{
  const sent = [];
  globalThis.fetch = async (url, init) => {
    if (!String(url).endsWith("/media")) sent.push(JSON.parse(init.body));
    return new Response(JSON.stringify(String(url).endsWith("/media") ? { id: "m3" } : { messages: [{ id: "w3" }] }), { status: 200 });
  };
  docs["agentReports/voice_img1"] = { kind: "image", b64: Buffer.from("png").toString("base64"), mime: "image/jpeg", caption: "סטורי ראשון 17:00", buttons: [{ id: "פרסום 5", title: "לפרסם" }] };
  docs["agentReports/voice_img2"] = { kind: "image", b64: Buffer.from("png").toString("base64"), mime: "image/jpeg", caption: "בלי כפתורים" };
  assert.equal(await flushVoice(store, wa, ["img1", "img2"]), 2);
  assert.equal(sent[0].type, "interactive");
  assert.equal(sent[0].interactive.header.image.id, "m3");
  assert.equal(sent[0].interactive.action.buttons[0].reply.id, "פרסום 5");
  assert.equal(sent[1].type, "image");
  assert.equal(sent[1].image.caption, "בלי כפתורים");
  assert.equal(docs["agentReports/voice_img1"].how, "image");
  console.log("image ok");
}
