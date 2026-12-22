import test from "node:test";
import assert from "node:assert/strict";
import { hideEnds, lineFractions, gradientUpTo, cameraAt, overviewFor, progressAt, terrainExaggeration, INTRO_S, FOLLOW_S, VIDEO_3D_SECONDS } from "./routeVideo3d.js";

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

const metros = ([a, b], [c, d]) => Math.hypot((a - c) * 111320, (b - d) * 111320 * Math.cos((a * Math.PI) / 180));
const segs = [{ fromIdx: 0, toIdx: 50, color: "#111" }, { fromIdx: 50, toIdx: 100, color: "#222" }];

test("oculta 200 m de salida y llegada sin tocar el original ni los datos", () => {
  const input = { coords, dist, time, segments: segs };
  const out = hideEnds(input);
  assert.equal(out.short, false);
  assert.ok(metros(coords[0], out.coords[0]) >= 200);
  assert.ok(metros(coords.at(-1), out.coords.at(-1)) >= 200);
  assert.equal(out.coords.length, out.dist.length);
  assert.equal(out.timeOffsetS, out.time[0] - time[0]);
  assert.ok(out.dist[0] > 0);
  assert.equal(out.segments[0].fromIdx, 0);
  assert.equal(out.segments.at(-1).toIdx, out.coords.length - 1);
  assert.equal(input.coords.length, 101);
});

test("ida y vuelta: tampoco se ve la casa por el otro extremo", () => {
  const ida = coords.slice(0, 60);
  const ruta = [...ida, ...[...ida].reverse()];
  const out = hideEnds({ coords: ruta, dist: null, time: null, segments: [] });
  assert.ok(out.coords.every((c) => metros(c, ruta[0]) >= 199));
});

test("en pista avisa que el circuito es corto", () => {
  const pista = Array.from({ length: 300 }, (_, i) => [4 + 0.0006 * Math.sin(i / 8), -74 + 0.0006 * Math.cos(i / 8)]);
  const out = hideEnds({ coords: pista, dist: null, time: null, segments: [] });
  assert.equal(out.short, true);
  assert.ok(out.coords.length > 2 && out.coords.length < 300);
});
