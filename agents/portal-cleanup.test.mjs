// מחיקת הפורטל (scripts/portal_cleanup.mjs): רק חשבונות של הלוח בלבד נמחקים — בלי רשת.
import { test } from "node:test";
import assert from "node:assert/strict";
import { portalOnly, COLLECTIONS } from "../scripts/portal_cleanup.mjs";

test("portalOnly keeps staff and password accounts", () => {
  const staff = new Set(["s1"]);
  assert.equal(portalOnly({ uid: "g1", providerData: [{ providerId: "google.com" }] }, staff), true);
  assert.equal(portalOnly({ uid: "s1", providerData: [{ providerId: "google.com" }] }, staff), false);
  assert.equal(portalOnly({ uid: "g2", providerData: [{ providerId: "google.com" }, { providerId: "password" }] }, staff), false);
  assert.equal(portalOnly(undefined, staff), false);
});

test("never deletes attendance-app collections", () => {
  for (const c of ["users", "players", "attendance", "groups", "system", "joinRequests", "joinConfig"]) assert.ok(!COLLECTIONS.includes(c));
});
