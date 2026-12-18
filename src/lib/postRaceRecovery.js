/**
 * Recuperación después de una carrera (puro): vuelta gradual con días de
 * descanso y rodajes suaves cortos que crecen. Duración según la distancia:
 * maratón 14 días, media 8, 10K 5, 5K 3. Días sin entreno = descanso.
 */
import { raceMeters } from "../../lib/raceCheck.js";
import { pacesForVdot } from "./vdot.js";

export const RECOVERY_TAG = "post-carrera";

// minutos de rodaje suave por día (0 = descanso), empezando el día siguiente a la carrera
const TEMPLATES = {
  marathon: [0, 0, 0, 20, 0, 30, 30, 0, 40, 40, 0, 45, 40, 50],
  half: [0, 0, 25, 0, 35, 40, 0, 45],
  tenk: [0, 25, 35, 0, 40],
  fivek: [20, 30, 35],
};

export function templateFor(distance) {
  const m = raceMeters(distance);
  if (m == null) return TEMPLATES.tenk;
  if (m >= 30000) return TEMPLATES.marathon;
  if (m >= 15000) return TEMPLATES.half;
  if (m >= 8000) return TEMPLATES.tenk;
  return TEMPLATES.fivek;
}

const add = (ymd, n) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/**
 * @param {{race: {name, date, distance}, vdot?: number, athleteId, coachId, existing?: Array}} p
 * @returns {{days: Array<{date, minutes}>, rows: Array, replace: Array, from, to}}
 */
export function recoveryPlan({ race, vdot, athleteId, coachId, existing = [] }) {
  const tpl = templateFor(race.distance);
  const from = add(String(race.date).slice(0, 10), 1);
  const to = add(from, tpl.length - 1);
  const p = pacesForVdot(vdot || 40);
  const eSlow = p ? p.E[0] : 400;
  const eFast = p ? p.E[1] : 350;
  const eMid = (eSlow + eFast) / 2;
  const days = tpl.map((minutes, i) => ({ date: add(from, i), minutes }));
  const rows = days.filter((d) => d.minutes > 0).map((d) => ({
    athlete_id: athleteId,
    coach_id: coachId,
    scheduled_date: d.date,
    type: "recovery",
    title: `Rodaje suave · ${RECOVERY_TAG}`,
    description: `Recuperación después de ${race.name || "la carrera"}. Muy suave, conversando. Si algo duele, camina o descansa.`,
    duration_min: d.minutes,
    total_km: Math.round(((d.minutes * 60) / eMid) * 10) / 10,
    structure: [{ block_type: "Rodaje", target_zone: "E", description: `${d.minutes}' muy suave`, duration_min: String(d.minutes), target_pace: `${fmt(eSlow + 15)}-${fmt(eSlow)}` }],
    generated_with_vdot: Number(vdot) || null,
    done: false,
  }));
  const replace = (existing || []).filter((w) => {
    const d = String(w.scheduled_date).slice(0, 10);
    return !w.done && d >= from && d <= to && !String(w.title || "").includes(RECOVERY_TAG);
  });
  return { days, rows, replace, from, to };
}

/**
 * Carreras que terminaron hace 1–3 días y aún no tienen recuperación cargada.
 * @param {{races: Array, workouts: Array, todayYmd: string}} p
 */
export function racesNeedingRecovery({ races, workouts, todayYmd }) {
  return (races || []).filter((r) => {
    const d = String(r.date).slice(0, 10);
    const ago = Math.round((Date.parse(todayYmd) - Date.parse(d)) / 86400000);
    if (ago < 1 || ago > 3) return false;
    const after = add(d, 1);
    const end = add(d, 14);
    return !(workouts || []).some((w) => String(w.athlete_id) === String(r.athlete_id)
      && String(w.title || "").includes(RECOVERY_TAG)
      && String(w.scheduled_date).slice(0, 10) >= after && String(w.scheduled_date).slice(0, 10) <= end);
  });
}
