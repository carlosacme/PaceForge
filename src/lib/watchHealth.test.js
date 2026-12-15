import test from "node:test";
import assert from "node:assert/strict";
import {
  watchConnectionHealth, athleteWatchDownCopy, coachWatchDownCopy, athleteWatchMissPush,
  icuKeepalivePush, isKeepaliveDue,
} from "./watchHealth.js";

const today = "2026-12-15";

test("caso Alfonso: datos hasta el 14 nov y luego nada → down", () => {
  const w = [
    { scheduled_date: "2026-11-14", type: "easy", actual_distance_km: 5.2, intervals_activity_id: "i1" },
    { scheduled_date: "2026-11-24", type: "interval" },
    { scheduled_date: "2026-12-01", type: "interval" },
    { scheduled_date: "2026-12-06", type: "long" },
    { scheduled_date: "2026-12-15", type: "interval" },
  ];
  const h = watchConnectionHealth(w, today);
  assert.equal(h.status, "down");
  assert.equal(h.lastDataYmd, "2026-11-14");
  assert.equal(h.missed, 3);
  assert.match(athleteWatchDownCopy(h).body, /desde el 14 nov \(3 entrenos sin datos\)/);
  assert.match(coachWatchDownCopy(h).title, /14 nov/);
});

test("datos recientes, fuerza y registros a mano no cuentan como caída", () => {
  const w = [
    { scheduled_date: "2026-12-10", type: "easy", actual_synced_at: "x" },
    { scheduled_date: "2026-12-12", type: "strength" },
    { scheduled_date: "2026-12-13", type: "easy", manual_distance_km: 8 },
    { scheduled_date: "2026-12-14", type: "easy" },
  ];
  assert.equal(watchConnectionHealth(w, today).status, "ok");
});

test("sin entrenos pasados recientes → unknown", () => {
  assert.equal(watchConnectionHealth([{ scheduled_date: "2026-12-20", type: "easy" }], today).status, "unknown");
  assert.equal(watchConnectionHealth([], today).status, "unknown");
});

test("push al atleta y recordatorio mencionan intervals.icu", () => {
  assert.match(athleteWatchMissPush("Rodaje").body, /«Rodaje».*intervals\.icu/);
  assert.match(icuKeepalivePush().body, /90 días/);
});

test("recordatorio cada 60 días desde la conexión", () => {
  const now = Date.parse("2026-12-15T13:00:00Z");
  assert.equal(isKeepaliveDue({ connectedAtIso: "2026-12-01T00:00:00Z", nowMs: now }), false);
  assert.equal(isKeepaliveDue({ connectedAtIso: "2026-09-01T00:00:00Z", nowMs: now }), true);
  assert.equal(isKeepaliveDue({ connectedAtIso: "2026-09-01T00:00:00Z", lastReminderIso: "2026-11-01T00:00:00Z", nowMs: now }), false);
  assert.equal(isKeepaliveDue({ connectedAtIso: "2026-09-01T00:00:00Z", lastReminderIso: "2026-10-01T00:00:00Z", nowMs: now }), true);
});
