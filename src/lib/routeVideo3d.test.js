import test from "node:test";
import assert from "node:assert/strict";
import { lineFractions, gradientUpTo, cameraAt, overviewFor, progressAt, terrainExaggeration, INTRO_S, FOLLOW_S, VIDEO_3D_SECONDS } from "./routeVideo3d.js";

const coords = Array.from({ length: 101 }, (_, i) => [3.9 + i * 0.0002, -77.3 + Math.sin(i / 9) * 0.003]);
const dist = coords.map((_, i) => i * 50);
const time = coords.map((_, i) => i * 18);

test("las fracciones van de 0 a 1 sin retroceder", () => {
  const f = lineFractions(coords);
  assert.equal(f[0], 0);
  assert.equal(f.at(-1), 1);
  assert.ok(f.every((v, i) => i === 0 || v >= f[i - 1]));
});

test("el degradado tiene cortes estrictamente crecientes en todo el recorrido", () => {
  const f = lineFractions(coords);
  const segs = [0, 20, 20, 60].map((fromIdx, i) => ({ fromIdx, color: ["#111", "#222", "#333", "#444"][i] }));
  for (const cut of [0, 1e-9, 0.1, f[20], 0.5, f[60], 0.999999, 1]) {
    const e = gradientUpTo(segs, f, cut);
    assert.ok(e.length >= 5 && e.length % 2 === 1);
    for (let i = 5; i < e.length; i += 2) assert.ok(e[i] > e[i - 2], `corte ${cut}`);
  }
});

test("la cámara no salta entre cuadros y termina en la vista general", () => {
  const scene = { coords, dist, time, overview: overviewFor(coords), bearing0: 0 };
  let prev = cameraAt(scene, 0);
  for (let t = 1 / 30; t <= VIDEO_3D_SECONDS; t += 1 / 30) {
    const c = cameraAt(scene, t);
    assert.ok(Math.abs(c.zoom - prev.zoom) < 0.08);
    assert.ok(Math.hypot(c.center[0] - prev.center[0], c.center[1] - prev.center[1]) < 0.0005);
    prev = c;
  }
  assert.ok(Math.abs(prev.zoom - scene.overview.zoom) < 1e-6);
  assert.equal(progressAt(INTRO_S), 0);
  assert.equal(progressAt(INTRO_S + FOLLOW_S), 1);
});

test("exagera más el relieve cuando el recorrido es plano", () => {
  assert.ok(terrainExaggeration([5, 20]) > terrainExaggeration([100, 600]));
  assert.ok(terrainExaggeration(null) > 1);
});
