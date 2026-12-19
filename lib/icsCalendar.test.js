import test from "node:test";
import assert from "node:assert/strict";
import { buildIcs, icsToken, verifyIcsToken, foldLine } from "./icsCalendar.js";

test("token firmado: válido para su atleta, inválido si se altera", () => {
  const t = icsToken(85, "s3cr3t");
  assert.equal(verifyIcsToken(t, "s3cr3t"), "85");
  assert.equal(verifyIcsToken(t.replace(/^85/, "86"), "s3cr3t"), null);
  assert.equal(verifyIcsToken(t, "otro"), null);
  assert.equal(verifyIcsToken("85.abc", "s3cr3t"), null);
  assert.equal(verifyIcsToken("", "s3cr3t"), null);
});

test("ics: eventos de día completo con pasos y líneas plegadas", () => {
  const ics = buildIcs([
    { id: 1, scheduled_date: "2026-12-20", title: "Series 6×1000", total_km: 11.4, duration_min: 62, done: false,
      structure: [
        { block_type: "Calentamiento", duration_min: "15", target_pace: "6:10-5:50" },
        { block_type: "Intervalo", distance_km: "1", target_pace: "4:20" },
        { block_type: "Recuperación", duration_min: "2" },
        { block_type: "Intervalo", distance_km: "1", target_pace: "4:20" },
        { block_type: "Recuperación", duration_min: "2" },
        { block_type: "Enfriamiento", duration_min: "10", target_pace: "6:10-5:50" },
      ] },
    { id: 2, scheduled_date: "2026-12-31", title: "Rodaje, suave; fin de año", done: true },
  ], { athleteName: "Julio", now: new Date("2026-12-19T12:00:00Z") });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.match(ics, /DTSTART;VALUE=DATE:20261220\r\nDTEND;VALUE=DATE:20261221/);
  assert.match(ics, /DTEND;VALUE=DATE:20270101/);
  assert.match(ics, /UID:raf-workout-1@runningapexflow.com/);
  assert.match(ics, /SUMMARY:✓ Rodaje\\, suave\\; fin de año/);
  const unfolded = ics.replace(/\r\n /g, "");
  assert.match(unfolded, /2× \(Intervalo 1 km @ 4:23-4:17\/km \+ Recuperación 2 min\)/);
  for (const line of ics.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75, line);
});

test("plegado no parte caracteres", () => {
  const f = foldLine("DESCRIPTION:" + "ñ".repeat(80));
  assert.equal(f.replace(/\r\n /g, ""), "DESCRIPTION:" + "ñ".repeat(80));
});
