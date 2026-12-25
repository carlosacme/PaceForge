import test from "node:test";
import assert from "node:assert/strict";
import { unplannedRow, unplannedPushCopy } from "./unplannedActivity.js";

const run = {
  id: "i227805386", type: "Run", name: "Carrera de tarde", distance: 6020, moving_time: 2040,
  average_speed: 2.976, average_heartrate: 115.4, max_heartrate: 141, total_elevation_gain: 12.4,
  start_date_local: "2026-12-25T16:19:46",
};

test("fila de carrera sin programar", () => {
  const r = unplannedRow(96, run);
  assert.equal(r.athlete_id, 96);
  assert.equal(r.activity_id, "i227805386");
  assert.equal(r.activity_date, "2026-12-25");
  assert.equal(r.distance_km, 6.02);
  assert.equal(r.duration_min, 34);
  assert.equal(r.avg_pace_s, 336);
  assert.equal(r.avg_hr, 115);
  assert.equal(r.sport, "Run");
});

test("texto del aviso al coach", () => {
  const c = unplannedPushCopy("Leonee Padilla Herrera", unplannedRow(96, run));
  assert.equal(c.title, "🏃 Leonee corrió sin entreno programado");
  assert.match(c.body, /^6 km · 34 min · 5:36\/km · FC 115\./);
});

test("ingesta: carrera sin entreno de carrera se guarda aparte; caminata no", async () => {
  const { completeFromNormalizedActivity } = await import("./icuAutoComplete.js");
  const saved = [];
  const deps = {
    athleteId: 96,
    fetchDup: async () => null,
    fetchPending: async () => null,
    patchWorkout: async () => { throw new Error("no debe marcar"); },
    saveUnplanned: async (a) => { saved.push(a.id); return { saved: true }; },
  };
  const r = await completeFromNormalizedActivity({ ...deps, activity: run });
  assert.equal(r.unplanned, true);
  assert.deepEqual(saved, ["i227805386"]);
  const w = await completeFromNormalizedActivity({ ...deps, activity: { ...run, id: "i2", type: "Walk" } });
  assert.equal(w.unplanned, false);
  assert.deepEqual(saved, ["i227805386"]);
});
