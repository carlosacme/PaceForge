import test from "node:test";
import assert from "node:assert/strict";
import { EXERCISES, EXERCISE_BY_ID } from "./catalog.js";
import { POSES } from "./poses.js";
import { ROUTINES, routineMinutes, routineStructure, routineWorkoutRow, guidedStepsFromWorkout, playerSteps } from "./routines.js";
import { isRunWorkout } from "../intervals.js";

test("catálogo coherente: poses existen y rutinas apuntan a ejercicios reales", () => {
  for (const e of EXERCISES) for (const p of e.poses) assert.ok(POSES[p], `${e.id}: pose ${p}`);
  for (const r of ROUTINES) for (const i of r.items) assert.ok(EXERCISE_BY_ID[i.id], `${r.id}: ${i.id}`);
});

test("la fila de rutina no es carrera (no va al reloj) y se puede reproducir", () => {
  for (const r of ROUTINES) {
    const row = routineWorkoutRow({ routine: r, athleteId: 85, coachId: "c", date: "2026-12-20" });
    assert.equal(isRunWorkout(row), false, r.id);
    assert.equal(row.total_km, 0);
    assert.ok(row.duration_min >= 5);
    const g = guidedStepsFromWorkout(row);
    assert.equal(g.items.length, r.items.length);
  }
  assert.equal(guidedStepsFromWorkout({ structure: [{ block_type: "Intervalo", target_pace: "4:30" }] }), null);
});

test("pasos del modo guiado: lados separados y descansos entre series", () => {
  const steps = playerSteps({ items: [{ id: "single_bridge", sets: 2, amount: 10, rest: 30 }, { id: "plank", sets: 1, amount: 30, rest: 30 }], warmupMin: 2 });
  assert.deepEqual(steps.map((s) => s.kind), ["warmup", "work", "work", "rest", "work", "work", "rest", "work"]);
  assert.equal(steps[1].side, "pierna derecha");
  assert.equal(steps.at(-1).seconds, 30);
});

test("duraciones razonables", () => {
  const m = Object.fromEntries(ROUTINES.map((r) => [r.id, routineMinutes(r)]));
  assert.ok(m.core_15 >= 12 && m.core_15 <= 20, String(m.core_15));
  assert.ok(m.fuerza_corredores >= 25 && m.fuerza_corredores <= 45, String(m.fuerza_corredores));
  assert.ok(routineStructure(ROUTINES[0]).every((b) => !b.target_pace));
});

