import test from "node:test";
import assert from "node:assert/strict";
import { isEasyStep, scaleEasyStep, planLightenWeek } from "./lightenWeek.js";

const E = "6:06-5:33";

test("detecta pasos E: calentamiento sin zona, bloque zona E; no recuperaciones ni series", () => {
  assert.equal(isEasyStep({ block_type: "Calentamiento", target_pace: E }), true);
  assert.equal(isEasyStep({ block_type: "Intervalo", target_zone: "E", description: "75' E pace" }), true);
  assert.equal(isEasyStep({ block_type: "Recuperación", target_zone: "E" }), false);
  assert.equal(isEasyStep({ block_type: "Intervalo", target_zone: "I" }), false);
  assert.equal(isEasyStep({ block_type: "Intervalo", target_zone: "M" }), false);
});

test("escala minutos con piso de 5 y actualiza la descripción", () => {
  assert.deepEqual(scaleEasyStep({ duration_min: "75", description: "75' E pace" }, 0.8), { duration_min: "60", description: "60' E pace" });
  assert.equal(scaleEasyStep({ duration_min: "5", duration: "5" }, 0.8).duration, "5");
  assert.equal(scaleEasyStep({ distance_km: "10", description: "10 km suaves" }, 0.8).distance_km, "8");
});

test("semana de Julio: largo y rodaje bajan, las series quedan iguales", () => {
  const workouts = [
    {
      id: 1, title: "Long Progresivo", type: "long", total_km: 17.9, duration_min: 100, scheduled_date: "2026-12-20",
      structure: [
        { block_type: "Intervalo", target_zone: "E", description: "75' E pace", target_pace: E, duration_min: "75" },
        { block_type: "Intervalo", target_zone: "M", description: "20' M pace", target_pace: "4:52-4:46", duration_min: "20" },
        { block_type: "Enfriamiento", target_zone: "E", description: "CD", target_pace: E, duration_min: "5" },
      ],
    },
    {
      id: 2, title: "6x1000m", type: "interval", total_km: 12.65, duration_min: 67, scheduled_date: "2026-12-16",
      structure: [
        { block_type: "Calentamiento", target_pace: E, duration_min: "15", duration: "15" },
        { block_type: "Intervalo", target_pace: "4:18-4:12", distance_km: "1" },
        { block_type: "Recuperación", target_pace: "6:30-7:05/km", distance_km: "0.4" },
        { block_type: "Enfriamiento", target_pace: E, duration_min: "10", duration: "10" },
      ],
    },
    { id: 3, title: "Hecho", type: "easy", total_km: 8, done: true, scheduled_date: "2026-12-15", structure: [{ target_zone: "E", duration_min: "45" }] },
  ];
  const r = planLightenWeek({ workouts, factor: 0.8, vdot: 44 });
  assert.equal(r.changes.length, 2);
  const long = r.changes.find((c) => c.id === 1);
  assert.equal(long.structure[0].duration_min, "60");
  assert.equal(long.structure[1].duration_min, "20");
  assert.ok(long.afterKm < long.beforeKm);
  const iv = r.changes.find((c) => c.id === 2);
  assert.equal(iv.structure[0].duration_min, "12");
  assert.equal(iv.structure[1].distance_km, "1");
  assert.equal(iv.structure[2].distance_km, "0.4");
  assert.ok(r.pct > 5 && r.pct < 25, String(r.pct));
});
