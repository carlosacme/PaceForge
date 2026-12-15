import { test } from "node:test";
import assert from "node:assert/strict";
import { tomorrowPreviewCopy } from "./tomorrowPreview.js";

function sixBy1000() {
  const fast = { zone: "I", block_type: "Intervalo", description: "1km", distance_km: "1", target_pace: "4:18-4:12", target_zone: "I", duration_min: "" };
  const rec = { block_type: "Recuperación", description: "Rec", distance_km: "0.4", target_pace: "6:30-7:05/km", duration_min: "" };
  const s = [{ zone: "E", block_type: "Calentamiento", description: "WU", target_pace: "6:06-5:33", duration_min: "15" }];
  for (let i = 0; i < 6; i++) s.push({ ...fast }, { ...rec });
  s.push({ zone: "E", block_type: "Enfriamiento", description: "CD", target_pace: "6:06-5:33", duration_min: "10" });
  return { title: "S09 Mar - 6x1000m I Pace", type: "interval", total_km: 12.65, duration_min: 60, structure: s };
}

test("series: título limpio, km/duración desde los pasos y ritmo de la parte principal", () => {
  const c = tomorrowPreviewCopy(sixBy1000(), 47);
  assert.equal(c.title, "🌙 Mañana: 6x1000m I Pace");
  assert.match(c.body, /^12\.7 km · ≈ 1 h 07 · ritmo 4:12–4:18\/km\./);
});

test("rodajes, hechos o sin tipo -> sin aviso; carrera con bandera", () => {
  assert.equal(tomorrowPreviewCopy({ ...sixBy1000(), type: "easy" }), null);
  assert.equal(tomorrowPreviewCopy({ ...sixBy1000(), done: true }), null);
  assert.match(tomorrowPreviewCopy({ ...sixBy1000(), type: "race", title: "CARRERA 10K" }).title, /^🏁 Mañana: CARRERA 10K/);
});
