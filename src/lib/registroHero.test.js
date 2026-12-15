import { test } from "node:test";
import assert from "node:assert/strict";
import { registroHeroStats, formatRegistroDate } from "./registroHero.js";

test("cifras del reloj con el plan como referencia", () => {
  const st = registroHeroStats({ actual_distance_km: 12.57, actual_duration_min: 66, actual_avg_pace_s: 316, actual_avg_hr: 154, actual_max_hr: 180, total_km: 12.65, duration_min: 67 });
  assert.deepEqual(st.map((x) => `${x.label}:${x.value}${x.unit}`), ["Distancia:12.6km", "Tiempo:1:06h", "Ritmo:5:16/km", "FC media:154lpm"]);
  assert.equal(st[0].sub, "plan 12.65 km");
  assert.equal(st[3].sub, "máx 180");
});

test("manual sin reloj y ritmo calculado; vacío sin datos", () => {
  const st = registroHeroStats({ manual_distance_km: 8, manual_duration_min: 44 });
  assert.equal(st[2].value, "5:30");
  assert.deepEqual(registroHeroStats({ total_km: 10 }), []);
});

test("fecha corta", () => {
  assert.equal(formatRegistroDate("2026-12-15"), "mar 15 dic");
});
