import test from "node:test";
import assert from "node:assert/strict";
import { encodeFitWorkout, fitCrc, paceToSpeedRange, fitFileName } from "./fitWorkoutEncode.js";
import { decodeFitWorkout, expandFitWorkoutSteps, fitStepToStructureRow } from "./fitWorkoutDecode.js";
import { getWorkoutDetailGroups } from "./intervals.js";

const sixBy1000 = {
  title: "Series 6×1000 en I",
  scheduled_date: "2026-12-20",
  structure: [
    { block_type: "Calentamiento", duration_min: "15", target_pace: "6:10-5:50" },
    ...Array.from({ length: 6 }, (_, i) => [
      { block_type: "Intervalo", distance_km: "1", target_pace: "4:20" },
      ...(i < 5 ? [{ block_type: "Recuperación", duration_min: "2", target_pace: "" }] : []),
    ]).flat(),
    { block_type: "Enfriamiento", duration_min: "10", target_pace: "6:10-5:50" },
  ],
};

const toBuf = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);

test("CRC del archivo cierra en 0 y cabecera válida", () => {
  const { groups } = getWorkoutDetailGroups(sixBy1000, 47);
  const bytes = encodeFitWorkout({ name: sixBy1000.title, groups, createdAt: new Date("2026-12-19T12:00:00Z") });
  assert.equal(String.fromCharCode(...bytes.slice(8, 12)), ".FIT");
  assert.equal(fitCrc(bytes), 0);
  assert.equal(fitCrc(bytes, 0, 14), 0);
});

test("ida y vuelta: el lector propio recupera los pasos, repeticiones y ritmos", () => {
  const { groups } = getWorkoutDetailGroups(sixBy1000, 47);
  const decoded = decodeFitWorkout(toBuf(encodeFitWorkout({ name: sixBy1000.title, groups })));
  assert.equal(decoded.name, "Series 6×1000 en I");
  assert.equal(decoded.sport, "running");
  const rep = decoded.steps.find((s) => s.repeatCount != null);
  assert.equal(rep.repeatCount, 5); // igual que al reloj: 5 × (serie + recuperación) + la última serie
  const flat = expandFitWorkoutSteps(decoded.steps);
  const rows = flat.map(fitStepToStructureRow);
  assert.equal(rows[0].block_type, "Calentamiento");
  assert.equal(rows[0].duration_min, "15");
  assert.equal(rows[0].target_pace, "6:10-5:50");
  const work = rows.filter((r) => r.distance_km === "1");
  assert.equal(work.length, 6);
  assert.equal(work[0].target_pace, "4:23-4:17");
  assert.equal(rows[rows.length - 1].block_type, "Enfriamiento");
  // 6 series + 5 o 6 recuperaciones + calentamiento + enfriamiento
  assert.ok(rows.length >= 13 && rows.length <= 14, `pasos ${rows.length}`);
});

test("ritmos y nombres", () => {
  assert.deepEqual(paceToSpeedRange("5:00-4:00"), { low: 3333, high: 4167 });
  assert.equal(paceToSpeedRange(""), null);
  assert.equal(fitFileName({ title: "Rodaje E + strides ñ", scheduled_date: "2026-12-20T00:00" }), "2026-12-20 Rodaje E strides n.fit");
});

test("sin pasos: error claro", () => {
  assert.throws(() => encodeFitWorkout({ name: "x", groups: [] }), /no tiene pasos/);
});
