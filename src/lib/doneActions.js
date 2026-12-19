/**
 * Qué acciones de «hecho» ve el atleta en un entreno.
 *
 * Con reloj conectado (intervals.icu) el entreno se marca solo cuando la
 * actividad llega: no se ofrece «Marcar hecho» (marcarlo antes avisaba al coach
 * sin datos). En su lugar: «Sincronizar reloj», «¿Cómo te sentiste?» cuando ya
 * está hecho, y «Registrar sin reloj» solo para días pasados (corrió sin reloj).
 *
 * Sin reloj (o mientras se sabe): el flujo de siempre.
 */
import { isRunWorkout } from "./intervals.js";

export function doneActions({ watchConnected, workout, todayYmd }) {
  const w = workout || {};
  const day = String(w.scheduled_date || "").slice(0, 10);
  const isPastOrToday = day && day <= todayYmd;
  const hasWatchData = Boolean(w.actual_synced_at || w.intervals_activity_id || Number(w.actual_distance_km) > 0);
  const none = { markDone: false, unmark: false, sync: false, rate: false, manualLog: false };

  // Fuerza/ejercicios en casa (sin bloque con ritmo): el reloj no los registra
  // como carrera, así que se marcan a mano también con reloj conectado.
  if (watchConnected !== true || !isRunWorkout(w)) {
    return { ...none, markDone: !w.done, unmark: Boolean(w.done) };
  }
  if (w.done) {
    return { ...none, rate: w.rpe == null, unmark: !hasWatchData };
  }
  if (!isPastOrToday) return none;
  return { ...none, sync: true, manualLog: day < todayYmd };
}
