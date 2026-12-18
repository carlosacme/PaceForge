import test from "node:test";
import assert from "node:assert/strict";
import { pacesForVdot } from "./vdot.js";
import { zoneEdges, zoneForPace, paceSegments, kmMarks, kmSplits, decimateIndices } from "./routeMap.js";

test("zonas por ritmo con VDOT", () => {
  const p = pacesForVdot(45);
  const e = zoneEdges(45);
  assert.equal(zoneForPace(p.E[0] + 60, e), 0); // muy suave
  assert.equal(zoneForPace((p.E[0] + p.E[1]) / 2, e), 1);
  assert.equal(zoneForPace(p.M, e), 2);
  assert.equal(zoneForPace(p.T, e), 3);
  assert.equal(zoneForPace(p.I, e), 4);
  assert.equal(zoneForPace(p.R, e), 5);
});

// 2 km: el primero suave (6:00/km), el segundo a ritmo I del VDOT 45.
function track(vdot) {
  const I = pacesForVdot(vdot).I;
  const coords = [];
  const dist = [];
  const time = [];
  let t = 0;
  for (let m = 0; m <= 2000; m += 10) {
    coords.push([3.88 + m * 1e-5, -77.07]);
    dist.push(m);
    time.push(t);
    t += (m < 1000 ? 360 : I) / 100;
  }
  return { coords, dist, time };
}

test("tramos coloreados: suave/E y luego I, unidos por color", () => {
  const { coords, dist, time } = track(45);
  const segs = paceSegments(coords, dist, time, { vdot: 45 });
  assert.equal(segs.length, 2);
  assert.ok(segs[0].zone <= 1);
  assert.equal(segs[1].zone, 4);
  assert.equal(segs[0].positions.at(-1), segs[1].positions[0]);
});

test("sin VDOT usa su propio rango", () => {
  const { coords, dist, time } = track(45);
  const segs = paceSegments(coords, dist, time, {});
  assert.ok(segs[0].zone < segs[segs.length - 1].zone);
});

test("marcas y parciales por km", () => {
  const { coords, dist, time } = track(45);
  assert.deepEqual(kmMarks(coords, dist).map((k) => k.km), [1, 2]);
  const s = kmSplits(dist, time);
  assert.equal(s.length, 2);
  assert.equal(Math.round(s[0].paceS), 360);
  assert.equal(Math.round(s[1].paceS), Math.round(pacesForVdot(45).I));
});

test("decimación conserva extremos", () => {
  const idx = decimateIndices(10000, 1500);
  assert.equal(idx[0], 0);
  assert.equal(idx.at(-1), 9999);
  assert.ok(idx.length <= 1500);
  assert.equal(decimateIndices(5, 10).length, 5);
});

test("marcas de km que caen en el mismo sitio (pista) no se repiten", () => {
  const coords = []; const dist = [];
  for (let i = 0; i <= 3000; i += 10) {
    const a = ((i % 400) / 400) * 2 * Math.PI;
    coords.push([3.9 + Math.cos(a) * 0.0006, -77.07 + Math.sin(a) * 0.0004]);
    dist.push(i);
  }
  const m = kmMarks(coords, dist);
  assert.ok(m.length < 3, JSON.stringify(m.map((x) => x.km)));
  assert.equal(m[0].km, 1);
});
