import test from "node:test";
import assert from "node:assert/strict";
import { yearRecapData, recapYearFor } from "./yearRecap.js";

test("resumen del año: km reales, horas, mejor mes, racha, marcas y VDOT", () => {
  const w = [
    { scheduled_date: "2026-11-17", type: "easy", actual_distance_km: 11.2, actual_duration_min: 62, actual_avg_pace_s: 330 },
    { scheduled_date: "2026-11-24", type: "interval", actual_distance_km: 8.7, actual_duration_min: 45 },
    { scheduled_date: "2026-12-01", type: "interval", actual_distance_km: 9.4, actual_duration_min: 48, actual_avg_pace_s: 306 },
    { scheduled_date: "2026-12-06", type: "long", actual_distance_km: 16.9, actual_duration_min: 95, actual_avg_pace_s: 337 },
    { scheduled_date: "2026-12-15", type: "interval", actual_distance_km: 12.6, actual_duration_min: 66, actual_avg_pace_s: 316 },
    { scheduled_date: "2026-12-16", type: "easy", manual_distance_km: 5, manual_duration_min: 30 },
    { scheduled_date: "2026-12-17", type: "strength", actual_distance_km: 3 },
    { scheduled_date: "2025-12-31", type: "easy", actual_distance_km: 50 },
    { scheduled_date: "2026-12-18", type: "easy" },
  ];
  const ev = [{ vdot: 38.9, created_at: "2026-10-01" }, { vdot: 44.4, created_at: "2026-12-10" }, { vdot: 30, created_at: "2025-05-01" }];
  const d = yearRecapData({ workouts: w, evaluations: ev, year: 2026 });
  assert.equal(d.runs, 6);
  assert.equal(d.km, 64);
  assert.equal(d.hours, 6);
  assert.deepEqual(d.bestMonth, { name: "diciembre", km: 44 });
  assert.equal(d.longestKm, 16.9);
  assert.equal(d.fastest10, 316);
  assert.equal(d.fastest5, 306);
  assert.equal(d.streakWeeks, 3); // sem. 47–49; la 50 no tuvo carreras
  assert.equal(d.vdotFrom, 38.9);
  assert.equal(d.vdotTo, 44.4);
});

test("se muestra en diciembre y enero", () => {
  assert.equal(recapYearFor(new Date(2026, 11, 18)), 2026);
  assert.equal(recapYearFor(new Date(2027, 0, 10)), 2026);
  assert.equal(recapYearFor(new Date(2027, 1, 1)), null);
});
