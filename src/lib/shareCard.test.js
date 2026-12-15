import { test } from "node:test";
import assert from "node:assert/strict";
import { shareCardData } from "./shareCard.js";

const w = {
  title: "S09 Mar - 6x1000m I Pace", type: "interval", scheduled_date: "2026-12-15", total_km: 12.65, rpe: 8,
  actual_distance_km: 12.91, actual_duration_min: 66, actual_avg_pace_s: 307,
  structure: [
    { block_type: "Calentamiento", duration_min: "15", target_pace: "6:03-5:30", target_zone: "E" },
    { block_type: "Intervalo", distance_km: "1", target_pace: "4:13-4:07", target_zone: "I" },
    { block_type: "Recuperación", distance_km: "0.4", target_pace: "6:30-7:05/km" },
    { block_type: "Enfriamiento", duration_min: "10", target_pace: "6:03-5:30", target_zone: "E" },
  ],
};

test("datos reales del entreno", () => {
  const d = shareCardData(w, 47);
  assert.equal(d.title, "6x1000m I Pace");
  assert.equal(d.typeLabel, "Intervalos");
  assert.equal(d.km, "12.9");
  assert.equal(d.kmIsReal, true);
  assert.equal(d.pace, "5:07/km");
  assert.equal(d.duration, "1 h 6 min");
  assert.equal(d.rpe, 8);
  assert.equal(d.segments.length, 4);
  assert.match(d.date, /diciembre/);
});

test("sin datos del reloj usa el plan y omite lo que falta", () => {
  const d = shareCardData({ title: "Rodaje", type: "easy", total_km: 8, scheduled_date: "2026-12-14" });
  assert.equal(d.km, "8");
  assert.equal(d.kmIsReal, false);
  assert.equal(d.pace, null);
  assert.equal(d.duration, null);
});
