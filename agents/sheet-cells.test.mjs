// עזרי התאים של הגיליונות (scripts/sheet_cells.mjs) — בלי רשת.
import { test } from "node:test";
import assert from "node:assert/strict";
import { israelTime, safeCell } from "../scripts/sheet_cells.mjs";

test("israelTime: dd/mm/yyyy HH:MM in Israel time (crosses midnight)", () => {
  assert.equal(israelTime(new Date("2026-10-20T21:30:00Z")), "21/10/2026 00:30");
  assert.equal(israelTime({ toDate: () => new Date("2026-01-05T08:07:00Z") }), "05/01/2026 10:07");
});

test("formula guard: leading = + - @ tab get an apostrophe", () => {
  assert.equal(safeCell("=cmd"), "'=cmd");
  assert.equal(safeCell("\tx"), "'\tx");
  assert.equal(safeCell("נועה"), "נועה");
  assert.equal(safeCell(5), 5);
});
