import test from "node:test";
import assert from "node:assert/strict";
import { recoveryPlan, racesNeedingRecovery, templateFor } from "./postRaceRecovery.js";

test("plantilla según distancia", () => {
  assert.equal(templateFor("42K").length, 14);
  assert.equal(templateFor("21K").length, 8);
  assert.equal(templateFor("10K").length, 5);
  assert.equal(templateFor("5K").length, 3);
});

test("media maratón: 8 días, 4 de descanso, reemplaza lo planeado no hecho", () => {
  const existing = [
    { id: 1, scheduled_date: "2026-12-22", title: "Tempo", done: false },
    { id: 2, scheduled_date: "2026-12-23", title: "Rodaje", done: true },
    { id: 3, scheduled_date: "2027-01-05", title: "Fuera", done: false },
  ];
  const p = recoveryPlan({ race: { name: "Media de Cali", date: "2026-12-20", distance: "21K" }, vdot: 44, athleteId: 85, coachId: "c", existing });
  assert.equal(p.from, "2026-12-21");
  assert.equal(p.to, "2026-12-28");
  assert.equal(p.rows.length, 4);
  assert.equal(p.rows[0].scheduled_date, "2026-12-23");
  assert.equal(p.rows[0].duration_min, 25);
  assert.match(p.rows[0].title, /post-carrera/);
  assert.deepEqual(p.replace.map((w) => w.id), [1]);
});

test("carreras recientes sin recuperación cargada", () => {
  const races = [
    { athlete_id: 85, date: "2026-12-17", name: "A" },
    { athlete_id: 95, date: "2026-12-17", name: "B" },
    { athlete_id: 96, date: "2026-12-10", name: "Vieja" },
  ];
  const workouts = [{ athlete_id: 95, scheduled_date: "2026-12-19", title: "Rodaje suave · post-carrera" }];
  assert.deepEqual(racesNeedingRecovery({ races, workouts, todayYmd: "2026-12-18" }).map((r) => r.name), ["A"]);
});
