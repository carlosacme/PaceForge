import test from "node:test";
import assert from "node:assert/strict";
import { personalBestsFor, personalBestPushCopy } from "./personalBests.js";

const hist = [
  { id: 1, scheduled_date: "2026-11-17", type: "easy", actual_distance_km: 11.19, actual_avg_pace_s: 330 },
  { id: 2, scheduled_date: "2026-11-18", type: "interval", actual_distance_km: 7.43, actual_avg_pace_s: 320 },
  { id: 3, scheduled_date: "2026-11-19", type: "tempo", actual_distance_km: 9.41, actual_avg_pace_s: 315 },
  { id: 4, scheduled_date: "2026-11-29", type: "long", actual_distance_km: 16.15, actual_avg_pace_s: 340 },
  { id: 5, scheduled_date: "2026-12-05", type: "tempo", actual_distance_km: 14.56, actual_avg_pace_s: 318 },
  { id: 6, scheduled_date: "2026-12-06", type: "long", actual_distance_km: 16.89, actual_avg_pace_s: 335 },
  { id: 7, scheduled_date: "2026-12-07", type: "strength", actual_distance_km: 30 },
];

test("récord de distancia", () => {
  const w = { id: 9, scheduled_date: "2026-12-20", type: "long", actual_distance_km: 21.3, actual_avg_pace_s: 345 };
  const pbs = personalBestsFor(w, [...hist, w]);
  assert.deepEqual(pbs, [{ kind: "distance", value: 21.3, previous: 16.9 }]);
  const c = personalBestPushCopy(pbs, "Julio Santana");
  assert.equal(c.coach.title, "🏆 Julio: nueva mejor marca");
  assert.match(c.athlete.body, /Tu entreno más largo: 21,3 km \(antes: 16,9 km\)/);
});

test("ritmo más rápido en 10 km o más (y no repite el de 5 km)", () => {
  const w = { id: 9, scheduled_date: "2026-12-20", type: "tempo", actual_distance_km: 12.57, actual_avg_pace_s: 310 };
  const pbs = personalBestsFor(w, hist);
  assert.deepEqual(pbs, [{ kind: "pace10", value: 310, previous: 318 }]);
  assert.match(personalBestPushCopy(pbs, "Julio").athlete.body, /5:10\/km \(antes: 5:18\/km\)/);
});

test("sin historia suficiente, sin datos o GPS loco: nada", () => {
  const w = { id: 9, scheduled_date: "2026-12-20", type: "long", actual_distance_km: 25, actual_avg_pace_s: 300 };
  assert.deepEqual(personalBestsFor(w, hist.slice(0, 3)), []);
  assert.deepEqual(personalBestsFor({ id: 9, scheduled_date: "2026-12-20", type: "easy" }, hist), []);
  const gps = { id: 9, scheduled_date: "2026-12-20", type: "easy", actual_distance_km: 6, actual_avg_pace_s: 100 };
  assert.deepEqual(personalBestsFor(gps, hist), []);
});

test("la app celebra una sola vez la marca reciente", async () => {
  const { claimRecentPersonalBest } = await import("./personalBests.js");
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const w = { id: 9, scheduled_date: "2026-12-14", type: "long", actual_distance_km: 21.3, actual_avg_pace_s: 345 };
  const first = claimRecentPersonalBest([...hist, w], "2026-12-15", storage);
  assert.equal(first.workout.id, 9);
  assert.equal(claimRecentPersonalBest([...hist, w], "2026-12-15", storage), null);
  assert.equal(claimRecentPersonalBest([...hist, w], "2026-12-20", { getItem: () => null, setItem() {} }), null);
});
