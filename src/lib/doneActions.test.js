import { test } from "node:test";
import assert from "node:assert/strict";
import { doneActions } from "./doneActions.js";

const today = "2026-12-15";

test("sin reloj: marcar hecho / pendiente como siempre", () => {
  assert.equal(doneActions({ watchConnected: false, workout: { scheduled_date: today, done: false }, todayYmd: today }).markDone, true);
  assert.equal(doneActions({ watchConnected: null, workout: { scheduled_date: today, done: true }, todayYmd: today }).unmark, true);
});

test("con reloj, hoy sin hacer: solo sincronizar (no marcar hecho)", () => {
  const a = doneActions({ watchConnected: true, workout: { scheduled_date: today, done: false }, todayYmd: today });
  assert.deepEqual(a, { markDone: false, unmark: false, sync: true, rate: false, manualLog: false });
});

test("con reloj, día pasado sin hacer: sincronizar o registrar sin reloj", () => {
  const a = doneActions({ watchConnected: true, workout: { scheduled_date: "2026-12-14", done: false }, todayYmd: today });
  assert.equal(a.sync, true);
  assert.equal(a.manualLog, true);
  assert.equal(a.markDone, false);
});

test("con reloj, futuro: nada", () => {
  const a = doneActions({ watchConnected: true, workout: { scheduled_date: "2026-12-16", done: false }, todayYmd: today });
  assert.deepEqual(Object.values(a).filter(Boolean), []);
});

test("con reloj, hecho por el reloj: valorar si falta RPE y sin «pendiente»", () => {
  const a = doneActions({ watchConnected: true, workout: { scheduled_date: today, done: true, rpe: null, actual_synced_at: "x" }, todayYmd: today });
  assert.equal(a.rate, true);
  assert.equal(a.unmark, false);
});

test("con reloj, hecho a mano sin datos: se puede desmarcar", () => {
  const a = doneActions({ watchConnected: true, workout: { scheduled_date: today, done: true, rpe: 5 }, todayYmd: today });
  assert.equal(a.unmark, true);
  assert.equal(a.rate, false);
});
