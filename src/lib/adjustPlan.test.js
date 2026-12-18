import test from "node:test";
import assert from "node:assert/strict";
import { planAdjustment, requestSummary } from "./adjustPlan.js";

const E = "6:06-5:33";
const week = [
  { id: 1, scheduled_date: "2026-12-19", type: "interval", title: "6x1000", total_km: 12.6, duration_min: 67,
    structure: [{ block_type: "Calentamiento", target_pace: E, duration_min: "15" }, { block_type: "Intervalo", target_zone: "I", target_pace: "4:18-4:12", distance_km: "1" }, { block_type: "Enfriamiento", target_pace: E, duration_min: "10" }] },
  { id: 2, scheduled_date: "2026-12-20", type: "easy", title: "Rodaje", total_km: 10, duration_min: 60,
    structure: [{ block_type: "Calentamiento", target_zone: "E", target_pace: E, duration_min: "60" }] },
  { id: 3, scheduled_date: "2026-12-22", type: "long", title: "Largo", total_km: 18, duration_min: 100,
    structure: [{ block_type: "Intervalo", target_zone: "E", target_pace: E, duration_min: "80" }, { block_type: "Intervalo", target_zone: "M", target_pace: "4:52-4:46", duration_min: "20" }] },
  { id: 4, scheduled_date: "2026-12-30", type: "easy", title: "Fuera de rango", total_km: 8, duration_min: 45, structure: [] },
  { id: 5, scheduled_date: "2026-12-19", type: "easy", title: "Hecho", done: true, total_km: 8 },
];

test("enfermo: 2 días de descanso y luego suave al 50 % sin ritmo", () => {
  const r = planAdjustment({ workouts: week, reason: "sick", fromYmd: "2026-12-19", days: 7, vdot: 44 });
  assert.deepEqual(r.changes.map((c) => [c.id, c.after.type]), [[1, "recovery"], [2, "recovery"], [3, "easy"]]);
  assert.equal(r.changes[2].after.duration_min, 50);
  assert.equal(r.changes[2].after.structure[0].target_pace, "");
  assert.ok(r.afterKm < r.beforeKm);
});

test("molestia: calidad pasa a suave 70 %; viaje: baja lo suave y mantiene series", () => {
  const p = planAdjustment({ workouts: week, reason: "pain", fromYmd: "2026-12-19", days: 7, vdot: 44 });
  assert.equal(p.changes[0].after.type, "easy");
  assert.equal(p.changes[0].after.duration_min, 45);
  const t = planAdjustment({ workouts: week, reason: "travel", fromYmd: "2026-12-19", days: 7, vdot: 44 });
  const iv = t.changes.find((c) => c.id === 1);
  assert.equal(iv.after.type, "interval");
  assert.equal(iv.after.structure[1].distance_km, "1");
  assert.equal(iv.after.structure[0].duration_min, "11");
});

test("resumen del pedido", () => {
  assert.equal(requestSummary({ reason: "sick", days: 3, note: "fiebre" }), "🤒 Enfermo · 3 días — «fiebre»");
});
