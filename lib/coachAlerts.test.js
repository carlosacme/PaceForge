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

test("reloj: editado tras enviarse (alta) y mañana sin enviar (media), solo si conectado", async () => {
  const { workoutWatchSig } = await import("../src/lib/watchSync.js");
  const sent = { id: 10, athlete_id: 85, scheduled_date: "2026-12-17", title: "6x1000", structure: [{ block_type: "Intervalo", distance_km: "1" }] };
  sent.watch_pushed_at = "2026-12-15T00:40:00Z";
  sent.watch_pushed_sig = workoutWatchSig(sent);
  const edited = { ...sent, id: 11, title: "6x1000 (editado)" };
  const unsent = { id: 12, athlete_id: 96, scheduled_date: "2026-12-17", title: "Tempo" };
  const later = { id: 13, athlete_id: 96, scheduled_date: "2026-12-20", title: "Largo" };
  const alerts = buildCoachAlerts({
    athletes, todayYmd: "2026-12-16",
    upcomingWorkouts: [sent, edited, unsent, later, { id: 14, athlete_id: 95, scheduled_date: "2026-12-17", title: "X" }],
    watchConnectedIds: new Set(["85", "96"]),
  });
  const w = alerts.filter((a) => a.kind === "watch");
  assert.equal(w.length, 2);
  assert.equal(w[0].severity, "high");
  assert.equal(w[0].detail, "6x1000 (editado)");
  assert.equal(w[1].athlete.name, "Leonee");
  assert.equal(w[1].detail, "Tempo");
});

test("duplicados: mismo entreno dos veces el mismo día (ignora prefijo S09 Mar -)", () => {
  const alerts = buildCoachAlerts({
    athletes, todayYmd: "2026-12-14",
    upcomingWorkouts: [
      { id: 1345, athlete_id: 95, scheduled_date: "2026-12-15", title: "6x1000m I Pace" },
      { id: 1354, athlete_id: 95, scheduled_date: "2026-12-15", title: "S09 Mar - 6x1000m I Pace" },
      { id: 1353, athlete_id: 85, scheduled_date: "2026-12-15", title: "6x1000m I Pace" },
      { id: 9, athlete_id: 96, scheduled_date: "2026-12-15", title: "Rodaje" },
    ],
  });
  const d = alerts.filter((a) => a.kind === "dup");
  assert.equal(d.length, 1);
  assert.equal(d[0].athlete.name, "Alfonso");
  assert.match(d[0].title, /2 veces el mismo entreno el 2026-12-15/);
});

test("reloj callado reemplaza «sin registrar» del mismo atleta; carga alta aparece", async () => {
  const { buildCoachAlerts } = await import("./coachAlerts.js");
  const today = "2026-12-15";
  const athletes = [{ id: 85, name: "Julio" }, { id: 1, name: "Ana" }];
  const weekWorkouts = [{ id: 1, athlete_id: 85, scheduled_date: "2026-12-14", done: false, title: "Rodaje" }];
  const history = [
    { athlete_id: 85, scheduled_date: "2026-12-13", type: "easy", done: false, title: "Largo" },
    { athlete_id: 85, scheduled_date: "2026-12-14", type: "easy", done: false, title: "Rodaje" },
    ...[1, 2, 3, 4].map((wk) => ({ athlete_id: 1, scheduled_date: new Date(Date.UTC(2026, 11, 15 - 7 * wk - 2)).toISOString().slice(0, 10), type: "long", actual_distance_km: 30 })),
    { athlete_id: 1, scheduled_date: "2026-12-14", type: "long", actual_distance_km: 52 },
  ];
  const alerts = buildCoachAlerts({ athletes, weekWorkouts, history, todayYmd: today, upcomingLoaded: false, watchConnectedIds: new Set(["85"]) });
  const kinds = alerts.map((a) => `${a.athlete.name}:${a.kind}:${a.severity}`);
  assert.ok(kinds.includes("Julio:nosync:high"), kinds.join(","));
  assert.ok(!kinds.includes("Julio:missed:medium"));
  assert.ok(kinds.includes("Ana:load:high"), kinds.join(","));
});

test("disposición baja con calidad hoy → alerta alta; amarilla sin calidad no alerta", async () => {
  const { buildCoachAlerts } = await import("./coachAlerts.js");
  const today = "2026-12-18";
  const athletes = [{ id: 85, name: "Julio" }, { id: 1, name: "Ana" }];
  const weekWorkouts = [
    { id: 1, athlete_id: 85, scheduled_date: today, type: "interval", done: false, title: "6x1000" },
    { id: 2, athlete_id: 1, scheduled_date: today, type: "easy", done: false, title: "Rodaje" },
  ];
  const readinessById = {
    85: { status: "red", flags: ["VFC 20 % bajo su promedio", "Pulso en reposo +7 lpm"] },
    1: { status: "yellow", flags: ["Durmió 5 h 10 min"] },
  };
  const alerts = buildCoachAlerts({ athletes, weekWorkouts, todayYmd: today, upcomingLoaded: false, readinessById });
  const ready = alerts.filter((a) => a.kind === "ready");
  assert.equal(ready.length, 1);
  assert.equal(ready[0].severity, "high");
  assert.match(ready[0].detail, /rodaje suave/);
});
