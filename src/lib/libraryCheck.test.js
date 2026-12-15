import { test } from "node:test";
import assert from "node:assert/strict";
import { checkLibraryWorkout } from "./libraryCheck.js";

function sixBy1000(extra = {}) {
  const fast = { zone: "I", block_type: "Intervalo", description: "1km", distance_km: "1", target_pace: "4:18-4:12", target_zone: "I", duration_min: "" };
  const rec = { block_type: "Recuperación", description: "Rec", distance_km: "0.4", target_pace: "6:30-7:05/km", duration_min: "" };
  const s = [{ zone: "E", block_type: "Calentamiento", description: "WU", target_pace: "6:06-5:33", duration_min: "15" }];
  for (let i = 0; i < 6; i++) s.push({ ...fast }, { ...rec });
  s.push({ zone: "E", block_type: "Enfriamiento", description: "CD", target_pace: "6:06-5:33", duration_min: "10" });
  return { title: "6x1000m I Pace", total_km: 12.65, duration_min: 60, structure: s, ...extra };
}

test("6x1000 real: 60 min guardados vs ~67 calculados -> propone corregir la duración", () => {
  const r = checkLibraryWorkout(sixBy1000());
  assert.equal(r.issues.map((i) => i.code).join(","), "duration");
  assert.ok(Math.abs(r.fix.duration_min - 67) <= 1);
  assert.equal(r.fix.total_km, undefined); // 12.65 vs 12.7: dentro de tolerancia
});

test("totales correctos -> sin avisos", () => {
  const r = checkLibraryWorkout(sixBy1000({ duration_min: 67 }));
  assert.equal(r.issues.length, 0);
  assert.equal(r.fix, null);
});

test("strides cargados como 1 min a ritmo de series", () => {
  const s = [{ zone: "E", block_type: "Calentamiento", description: "WU", target_pace: "6:06-5:33", duration_min: "50" }];
  for (let i = 0; i < 6; i++) {
    s.push({ zone: "I", block_type: "Intervalo", target_pace: "3:51-3:45", target_zone: "I", duration_min: "1" });
    s.push({ block_type: "Recuperación", target_pace: "6:30-7:05/km", duration_min: "1" });
  }
  s.push({ zone: "E", block_type: "Enfriamiento", description: "CD", target_pace: "6:06-5:33", duration_min: "2" });
  const r = checkLibraryWorkout({ title: "Rodaje E Strides", total_km: 9.9, duration_min: 58, structure: s });
  const codes = r.issues.map((i) => i.code);
  assert.ok(codes.includes("strides"), codes.join(","));
  assert.ok(codes.includes("duration"));
  assert.equal(r.fix.duration_min, 64);
});

test("sin estructura -> nada que revisar", () => {
  assert.deepEqual(checkLibraryWorkout({ title: "Libre", structure: [] }).issues, []);
});
