import { test } from "node:test";
import assert from "node:assert/strict";
import { buildVdotSeries, vdotChartScales, vdotProgressSummary, formatSignedDuration } from "./vdotProgress.js";

const h = [
  { id: 3, vdot: 47.5, created_at: "2026-12-01T10:00:00Z" },
  { id: 1, vdot: 44, created_at: "2026-09-01T10:00:00Z" },
  { id: 2, vdot: "45.2", created_at: "2026-10-15T10:00:00Z" },
  { id: 4, vdot: null, created_at: "2026-11-01T10:00:00Z" },
];

test("serie ordenada por fecha y sin valores inválidos", () => {
  const s = buildVdotSeries(h);
  assert.deepEqual(s.map((p) => p.id), [1, 2, 3]);
});

test("eje X proporcional al tiempo", () => {
  const s = buildVdotSeries(h);
  const sc = vdotChartScales(s);
  const x0 = sc.x(s[0].t), x1 = sc.x(s[1].t), x2 = sc.x(s[2].t);
  // 44 días de 91 -> ~48 % del ancho útil
  assert.ok(Math.abs((x1 - x0) / (x2 - x0) - 44 / 91) < 0.01);
  assert.ok(sc.ticks.every((v) => v >= sc.lo && v <= sc.hi));
});

test("resumen: delta, días y 5K más rápido al subir VDOT", () => {
  const sum = vdotProgressSummary(buildVdotSeries(h));
  assert.equal(sum.delta, 3.5);
  assert.equal(sum.days, 91);
  const k5 = sum.races.find((r) => r.label === "5K");
  assert.ok(k5.diff < 0);
  assert.ok(sum.paces[0].now < sum.paces[0].before);
});

test("una sola evaluación no rompe", () => {
  const s = buildVdotSeries([{ id: 1, vdot: 40, created_at: "2026-12-01" }]);
  assert.ok(vdotChartScales(s));
  assert.equal(vdotProgressSummary(s).delta, 0);
});

test("formatSignedDuration", () => {
  assert.equal(formatSignedDuration(-83), "−1:23");
  assert.equal(formatSignedDuration(3725), "+1:02:05");
});
