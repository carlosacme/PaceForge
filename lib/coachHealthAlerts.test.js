import { test } from "node:test";
import assert from "node:assert/strict";
import { watchSilenceFindings, watchSilenceAlert, athleteAcwr, loadFindings, loadAlert, addDaysYmd } from "./coachHealthAlerts.js";

const today = "2026-12-15";
const conn = new Set(["85", "95"]);

test("reloj callado: 2 entrenos pasados sin datos → alta, con último dato", () => {
  const history = [
    { athlete_id: 85, scheduled_date: "2026-12-10", type: "interval", actual_synced_at: "x", actual_distance_km: 12 },
    { athlete_id: 85, scheduled_date: "2026-12-12", type: "easy", done: false, title: "Rodaje" },
    { athlete_id: 85, scheduled_date: "2026-12-13", type: "long", done: true, title: "Largo" },
    { athlete_id: 85, scheduled_date: today, type: "interval", done: false },
  ];
  const f = watchSilenceFindings({ history, watchConnectedIds: conn, todayYmd: today });
  assert.equal(f.length, 1);
  assert.equal(f[0].severity, "high");
  assert.equal(f[0].count, 2);
  assert.equal(f[0].lastSyncYmd, "2026-12-10");
  assert.match(watchSilenceAlert(f[0]).detail, /10 dic/);
});

test("reloj callado: 1 solo sin datos y reloj activo ayer → no alerta; registrado sin reloj tampoco", () => {
  const history = [
    { athlete_id: 85, scheduled_date: "2026-12-14", type: "easy", actual_synced_at: "x", actual_distance_km: 8 },
    { athlete_id: 85, scheduled_date: "2026-12-13", type: "easy", done: false },
    { athlete_id: 95, scheduled_date: "2026-12-12", type: "easy", done: true, manual_distance_km: 8 },
    { athlete_id: 95, scheduled_date: "2026-12-13", type: "strength", done: false },
    { athlete_id: 99, scheduled_date: "2026-12-12", type: "easy", done: false },
  ];
  assert.deepEqual(watchSilenceFindings({ history, watchConnectedIds: conn, todayYmd: today }), []);
});

test("reloj callado: 1 sin datos y reloj sin datos hace 5 días → media", () => {
  const history = [
    { athlete_id: 95, scheduled_date: "2026-12-10", type: "easy", actual_synced_at: "x", actual_distance_km: 8 },
    { athlete_id: 95, scheduled_date: "2026-12-14", type: "easy", done: false },
  ];
  const f = watchSilenceFindings({ history, watchConnectedIds: conn, todayYmd: today });
  assert.equal(f[0].severity, "medium");
});

const weekly = (aid, kmPerWeek, acuteKm) => {
  const rows = [];
  for (let wk = 1; wk <= 4; wk++) rows.push({ athlete_id: aid, scheduled_date: addDaysYmd(today, -7 * wk - 2), type: "long", actual_distance_km: kmPerWeek });
  rows.push({ athlete_id: aid, scheduled_date: addDaysYmd(today, -1), type: "long", actual_distance_km: acuteKm });
  return rows;
};

test("ACWR: 30 km/sem y 50 esta semana → 1.7 (alta)", () => {
  const r = athleteAcwr(weekly(1, 30, 50), today);
  assert.ok(Math.abs(r.ratio - 50 / 30) < 1e-9);
  const f = loadFindings({ history: weekly(1, 30, 50), athletes: [{ id: 1 }], todayYmd: today });
  assert.equal(f[0].severity, "high");
  assert.equal(loadAlert(f[0]).title, "Carga subiendo rápido (1,7×)");
});

test("ACWR: óptimo no alerta; bajón fuerte → baja; poca historia → nada", () => {
  assert.deepEqual(loadFindings({ history: weekly(1, 30, 32), athletes: [{ id: 1 }], todayYmd: today }), []);
  // Bajón con plan normal (35 km planificados) → alerta baja.
  const planned = [...weekly(1, 40, 10), { athlete_id: 1, scheduled_date: addDaysYmd(today, -3), type: "long", total_km: 35 }];
  const low = loadFindings({ history: planned, athletes: [{ id: 1 }], todayYmd: today });
  assert.equal(low[0].severity, "low");
  // Semana de descanso planificada (sin plan) → sin alerta.
  assert.deepEqual(loadFindings({ history: weekly(1, 40, 10), athletes: [{ id: 1 }], todayYmd: today }), []);
  assert.match(loadAlert(low[0]).title, /muy baja/);
  assert.equal(athleteAcwr(weekly(1, 5, 20), today), null);
  assert.equal(athleteAcwr([{ athlete_id: 1, scheduled_date: addDaysYmd(today, -1), actual_distance_km: 20 }], today), null);
});
