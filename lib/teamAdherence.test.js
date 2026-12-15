import test from "node:test";
import assert from "node:assert/strict";
import { athleteAdherence, coachWeeklyCopy } from "./teamAdherence.js";

const range = { fromYmd: "2026-11-16", toYmd: "2026-12-13" };

test("cumplimiento por atleta: hecho o con km reales; descanso no cuenta", () => {
  const rows = [
    { athlete_id: 85, scheduled_date: "2026-11-17", done: true },
    { athlete_id: 85, scheduled_date: "2026-11-21", done: false },
    { athlete_id: 85, scheduled_date: "2026-11-26", done: false, actual_distance_km: 9 },
    { athlete_id: 85, scheduled_date: "2026-11-27", type: "rest" },
    { athlete_id: 95, scheduled_date: "2026-11-18", done: false },
    { athlete_id: 95, scheduled_date: "2026-11-19", done: false },
    { athlete_id: 95, scheduled_date: "2026-11-10", done: true }, // fuera de rango
  ];
  const list = athleteAdherence(rows, range);
  assert.deepEqual(list.map((r) => [r.athleteId, r.done, r.total, r.pct]), [["95", 0, 2, 0], ["85", 2, 3, 67]]);
  const copy = coachWeeklyCopy(list, { 85: "Julio Santana", 95: "Alfonso Castro" });
  assert.equal(copy.body, "Equipo 40 % (2/5). Más bajo: Alfonso 0 %, Julio 67 %.");
});

test("todos bien: muestra al mejor", () => {
  const list = athleteAdherence([
    { athlete_id: 1, scheduled_date: "2026-12-01", done: true },
    { athlete_id: 2, scheduled_date: "2026-12-01", done: true },
    { athlete_id: 2, scheduled_date: "2026-12-02", done: true },
  ], range);
  assert.match(coachWeeklyCopy(list, new Map([["2", "Ana"], ["1", "Leo"]])).body, /Equipo 100 % \(3\/3\)\. Mejor: (Ana|Leo) 100 %\./);
  assert.equal(coachWeeklyCopy([], {}), null);
});
