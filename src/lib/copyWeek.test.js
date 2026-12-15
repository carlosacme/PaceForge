import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCopiedWeekRows, copyConflicts, workoutsOfWeek, daysBetween } from "./copyWeek.js";

const week = [
  { id: 2, scheduled_date: "2026-12-17", title: "Rodaje E 50 min", type: "easy", total_km: 9, duration_min: 50, generated_with_vdot: 47,
    structure: [{ block_type: "main", duration_min: 50, target_pace: "5:28-6:00", target_zone: "E" }] },
  { id: 1, scheduled_date: "2026-12-15", title: "6x1000m I Pace", type: "interval", total_km: 12.65, duration_min: 71, generated_with_vdot: 38.9, done: true, rpe: 8,
    structure: [
      { zone: "E", block_type: "Calentamiento", description: "WU", distance_km: "", target_pace: "6:58-6:21", target_zone: "E", duration_min: "15" },
      ...Array.from({ length: 6 }, () => [
        { zone: "I", block_type: "Intervalo", description: "1km", distance_km: "1", target_pace: "4:55-4:49", target_zone: "I", duration_min: "" },
        { block_type: "Recuperación", description: "Rec 6:30-7:05/km", distance_km: "0.4", target_pace: "6:30-7:05/km", duration_min: "" },
      ]).flat(),
      { zone: "E", block_type: "Enfriamiento", description: "CD", distance_km: "", target_pace: "6:58-6:21", target_zone: "E", duration_min: "10" },
    ] },
  { id: 9, scheduled_date: "2026-12-22", title: "Otra semana" },
];

test("workoutsOfWeek filtra lunes-domingo y ordena", () => {
  assert.deepEqual(workoutsOfWeek(week, "2026-12-14").map((w) => w.id), [1, 2]);
});

test("daysBetween", () => {
  assert.equal(daysBetween("2026-12-14", "2026-12-21"), 7);
  assert.equal(daysBetween("2026-12-28", "2027-01-04"), 7);
});

test("copia con ritmos al VDOT del destino y sin datos de ejecución", () => {
  const src = workoutsOfWeek(week, "2026-12-14");
  const rows = buildCopiedWeekRows({ sourceWorkouts: src, sourceVdot: 40, targets: [{ athlete: { id: 96 }, vdot: 47 }], dayOffset: 7, coachId: "c1" });
  assert.equal(rows.length, 2);
  const iv = rows[0];
  assert.equal(iv.athlete_id, 96);
  assert.equal(iv.scheduled_date, "2026-12-22");
  assert.equal(iv.done, false);
  assert.equal(iv.rpe, undefined);
  assert.equal(iv.generated_with_vdot, 47);
  const rep = iv.structure.find((b) => b.target_zone === "I");
  // de VDOT 38.9 a 47 el I pasa de ~4:52 a ~4:10
  const secs = String(rep.target_pace).match(/(\d+):(\d+)/g).map((t) => { const [m, x] = t.split(":").map(Number); return m * 60 + x; });
  assert.ok(Math.max(...secs) < 270, rep.target_pace);
  // la distancia no cambia (12.65 = 15 min + 6x1.4 km + 10 min a ritmo E del destino)
  assert.ok(iv.total_km > 11.5 && iv.total_km < 13.5, String(iv.total_km));
  assert.ok(iv.duration_min < 71, String(iv.duration_min));
});

test("sin VDOT del destino deja los ritmos como estaban", () => {
  const src = workoutsOfWeek(week, "2026-12-14");
  const rows = buildCopiedWeekRows({ sourceWorkouts: src, sourceVdot: 47, targets: [{ athlete: { id: 5 }, vdot: null }], coachId: "c1" });
  assert.deepEqual(rows[0].structure, src[0].structure);
  assert.equal(rows[0].total_km, 12.65);
});

test("copyConflicts cuenta días ocupados por atleta", () => {
  const rows = [{ athlete_id: 5, scheduled_date: "2026-12-22" }, { athlete_id: 5, scheduled_date: "2026-12-24" }, { athlete_id: 6, scheduled_date: "2026-12-22" }];
  assert.deepEqual(copyConflicts(rows, [{ athlete_id: 5, scheduled_date: "2026-12-22" }]), { 5: 1 });
});
