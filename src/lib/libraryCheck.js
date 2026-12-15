/**
 * src/lib/libraryCheck.js
 * -----------------------------------------------------------
 * Revisión de plantillas de la biblioteca: compara los totales
 * guardados (total_km, duration_min) con lo que suman los pasos,
 * y señala estructuras sospechosas. Puro, para node --test.
 *
 * Los ritmos de la biblioteca están calibrados a PLAN_CALIBRATION_VDOT
 * (47.2); el VDOT solo importa para pasos sin ritmo numérico.
 * -----------------------------------------------------------
 */
import { getWorkoutDetailGroups } from "./intervals.js";
import { computeWorkoutTotals } from "./workoutTotals.js";

const DEFAULT_VDOT = 47.2;

const round1 = (n) => Math.round(n * 10) / 10;

/**
 * @returns {{ computedKm: number|null, computedMin: number|null, issues: Array<{code:string,text:string}>, fix: object|null }}
 *   fix: { total_km, duration_min } a guardar si hay descuadre de totales.
 */
export function checkLibraryWorkout(row, vdot = DEFAULT_VDOT) {
  const { hasStructure, groups } = getWorkoutDetailGroups(row || {}, vdot);
  const issues = [];
  if (!hasStructure) return { computedKm: null, computedMin: null, issues, fix: null };

  const t = computeWorkoutTotals(groups);
  const computedKm = t.totalKm ? round1(t.totalKm) : null;
  const computedMin = t.totalSecs ? Math.round(t.totalSecs / 60) : null;
  const storedKm = Number(row?.total_km) || 0;
  const storedMin = Number(row?.duration_min) || 0;
  const fix = {};

  if (t.complete && computedMin) {
    const diff = Math.abs(storedMin - computedMin);
    if (!storedMin) {
      issues.push({ code: "duration", text: `Sin duración guardada; los pasos suman ${computedMin} min.` });
      fix.duration_min = computedMin;
    } else if (diff > Math.max(3, computedMin * 0.05)) {
      issues.push({ code: "duration", text: `Dice ${storedMin} min, pero los pasos suman ${computedMin} min.` });
      fix.duration_min = computedMin;
    }
  }
  if (t.complete && computedKm) {
    const diff = Math.abs(storedKm - computedKm);
    if (!storedKm) {
      issues.push({ code: "distance", text: `Sin distancia guardada; los pasos suman ${computedKm} km.` });
      fix.total_km = computedKm;
    } else if (diff > Math.max(0.5, computedKm * 0.1)) {
      issues.push({ code: "distance", text: `Dice ${storedKm} km, pero los pasos suman ${computedKm} km.` });
      fix.total_km = computedKm;
    }
  }

  // Strides: aceleraciones cortas (15-30 s). Cargarlas como bloques de 1 min o
  // más a ritmo I/R las convierte en series de verdad en el reloj.
  const looksLikeStrides = /stride|progresiv|aceleraci/i.test(String(row?.title || ""));
  if (looksLikeStrides) {
    const longHard = groups
      .flatMap((g) => (g.type === "repeat" ? g.steps : [g.step]))
      .filter((s) => s && s.kind === "work" && Number(s.secs) >= 45 && /^(I|R)$/.test(String(s.zone || "")));
    if (longHard.length) {
      issues.push({ code: "strides", text: `Los strides duran ${Math.round(longHard[0].secs)} s a ritmo de series: normalmente son de 15–30 s.` });
    }
  }

  return { computedKm, computedMin, issues, fix: Object.keys(fix).length ? fix : null };
}
