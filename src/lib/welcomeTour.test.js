import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldShowWelcome, markWelcomeDone } from "./welcomeTour.js";

const mem = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };
const now = Date.parse("2026-12-14T12:00:00Z");

test("cuenta nueva lo ve una vez", () => {
  const s = mem();
  const args = { role: "coach", userId: "u1", createdAt: "2026-12-10T00:00:00Z", now, storage: s };
  assert.equal(shouldShowWelcome(args), true);
  markWelcomeDone("coach", "u1", s);
  assert.equal(shouldShowWelcome(args), false);
});

test("cuentas antiguas, roles raros o sin fecha no lo ven", () => {
  const s = mem();
  assert.equal(shouldShowWelcome({ role: "athlete", userId: "u", createdAt: "2026-10-01", now, storage: s }), false);
  assert.equal(shouldShowWelcome({ role: "admin", userId: "u", createdAt: "2026-12-13", now, storage: s }), false);
  assert.equal(shouldShowWelcome({ role: "athlete", userId: "u", createdAt: null, now, storage: s }), false);
});
