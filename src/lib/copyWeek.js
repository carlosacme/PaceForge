/**
 * Copiar una semana de entrenos de un atleta a otros. Los ritmos se pasan del
 * VDOT con que se generaron (o el del atleta de origen) al VDOT actual de cada
 * destino, y los totales se recalculan desde los pasos ya ajustados.
 */
import { rescaleStructureToVdot, enrichStructureWithPaces } from "./enrichPace.js";
import { getWorkoutDetailGroups } from "./intervals.js";
import { computeWorkoutTotals } from "./workoutTotals.js";
import { addDaysYmd } from "./calendarDates.js";

const ymdUtc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));

/** Días entre dos fechas YYYY-MM-DD (b - a). */
export function daysBetween(a, b) {
  return Math.round((ymdUtc(b) - ymdUtc(a)) / 86400000);
}

/** Entrenos de la semana [mondayYmd, +6] ordenados por fecha. */
export function workoutsOfWeek(workouts, mondayYmd) {
  const end = addDaysYmd(mondayYmd, 6);
  return (Array.isArray(workouts) ? workouts : [])
    .filter((w) => {
      const d = String(w?.scheduled_date || "").slice(0, 10);
      return d >= mondayYmd && d <= end;
    })
    .sort((a, b) => String(a.scheduled_date).localeCompare(String(b.scheduled_date)) || String(a.id).localeCompare(String(b.id)));
}

/**
 * Filas listas para insertar.
 * targets: [{ athlete: { id, fc_max }, vdot }]  (vdot null -> ritmos tal cual)
 */
export function buildCopiedWeekRows({ sourceWorkouts, sourceVdot, targets, dayOffset = 0, coachId, adjustPaces = true }) {
  const rows = [];
  for (const { athlete, vdot } of targets || []) {
    if (!athlete?.id) continue;
    for (const w of sourceWorkouts || []) {
      const raw = Array.isArray(w.structure) ? w.structure : [];
      const fromVdot = Number(w.generated_with_vdot) || Number(sourceVdot) || null;
      const toVdot = Number(vdot) || null;
      const rescale = adjustPaces && toVdot && fromVdot && raw.length;
      const structure = rescale ? enrichStructureWithPaces(rescaleStructureToVdot(raw, toVdot, fromVdot), toVdot, athlete.fc_max) : raw;
      let totalKm = Number(w.total_km) || 0;
      let durationMin = Number(w.duration_min) || 0;
      if (rescale) {
        const t = computeWorkoutTotals(getWorkoutDetailGroups({ title: w.title, structure }, toVdot).groups);
        if (t.complete && t.totalKm) totalKm = Math.round(t.totalKm * 10) / 10;
        if (t.complete && t.totalSecs) durationMin = Math.round(t.totalSecs / 60);
      }
      rows.push({
        athlete_id: athlete.id,
        coach_id: coachId,
        title: w.title,
        type: w.type,
        total_km: totalKm,
        duration_min: durationMin,
        description: w.description || "",
        structure,
        generated_with_vdot: rescale ? toVdot : (Number(w.generated_with_vdot) || null),
        library_id: w.library_id ?? null,
        done: false,
        scheduled_date: addDaysYmd(String(w.scheduled_date).slice(0, 10), dayOffset),
      });
    }
  }
  return rows;
}

/** Por atleta destino: cuántos días de la copia ya tienen un entreno. */
export function copyConflicts(rows, existing) {
  const taken = new Set((existing || []).map((w) => `${w.athlete_id}|${String(w.scheduled_date).slice(0, 10)}`));
  const out = {};
  for (const r of rows) {
    if (taken.has(`${r.athlete_id}|${r.scheduled_date}`)) out[r.athlete_id] = (out[r.athlete_id] || 0) + 1;
  }
  return out;
}
