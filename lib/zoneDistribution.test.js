import test from "node:test";
import assert from "node:assert/strict";
import { splitZones, weeklyZoneDistribution } from "./zoneDistribution.js";

test("agrupa zonas: Z1+Z2 suave, Z3 media, Z4+ fuerte", () => {
  assert.deepEqual(splitZones([600, 1800, 300, 200, 100, 0, 0]), { low: 2400, mid: 300, high: 300, total: 3000 });
});

test("semanas y veredicto de las últimas 4", () => {
  const acts = [
    { type: "Run", start_date_local: "2026-12-15T06:00:00", icu_hr_zone_times: [300, 1500, 900, 300, 0] },
    { type: "Run", start_date_local: "2026-12-09T06:00:00", icu_hr_zone_times: [600, 1800, 900, 120, 0] },
    { type: "Ride", start_date_local: "2026-12-10T06:00:00", icu_hr_zone_times: [9999] },
    { type: "Run", start_date_local: "2026-10-01T06:00:00", icu_hr_zone_times: [9999] },
  ];
  const r = weeklyZoneDistribution(acts, { weeks: 8, todayYmd: "2026-12-18" });
  assert.equal(r.weeks.length, 8);
  assert.equal(r.weeks.at(-1).weekStart, "2026-12-14");
  assert.equal(r.weeks.at(-1).total, 3000);
  assert.equal(r.last4.midPct, 28);
  assert.match(r.verdict, /zona media \(28 %\)/);
});
