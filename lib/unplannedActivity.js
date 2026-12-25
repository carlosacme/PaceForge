/**
 * Carreras del reloj sin entreno programado ese día: se guardan aparte
 * (unplanned_activities) para que el coach sepa que el atleta corrió por su
 * cuenta, sin tocar el plan ni el cumplimiento.
 */
import { mapActivityToActual, activityDate, activityStartIso } from "./icuAutoComplete.js";

/** Fila para unplanned_activities a partir de la actividad de intervals.icu. */
export function unplannedRow(athleteId, act) {
  const a = mapActivityToActual(act);
  return {
    athlete_id: athleteId,
    activity_id: String(act.id),
    activity_date: activityDate(act),
    name: act.name ? String(act.name).slice(0, 120) : null,
    sport: act.type ? String(act.type).slice(0, 40) : null,
    distance_km: a.actual_distance_km,
    duration_min: a.actual_duration_min,
    avg_pace_s: a.actual_avg_pace_s,
    avg_hr: a.actual_avg_hr != null ? Math.round(a.actual_avg_hr) : null,
    max_hr: a.actual_max_hr != null ? Math.round(a.actual_max_hr) : null,
    elevation_m: a.actual_elevation_m,
    started_at: activityStartIso(act),
  };
}

const fmtPace = (s) => (s > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}/km` : null);

/** Texto del aviso al coach. */
export function unplannedPushCopy(athleteName, row) {
  const first = String(athleteName || "Tu atleta").trim().split(/\s+/)[0];
  const km = Number(row.distance_km) > 0 ? `${(Math.round(row.distance_km * 10) / 10).toLocaleString("es-CO")} km` : "una carrera";
  const extra = [row.duration_min ? `${row.duration_min} min` : null, fmtPace(row.avg_pace_s), row.avg_hr ? `FC ${row.avg_hr}` : null]
    .filter(Boolean).join(" · ");
  return {
    title: `🏃 ${first} corrió sin entreno programado`,
    body: `${km}${extra ? ` · ${extra}` : ""}. No había carrera planeada ese día.`,
  };
}
