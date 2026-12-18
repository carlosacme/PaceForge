import test from "node:test";
import assert from "node:assert/strict";
import { previousMonth, athleteMonthStats, athleteMonthCopy, coachMonthCopy } from "./monthlySummary.js";
import { workoutPrecision, precisionText } from "../src/lib/workoutPrecision.js";

test("mes anterior", () => {
  assert.deepEqual(previousMonth("2027-01-01"), { from: "2026-12-01", to: "2026-12-31", name: "diciembre" });
  assert.deepEqual(previousMonth("2026-03-01"), { from: "2026-02-01", to: "2026-02-28", name: "febrero" });
});

test("precisión de bloques con tolerancia", () => {
  const cmp = { mode: "matched", blocks: [
    { kind: "work", has_objective: true, planned_pace_s: 255, delta_s: 3 },
    { kind: "work", has_objective: true, planned_pace_s: 255, delta_s: -12 },
    { kind: "work", has_objective: true, planned_pace_s: 255, delta_s: 9 },
    { kind: "work", has_objective: true, planned_pace_s: 255, delta_s: 2, incomplete: true },
    { kind: "rest", has_objective: true, planned_pace_s: 400, delta_s: 50 },
  ] };
  const p = workoutPrecision(cmp);
  assert.deepEqual(p, { pct: 33, inZone: 1, total: 3, faster: 1, slower: 1 });
  assert.equal(precisionText(p), "1 de 3 bloques en zona · 1 más rápido, 1 más lento");
  assert.equal(workoutPrecision({ mode: "unguided" }), null);
});

test("textos del mes", () => {
  const w = [
    { done: true, actual_distance_km: 12 }, { done: false, actual_distance_km: 10 }, { done: false },
    { done: true, manual_distance_km: 8 }, { type: "rest" },
  ];
  const s = athleteMonthStats({ workouts: w, precisions: [80, 90], lowPct: 78, vdotFrom: 42, vdotTo: 44.4 });
  assert.equal(s.adherence, 75);
  assert.equal(athleteMonthCopy("noviembre", s).body, "Noviembre: 3/4 entrenos (75 %) · 30 km · precisión en series 85 % · 78 % suave · VDOT 42 → 44,4.");
  const c = coachMonthCopy("noviembre", [{ name: "Julio Santana", stats: s }, { name: "Alfonso C", stats: athleteMonthStats({ workouts: [{}, {}] }) }]);
  assert.equal(c.body, "Equipo 50 % (3/6) · más bajo: Alfonso 0 % · mejor precisión en series: Julio 85 %.");
});
