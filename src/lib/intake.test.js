import test from "node:test";
import assert from "node:assert/strict";
import { validateIntake, intakeRow, CONSENT_VERSION } from "./intake.js";

test("valida campos obligatorios y rangos", () => {
  assert.deepEqual(Object.keys(validateIntake({})).sort(), ["consent", "days_per_week", "goal"]);
  assert.deepEqual(validateIntake({ goal: "Mejorar mi marca", days_per_week: "4", weekly_km: "35", consent: true }), {});
  assert.ok(validateIntake({ goal: "x", days_per_week: 9, consent: true }).days_per_week);
  assert.ok(validateIntake({ goal: "x", days_per_week: 3, weekly_km: 900, consent: true }).weekly_km);
});

test("fila limpia con consentimiento versionado", () => {
  const r = intakeRow(85, { goal: "Mejorar mi marca", days_per_week: "4", weekly_km: "", injuries: "  ", recent_result: " 10K 48:30 " }, new Date("2026-12-18T12:00:00Z"));
  assert.equal(r.weekly_km, null);
  assert.equal(r.injuries, null);
  assert.equal(r.recent_result, "10K 48:30");
  assert.equal(r.consent_version, CONSENT_VERSION);
  assert.equal(r.consent_at, "2026-12-18T12:00:00.000Z");
});
