/**
 * "Aliviar semana": baja el volumen fácil (zona E) de los entrenos pendientes
 * de un rango, sin tocar las series ni los ritmos de calidad. Puro.
 *
 *  - Calentamientos, enfriamientos y bloques en zona E: duración/distancia × factor.
 *  - Recuperaciones entre series, series (T, I, R, M…) y strides: intactos.
 *  - Mínimo 5 min / 1 km por bloque E (no se deja un calentamiento de 2 min).
 */
import { getWorkoutDetailGroups } from "./intervals.js";
import { computeWorkoutTotals } from "./workoutTotals.js";

const EASY_BLOCK = /calentamiento|enfriamiento|warm|cool|rodaje|easy/i;
const RECOVERY_BLOCK = /recuperaci|rec\b|descanso|rest/i;

export function isEasyStep(step) {
  const zone = String(step?.target_zone || step?.zone || "").toUpperCase();
  const block = String(step?.block_type || step?.phase || "");
  if (RECOVERY_BLOCK.test(block)) return false;
  if (zone) return zone === "E";
  return EASY_BLOCK.test(block);
}

const num = (v) => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Paso E escalado (strings como en la BD). */
export function scaleEasyStep(step, factor) {
  const out = { ...step };
  const min = num(step.duration_min) ?? num(step.duration);
  const km = num(step.distance_km);
  if (min != null) {
    const next = String(Math.max(5, Math.round(min * factor)));
    if (step.duration_min != null && step.duration_min !== "") out.duration_min = next;
    if (step.duration != null && step.duration !== "") out.duration = next;
    if (out.duration_min == null && out.duration == null) out.duration_min = next;
    // "75' E pace" → "60' E pace"
    if (typeof out.description === "string") out.description = out.description.replace(new RegExp(`^${min}'`), `${next}'`);
  } else if (km != null) {
    out.distance_km = String(Math.max(1, Math.round(km * factor * 10) / 10));
    if (typeof out.description === "string") out.description = out.description.replace(new RegExp(`^${km}\\s?km`, "i"), `${out.distance_km} km`);
  }
  return out;
}

function totalsOf(w, structure, vdot) {
  const t = computeWorkoutTotals(getWorkoutDetailGroups({ title: w.title, structure }, vdot || 42.5).groups);
  return {
    km: t.totalKm != null ? Math.round(t.totalKm * 10) / 10 : (Number(w.total_km) || 0),
    min: t.totalSecs != null ? Math.round(t.totalSecs / 60) : (Number(w.duration_min) || 0),
  };
}

/**
 * @param {{workouts: Array, factor?: number, vdot?: number}} p entrenos pendientes del rango
 * @returns {{changes: Array<{id, title, scheduled_date, beforeKm, afterKm, structure, total_km, duration_min}>, beforeKm, afterKm, pct}}
 */
export function planLightenWeek({ workouts, factor = 0.8, vdot }) {
  const changes = [];
  let beforeKm = 0;
  let afterKm = 0;
  for (const w of workouts || []) {
    const structure = Array.isArray(w.structure) ? w.structure : [];
    const before = Number(w.total_km) || 0;
    beforeKm += before;
    if (w.done || !structure.length) {
      afterKm += before;
      continue;
    }
    let touched = false;
    const next = structure.map((s) => {
      if (!isEasyStep(s)) return s;
      const scaled = scaleEasyStep(s, factor);
      if (scaled.duration_min !== s.duration_min || scaled.duration !== s.duration || scaled.distance_km !== s.distance_km) touched = true;
      return scaled;
    });
    if (!touched) {
      afterKm += before;
      continue;
    }
    // Totales por diferencia: lo guardado en la fila puede no cuadrar con los
    // pasos, así que se resta solo lo que cambió.
    const t0 = totalsOf(w, structure, vdot);
    const t = totalsOf(w, next, vdot);
    const after = Math.max(0, (before || t0.km) - Math.max(0, t0.km - t.km));
    const afterMin = Math.max(0, (Number(w.duration_min) || t0.min) - Math.max(0, t0.min - t.min));
    afterKm += after;
    changes.push({
      id: w.id,
      title: w.title,
      type: w.type,
      scheduled_date: String(w.scheduled_date).slice(0, 10),
      beforeKm: Math.round(before * 10) / 10,
      afterKm: Math.round(after * 10) / 10,
      structure: next,
      total_km: Math.round(after * 10) / 10,
      duration_min: Math.round(afterMin),
    });
  }
  const pct = beforeKm > 0 ? Math.round((1 - afterKm / beforeKm) * 100) : 0;
  return { changes, beforeKm: Math.round(beforeKm * 10) / 10, afterKm: Math.round(afterKm * 10) / 10, pct };
}
