import { test } from "node:test";
import assert from "node:assert/strict";
import { generatePlan, vdotFromRace, parseRaceTime } from "./planGenerator.js";

test("VDOT y tiempos", () => {
  assert.equal(vdotFromRace(5000, 21 * 60), 47);
  assert.equal(parseRaceTime("1:45:00"), 6300);
  assert.equal(parseRaceTime("21:00"), 1260);
  assert.equal(parseRaceTime("abc"), null);
});

test("5K en 21:00, 4 semanas x 4 días: 16 entrenos, termina en carrera el domingo", () => {
  const r = generatePlan({ distance: "5k", targetTime: "21:00", weeks: 4, daysPerWeek: 4, startDate: "2026-12-16" });
  assert.ok(r.ok, r.error);
  assert.equal(r.workouts.length, 16);
  assert.equal(r.workouts[0].scheduled_date, "2026-12-15"); // martes de esa semana
  const last = r.workouts[r.workouts.length - 1];
  assert.equal(last.type, "race");
  assert.equal(last.scheduled_date, "2027-01-10");
  assert.match(last.title, /CARRERA 5K en 21:00/);
  const race = last.structure.find((b) => b.distance_km === "5");
  assert.equal(race.target_pace, "4:14-4:10");
  for (const w of r.workouts) {
    assert.ok(w.total_km > 0 && w.duration_min > 0, w.title);
    assert.ok(w.duration_min <= 180, w.title);
  }
});

test("progresión: del VDOT actual al objetivo, nunca por encima", () => {
  const r = generatePlan({ distance: "10k", targetTime: "45:00", weeks: 10, daysPerWeek: 5, startDate: "2027-01-04", currentVdot: 42 });
  assert.ok(r.ok);
  const v = r.workouts.map((w) => w.generated_with_vdot);
  assert.equal(v[0], 42);
  assert.ok(v.every((x, i) => i === 0 || x >= v[i - 1]));
  assert.ok(Math.max(...v) <= r.targetVdot);
  assert.ok(r.workouts.some((w) => /descarga/.test(w.description)));
});

test("maratón exige 8+ semanas; datos inválidos se rechazan", () => {
  assert.equal(generatePlan({ distance: "42k", targetTime: "3:30:00", weeks: 6, daysPerWeek: 5, startDate: "2027-01-04" }).ok, false);
  assert.equal(generatePlan({ distance: "5k", targetTime: "9:00", weeks: 6, daysPerWeek: 4, startDate: "2027-01-04" }).ok, false);
  const m = generatePlan({ distance: "42k", targetTime: "3:30:00", weeks: 12, daysPerWeek: 5, startDate: "2027-01-04" });
  assert.ok(m.ok);
  assert.ok(Math.max(...m.workouts.map((w) => w.duration_min)) >= 150);
});

test("raceTimeForVdot es la inversa de vdotFromRace", async () => {
  const { raceTimeForVdot, formatRaceTime } = await import("./planGenerator.js");
  const t = raceTimeForVdot(5000, 47);
  assert.ok(Math.abs(t - 1260) <= 6, String(t));
  assert.equal(formatRaceTime(6300), "1:45:00");
  assert.equal(formatRaceTime(1260), "21:00");
});
