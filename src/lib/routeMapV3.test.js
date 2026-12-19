import test from "node:test";
import assert from "node:assert/strict";
import { gradeSeries, elevationGain, gradeSegments, hrSegments, kmRange, idxAtDistance, paceAround, smoothByDistance, GRADE_BANDS } from "./routeMap.js";
import { parseIcuStreams } from "../../lib/icuStreams.js";

// 3 km: 1 km plano, 1 km subiendo 5 %, 1 km bajando 5 %.
const N = 301;
const dist = Array.from({ length: N }, (_, i) => i * 10);
const alt = dist.map((d) => (d <= 1000 ? 100 : d <= 2000 ? 100 + (d - 1000) * 0.05 : 150 - (d - 2000) * 0.05));
const time = dist.map((d) => d * 0.3);
const coords = dist.map((d) => [3.88 + d * 1e-5, -77.07]);

test("pendiente y desnivel", () => {
  const g = gradeSeries(dist, alt);
  assert.ok(Math.abs(g[50]) < 0.5);
  assert.ok(Math.abs(g[150] - 5) < 0.5);
  assert.ok(Math.abs(g[250] + 5) < 0.5);
  const e = elevationGain(alt);
  assert.ok(Math.abs(e.up - 50) <= 3 && Math.abs(e.down - 50) <= 3);
  assert.equal(e.max, 150);
});

test("tramos por pendiente: plano, subida fuerte, bajada fuerte", () => {
  const segs = gradeSegments(coords, dist, alt);
  const labels = segs.map((s) => GRADE_BANDS[s.zone].label);
  assert.equal(labels[0], "Plano");
  assert.ok(labels.includes("Subida fuerte"));
  assert.ok(labels.includes("Bajada fuerte"));
  assert.equal(segs[segs.length - 1].toIdx, N - 1);
});

test("tramos por pulso con FC máx", () => {
  const hr = dist.map((d) => (d < 1500 ? 130 : 175));
  const segs = hrSegments(coords, dist, hr, 190);
  assert.equal(segs.length, 2);
  assert.ok(segs[1].zone > segs[0].zone);
});

test("km, índice por distancia y ritmo local", () => {
  assert.deepEqual(kmRange(dist, 2), { from: 99, to: 201 });
  assert.equal(idxAtDistance(dist, 1234), 123);
  assert.equal(Math.round(paceAround(dist, time, 150)), 300);
  assert.equal(smoothByDistance([1, 1, 4], [0, 10, 20], 100)[0], 2);
});

test("streams: altitud y pulso opcionales y alineados", () => {
  const raw = [
    { type: "latlng", data: [3.88, 3.881, 3.882, 3.883, 3.884], data2: [-77.07, -77.071, -77.072, -77.073, -77.074] },
    { type: "distance", data: [0, 10, 20, 30, 40] },
    { type: "time", data: [0, 2, 4, 6, 8] },
    { type: "altitude", data: [10, 11, 12.34, 13, 14] },
    { type: "heartrate", data: [120, 0, 140, 141, 142] },
  ];
  const r = parseIcuStreams(raw);
  assert.deepEqual(r.alt, [10, 11, 12.3, 13, 14]);
  assert.deepEqual(r.hr, [120, 120, 140, 141, 142]);
  const r2 = parseIcuStreams(raw.slice(0, 3));
  assert.equal(r2.alt, null);
  assert.equal(r2.hr, null);
});
