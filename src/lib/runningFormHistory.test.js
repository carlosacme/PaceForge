import test from "node:test";
import assert from "node:assert/strict";
import { formEvolution, fmtRaw, analysisRow } from "./runningFormHistory.js";

test("evolución: mejora, empeora o se mantiene", () => {
  const newest = { raw: { trunkLean: 7, kneeFlex: 20, overstrideRatio: 0.1, cadence: 176, oscCm: 8, elbow: 92 } };
  const oldest = { raw: { trunkLean: 1, kneeFlex: 8, overstrideRatio: 0.28, cadence: 160, oscCm: 8.2, elbow: 70 } };
  const ev = formEvolution([newest, { raw: {} }, oldest]);
  const by = Object.fromEntries(ev.map((e) => [e.id, e]));
  assert.equal(by.overstride.trend, "better");
  assert.equal(by.overstride.from, "28 %");
  assert.equal(by.cadence.trend, "better");
  assert.equal(by.osc.trend, "same");
  assert.equal(formEvolution([newest]).length, 0);
});

test("formatos y fila a guardar", () => {
  assert.equal(fmtRaw("osc", 8.25), "8,3 cm");
  assert.equal(fmtRaw("lean", null), "—");
  const row = analysisRow({ score: 80, metrics: [{ id: "lean", label: "x", value: "7°", status: "good", text: "t", exercises: [] }], raw: { trunkLean: 7 } }, { athleteId: 5, heightCm: 172.4 });
  assert.deepEqual(row.metrics[0], { id: "lean", label: "x", value: "7°", status: "good" });
  assert.equal(row.height_cm, 172);
});
