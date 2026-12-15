/**
 * src/lib/workoutTotals.js
 * -----------------------------------------------------------
 * Totales y perfil de intensidad calculados DESDE LOS PASOS
 * (salida de getWorkoutDetailGroups), no desde total_km /
 * duration_min guardados en la fila, que pueden no cuadrar con
 * la estructura (p. ej. "6x1000m": la fila dice 60 min y los
 * pasos suman ~67).
 *
 * Puro: sin React ni red, para poder probarlo en node --test.
 * -----------------------------------------------------------
 */

/** "6:06-5:33" | "4:12" | "6:30-7:05/km" -> segundos/km (punto medio) o null. */
export function paceRangeToSecs(pace) {
  const s = String(pace || "");
  const hits = [...s.matchAll(/(\d{1,2}):(\d{2})/g)].map((m) => parseInt(m[1], 10) * 60 + parseInt(m[2], 10));
  const valid = hits.filter((x) => x >= 120 && x <= 1200);
  if (!valid.length) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

const ZONE_HEIGHT = { E: 0.34, M: 0.55, HM: 0.6, T: 0.7, T10: 0.78, I: 0.9, R: 1 };

/** Altura relativa (0-1) de un paso en el perfil de intensidad. */
export function stepIntensity(step) {
  const kind = step?.kind;
  if (kind === "rest") return 0.1;
  if (kind === "recovery") return 0.2;
  if (kind === "warmup" || kind === "cooldown") return 0.34;
  const z = String(step?.zone || step?.target_zone || "").toUpperCase();
  if (ZONE_HEIGHT[z] != null) return ZONE_HEIGHT[z];
  return 0.75;
}

/** Tono visual del paso: easy | steady | hard | recovery. */
export function stepTone(step) {
  const kind = step?.kind;
  if (kind === "rest" || kind === "recovery") return "recovery";
  if (kind === "warmup" || kind === "cooldown") return "easy";
  const z = String(step?.zone || step?.target_zone || "").toUpperCase();
  if (z === "E") return "easy";
  if (z === "M" || z === "HM" || z === "T") return "steady";
  return "hard";
}

/** km y segundos de UN paso (estimando lo que falte con el ritmo). */
export function stepAmounts(step) {
  const paceS = paceRangeToSecs(step?.pace);
  let km = step?.distKm != null && Number(step.distKm) > 0 ? Number(step.distKm) : null;
  let secs = Number(step?.secs) > 0 ? Number(step.secs) : null;
  let estimated = false;
  if (km == null && secs != null && paceS) { km = secs / paceS; estimated = true; }
  if (secs == null && km != null && paceS) { secs = km * paceS; estimated = true; }
  return { km, secs, estimated };
}

/**
 * @param {Array} groups salida de getWorkoutDetailGroups().groups
 * @returns {{ totalKm:number|null, totalSecs:number|null, workKm:number,
 *   complete:boolean, segments:Array<{secs:number,height:number,tone:string}>,
 *   repeatTotals:Map<number,{km:number|null,secs:number|null}> }}
 */
export function computeWorkoutTotals(groups) {
  const flat = [];
  const repeatTotals = new Map();
  (groups || []).forEach((g, gi) => {
    if (g?.type === "repeat") {
      let km = 0, secs = 0, kmOk = true, secsOk = true;
      for (let r = 0; r < (g.reps || 1); r++) {
        for (const s of g.steps || []) {
          flat.push(s);
          const a = stepAmounts(s);
          if (a.km == null) kmOk = false; else km += a.km;
          if (a.secs == null) secsOk = false; else secs += a.secs;
        }
      }
      repeatTotals.set(gi, { km: kmOk ? km : null, secs: secsOk ? secs : null });
    } else if (g?.step) {
      flat.push(g.step);
    }
  });

  let totalKm = 0, totalSecs = 0, workKm = 0, kmOk = true, secsOk = true;
  const segments = [];
  for (const s of flat) {
    const a = stepAmounts(s);
    if (a.km == null) kmOk = false; else totalKm += a.km;
    if (a.secs == null) secsOk = false; else totalSecs += a.secs;
    const tone = stepTone(s);
    if (tone === "hard" || tone === "steady") workKm += a.km || 0;
    segments.push({ secs: a.secs || 60, height: stepIntensity(s), tone });
  }
  return {
    totalKm: flat.length && totalKm > 0 ? totalKm : null,
    totalSecs: flat.length && totalSecs > 0 ? totalSecs : null,
    workKm,
    complete: kmOk && secsOk,
    segments,
    repeatTotals,
  };
}

/** 4020 -> "1 h 07" ; 2520 -> "42 min" ; 255 -> "4 min 15 s" */
export function formatDurationShort(secs) {
  const s = Math.round(Number(secs) || 0);
  if (s <= 0) return "";
  if (s >= 3600) {
    const h = Math.floor(s / 3600);
    const m = Math.round((s % 3600) / 60);
    return `${h} h ${String(m).padStart(2, "0")}`;
  }
  if (s >= 600 || s % 60 === 0) return `${Math.round(s / 60)} min`;
  const m = Math.floor(s / 60), r = s % 60;
  return m ? `${m} min ${r} s` : `${r} s`;
}

/** 12.65 -> "12.7 km" ; 0.4 -> "400 m" */
export function formatKmShort(km) {
  const k = Number(km);
  if (!Number.isFinite(k) || k <= 0) return "";
  if (k < 1) return `${Math.round(k * 1000)} m`;
  return `${Math.round(k * 10) / 10} km`;
}

/** Colores por tono (detalle, perfil de intensidad, leyenda). */
export const STEP_TONES = {
  easy: { bg: "#ccfbf1", fg: "#115e59", bar: "#5eead4", label: "Fácil" },
  steady: { bg: "#fef3c7", fg: "#854d0e", bar: "#fcd34d", label: "Tempo" },
  hard: { bg: "#ffedd5", fg: "#9a3412", bar: "#fb923c", label: "Calidad" },
  recovery: { bg: "#f1f5f9", fg: "#475569", bar: "#cbd5e1", label: "Recuperación" },
};
