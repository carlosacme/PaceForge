import { test } from "node:test";
import assert from "node:assert/strict";
import { workoutWatchSig, watchSyncStatus } from "./watchSync.js";

const base = { id: 1, scheduled_date: "2026-12-17", title: "6x1000", structure: [{ block_type: "Intervalo", distance_km: "1", target_pace: "4:18-4:12" }] };

test("la firma no depende del orden de claves ni de campos ajenos", () => {
  const reordered = { ...base, structure: [{ target_pace: "4:18-4:12", distance_km: "1", block_type: "Intervalo" }], done: false, rpe: 5 };
  assert.equal(workoutWatchSig(base), workoutWatchSig(reordered));
  assert.notEqual(workoutWatchSig(base), workoutWatchSig({ ...base, scheduled_date: "2026-12-18" }));
});

test("estados: pending, sent, stale y no aplica", () => {
  const today = "2026-12-16";
  assert.equal(watchSyncStatus(base, { todayYmd: today }), "pending");
  const sent = { ...base, watch_pushed_at: "x", watch_pushed_sig: workoutWatchSig(base) };
  assert.equal(watchSyncStatus(sent, { todayYmd: today }), "sent");
  assert.equal(watchSyncStatus({ ...sent, title: "otro" }, { todayYmd: today }), "stale");
  assert.equal(watchSyncStatus({ ...sent, done: true }, { todayYmd: today }), null);
  assert.equal(watchSyncStatus(base, { todayYmd: "2026-12-18" }), null);
  assert.equal(watchSyncStatus(base, { connected: false, todayYmd: today }), null);
});
