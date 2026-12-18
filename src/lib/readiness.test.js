import test from "node:test";
import assert from "node:assert/strict";
import { readinessFromWellness, readinessAdvice } from "./readiness.js";

const base = ["2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"]
  .map((id) => ({ id, hrv: 60, restingHR: 50, sleepSecs: 7.5 * 3600 }));

test("todo normal → verde", () => {
  const r = readinessFromWellness([...base, { id: "2026-12-18", hrv: 59, restingHR: 51, sleepSecs: 7 * 3600 }], "2026-12-18");
  assert.equal(r.status, "green");
  assert.deepEqual(r.flags, []);
});

test("VFC baja + pulso alto → rojo; solo sueño corto → amarillo", () => {
  const red = readinessFromWellness([...base, { id: "2026-12-18", hrv: 48, restingHR: 57, sleepSecs: 7 * 3600 }], "2026-12-18");
  assert.equal(red.status, "red");
  assert.match(red.flags[0], /VFC 20 %/);
  assert.match(red.flags[1], /\+7 lpm/);
  assert.match(readinessAdvice(red, true), /rodaje suave/);
  const y = readinessFromWellness([...base, { id: "2026-12-18", hrv: 60, restingHR: 50, sleepSecs: 5 * 3600 + 600 }], "2026-12-18");
  assert.equal(y.status, "yellow");
  assert.equal(y.flags[0], "Durmió 5 h 10 min");
});

test("sin datos de hoy o sin métricas → null", () => {
  assert.equal(readinessFromWellness(base, "2026-12-18"), null);
  assert.equal(readinessFromWellness([{ id: "2026-12-18" }], "2026-12-18"), null);
});
