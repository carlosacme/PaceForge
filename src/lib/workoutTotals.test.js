import { test } from "node:test";
import assert from "node:assert/strict";
import { getWorkoutDetailGroups } from "./intervals.js";
import {
  computeWorkoutTotals,
  paceRangeToSecs,
  formatDurationShort,
  formatKmShort,
} from "./workoutTotals.js";

function sixBy1000() {
  const fast = { zone: "I", block_type: "Intervalo", description: "1km", distance_km: "1", target_pace: "4:18-4:12", target_zone: "I", duration_min: "" };
  const rec = { block_type: "Recuperación", description: "Rec 6:30-7:05/km", distance_km: "0.4", target_pace: "6:30-7:05/km", duration_min: "" };
  const s = [{ zone: "E", block_type: "Calentamiento", description: "WU", distance_km: "", target_pace: "6:06-5:33", duration_min: "15" }];
  for (let i = 0; i < 6; i++) s.push({ ...fast }, { ...rec });
  s.push({ zone: "E", block_type: "Enfriamiento", description: "CD", distance_km: "", target_pace: "6:06-5:33", duration_min: "10" });
  return { title: "6x1000m I Pace", structure: s };
}

test("paceRangeToSecs: punto medio del rango y tolera /km", () => {
  assert.equal(paceRangeToSecs("4:18-4:12"), 255);
  assert.equal(paceRangeToSecs("6:30-7:05/km"), 407.5);
  assert.equal(paceRangeToSecs(""), null);
});

test("6x1000m: totales desde los pasos (≈12.7 km, ≈67 min, 6 km de trabajo)", () => {
  const { groups } = getWorkoutDetailGroups(sixBy1000(), 47);
  const t = computeWorkoutTotals(groups);
  assert.ok(t.complete);
  assert.ok(Math.abs(t.totalKm - 12.7) < 0.15, `km=${t.totalKm}`);
  assert.ok(Math.abs(t.totalSecs / 60 - 67) < 1.5, `min=${t.totalSecs / 60}`);
  assert.equal(Math.round(t.workKm), 6);
  assert.equal(t.segments.length, 14);
  const rep = [...t.repeatTotals.values()][0];
  assert.ok(Math.abs(rep.km - 8.4) < 0.01);
  assert.ok(Math.abs(rep.secs / 60 - 41.9) < 0.5);
});

test("formatos cortos", () => {
  assert.equal(formatDurationShort(4020), "1 h 07");
  assert.equal(formatDurationShort(2520), "42 min");
  assert.equal(formatDurationShort(255), "4 min 15 s");
  assert.equal(formatKmShort(0.4), "400 m");
  assert.equal(formatKmShort(12.65), "12.7 km");
});

test("pickNextWorkout: hoy pendiente primero, ignora hechos y lejanos", async () => {
  const { pickNextWorkout, mondayOf } = await import("./calendarDates.js");
  const ws = [
    { id: 1, scheduled_date: "2026-12-14", done: true },
    { id: 2, scheduled_date: "2026-12-16", done: false },
    { id: 3, scheduled_date: "2026-12-30", done: false },
  ];
  assert.equal(pickNextWorkout(ws, "2026-12-14").w.id, 2);
  assert.equal(pickNextWorkout([{ id: 9, scheduled_date: "2026-12-14", done: false }, ...ws], "2026-12-14").w.id, 9);
  assert.equal(pickNextWorkout([ws[2]], "2026-12-14"), null);
  assert.equal(mondayOf(new Date(2026, 11, 20)).getDate(), 14);
});
