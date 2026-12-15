import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeFitWorkout, expandFitWorkoutSteps, fitStepToStructureRow, estimateFitWorkoutTotals } from "./fitWorkoutDecode.js";

const load = (name) => {
  const b = readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

test("lee TODOS los pasos de un FIT de entreno (antes solo quedaba el último)", () => {
  const w = decodeFitWorkout(load("workout_5x1000.fit"));
  assert.equal(w.name, "S1-1 Mar 5x1000 I");
  assert.equal(w.sport, "running");
  assert.equal(w.steps.length, 5);
  assert.equal(w.steps[0].intensity, "warmup");
  assert.equal(w.steps[0].secs, 900);
  assert.equal(w.steps[1].meters, 1000);
  assert.deepEqual([w.steps[3].repeatFrom, w.steps[3].repeatCount], [1, 5]);
});

test("expande 5x(1000 + 400) y convierte a filas de la biblioteca", () => {
  const w = decodeFitWorkout(load("workout_5x1000.fit"));
  const flat = expandFitWorkoutSteps(w.steps);
  assert.equal(flat.length, 12); // WU + 5x2 + CD
  const rows = flat.map(fitStepToStructureRow);
  assert.deepEqual(rows[0], { block_type: "Calentamiento", duration_min: "15", distance_km: "", target_pace: "6:00-5:28", target_hr: "", description: "Calentamiento" });
  assert.equal(rows[1].block_type, "Intervalo");
  assert.equal(rows[1].distance_km, "1");
  assert.equal(rows[1].target_pace, "4:13-4:07");
  assert.equal(rows[2].block_type, "Recuperación");
  assert.equal(rows[2].distance_km, "0.4");
  assert.equal(rows[11].block_type, "Enfriamiento");
  const t = estimateFitWorkoutTotals(flat);
  assert.ok(Math.abs(t.km - 11.4) < 0.3, `km ${t.km}`);
  assert.ok(Math.abs(t.minutes - 59) <= 1, `min ${t.minutes}`);
});

test("strides de 20 s quedan como 0:20 y el rodaje como Rodaje", () => {
  const rows = expandFitWorkoutSteps(decodeFitWorkout(load("workout_strides.fit")).steps).map(fitStepToStructureRow);
  assert.equal(rows[0].block_type, "Rodaje");
  assert.equal(rows[0].duration_min, "40");
  assert.equal(rows[1].duration_min, "0:20");
  assert.equal(rows.length, 1 + 12 + 1);
});

test("no es FIT -> null", () => {
  assert.equal(decodeFitWorkout(new TextEncoder().encode("hola mundo, no soy fit").buffer), null);
});
