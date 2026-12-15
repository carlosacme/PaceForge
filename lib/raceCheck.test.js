import test from "node:test";
import assert from "node:assert/strict";
import { raceMeters, taperFindings, taperAlert, raceEveCopy } from "./raceCheck.js";

const add = (ymd, n) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

test("distancias", () => {
  assert.equal(raceMeters("42K"), 42195);
  assert.equal(raceMeters("21K"), 21097.5);
  assert.equal(raceMeters("10K"), 10000);
  assert.equal(raceMeters("15K"), 15000);
  assert.equal(raceMeters("Otro"), null);
});

const today = "2026-12-15";
const race = "2026-12-27"; // en 12 días
const weekOf = (endYmd, km) => [0, 2, 4, 6].map((i) => ({ athlete_id: 1, scheduled_date: add(endYmd, -i), total_km: km / 4 }));

test("maratón sin afinamiento → alerta media; con afinamiento → nada", () => {
  const base = [...weekOf(add(race, -15), 60), ...weekOf(add(race, -22), 60), ...weekOf(add(race, -29), 60)];
  const races = [{ athlete_id: 1, name: "Maratón X", date: race, distance: "42K", priority: "A" }];
  const flat = [...base, ...weekOf(add(race, -1), 58)];
  const f = taperFindings({ races, workouts: flat, todayYmd: today });
  assert.equal(f.length, 1);
  assert.equal(f[0].kind, "taper");
  assert.equal(f[0].severity, "medium");
  assert.match(taperAlert(f[0]).title, /Maratón X en 12 días sin afinamiento/);
  assert.match(taperAlert(f[0]).detail, /58 km vs 60 km\/sem/);
  const tapered = [...base, ...weekOf(add(race, -1), 32)];
  assert.deepEqual(taperFindings({ races, workouts: tapered, todayYmd: today }), []);
});

test("sin plan la semana de la carrera (≤10 días) y prioridad C ignorada", () => {
  const near = add(today, 6);
  const f = taperFindings({ races: [{ athlete_id: 1, name: "10K", date: near, distance: "10K", priority: "B" }], workouts: [], todayYmd: today });
  assert.equal(f[0].kind, "noplan");
  assert.equal(f[0].severity, "high");
  assert.deepEqual(taperFindings({ races: [{ athlete_id: 1, date: near, distance: "10K", priority: "C" }], workouts: [], todayYmd: today }), []);
});

test("víspera: ritmo y tiempo objetivo según VDOT", () => {
  const c = raceEveCopy({ race: { name: "10K Cali", distance: "10K" }, vdot: 50 });
  assert.equal(c.title, "🏁 Mañana: 10K Cali");
  assert.match(c.body, /Ritmo objetivo ~4:08\/km \(≈41:20\)/);
  assert.doesNotMatch(raceEveCopy({ race: { name: "X", distance: "Otro" }, vdot: 50 }).body, /Ritmo/);
});
