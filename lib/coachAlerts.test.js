import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCoachAlerts } from "./coachAlerts.js";

const athletes = [{ id: 85, name: "Julio" }, { id: 95, name: "Alfonso" }, { id: 96, name: "Leonee" }];

test("prioriza chats y avisos no-100, agrupa sin registrar y detecta sin plan", () => {
  const alerts = buildCoachAlerts({
    athletes,
    todayYmd: "2026-12-16",
    unreadByAthlete: { 95: 2 },
    weekWorkouts: [
      { id: 1, athlete_id: 85, scheduled_date: "2026-12-14", done: false, title: "Rodaje" },
      { id: 2, athlete_id: 85, scheduled_date: "2026-12-15", done: false, title: "6x1000" },
      { id: 3, athlete_id: 96, scheduled_date: "2026-12-15", done: true, rpe: 9, title: "Cuestas" },
      { id: 4, athlete_id: 96, scheduled_date: "2026-12-16", done: false, title: "Tempo", athlete_notes: "ok\n[No estoy al 100% · Nivel: 3] gemelo cargado" },
      { id: 5, athlete_id: 95, scheduled_date: "2026-12-17", done: false, title: "Futuro" },
    ],
    upcomingWorkouts: [{ athlete_id: 85 }, { athlete_id: 96 }],
  });
  assert.deepEqual(alerts.map((a) => a.kind), ["unread", "not100", "missed", "rpe", "noplan"]);
  const missed = alerts.find((a) => a.kind === "missed");
  assert.equal(missed.title, "2 entrenos sin registrar");
  assert.equal(alerts.find((a) => a.kind === "not100").detail, "Tempo · gemelo cargado");
  assert.equal(alerts.find((a) => a.kind === "noplan").athlete.name, "Alfonso");
});

test("ignora atletas que no son del coach y no evalúa sin-plan si no cargó", () => {
  const alerts = buildCoachAlerts({
    athletes,
    todayYmd: "2026-12-16",
    unreadByAthlete: { 999: 4 },
    weekWorkouts: [],
    upcomingLoaded: false,
  });
  assert.equal(alerts.length, 0);
});
