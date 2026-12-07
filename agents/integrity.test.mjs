// בדיקות חסינות ורגרסיה: מוודאות שבאגים שתוקנו (דגל ניקוי אופליין, מרוץ תשלומים, ניווט ב-SW, וסנכרון סוכנים) לא חוזרים.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const read = (rel) => readFileSync(fileURLToPath(new URL(rel, root)), "utf8");

test("part-b: offline unmount clears both attDirtyKey and dayKeyRef", () => {
  const b = read("part-b.js");
  assert.match(b, /attDirtyKey\s*=\s*null[^;]*dayKeyRef\.current\s*=\s*null|dayKeyRef\.current\s*=\s*null[^;]*attDirtyKey\s*=\s*null/);
});

test("part-b: paymentSyncIgnores writes atomically with fsArrayUnion (no read-modify-write race)", () => {
  const b = read("part-b.js");
  const start = b.indexOf("persistHandledSuggestion =");
  assert.ok(start > 0);
  const block = b.slice(start, start + 350);
  assert.match(block, /fsArrayUnion/);
  assert.doesNotMatch(block, /fsGetDoc/);
});

test("part-a/part-b: PaymentsScreen and WhatsappModal use askNotice instead of blocking alert()", () => {
  const a = read("part-a.js");
  const b = read("part-b.js");
  const modal = a.slice(a.indexOf("function WhatsappModal"), a.indexOf("function AlertsCard"));
  assert.doesNotMatch(modal, /\b(?:window\.)?alert\(/);
  const pay = b.slice(b.indexOf("function PaymentsScreen"), b.indexOf("function PaymentsScreen") + 9000);
  assert.doesNotMatch(pay, /\balert\(/);
});

test("sw.js uses networkFirst with timeout fallback for HTML navigations", () => {
  const sw = read("sw.js");
  assert.match(sw, /networkFirst\(req,\s*\d+\)/);
});

test("worker tools, dispatch and requests stay in sync for insights agent", () => {
  const tools = read("worker/src/tools.js");
  const dispatch = read("worker/src/dispatch.js");
  const reqs = read("agents/requests.mjs");
  for (const src of [tools, dispatch, reqs]) assert.match(src, /\binsights\b/);
});
