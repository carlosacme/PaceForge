import test from "node:test";
import assert from "node:assert/strict";
import { parseIcuStreams } from "./icuStreams.js";

test("array de streams: alinea latlng con distancia y tiempo y filtra (0,0)", () => {
  const raw = [
    { type: "latlng", data: [3.88, 0, 3.881, 3.882], data2: [-77.07, 0, -77.071, -77.072] },
    { type: "distance", data: [0, 5, 10, 20] },
    { type: "time", data: [0, 1, 2, 4] },
  ];
  const r = parseIcuStreams(raw);
  assert.deepEqual(r.coords, [[3.88, -77.07], [3.881, -77.071], [3.882, -77.072]]);
  assert.deepEqual(r.dist, [0, 10, 20]);
  assert.deepEqual(r.time, [0, 2, 4]);
});

test("solo latlng (formato viejo) y decimación", () => {
  const n = 5000;
  const raw = { latlng: { data: Array.from({ length: n }, (_, i) => [3.88 + i * 1e-6, -77.07]) } };
  const r = parseIcuStreams(raw, { maxPoints: 1000 });
  assert.ok(r.coords.length <= 1000);
  assert.equal(r.dist, null);
  assert.equal(r.time, null);
});
