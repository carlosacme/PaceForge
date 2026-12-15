/**
 * lib/tomorrowPreview.js
 * -----------------------------------------------------------
 * Aviso de la noche anterior ("🌙 Mañana: …") para el atleta.
 *
 * Solo para sesiones que piden preparación (series, tempo, largo,
 * carrera): el recordatorio de la mañana ya cubre los rodajes y no
 * queremos dos avisos diarios por un trote suave.
 *
 * El texto sale de los pasos (mismos cálculos que el detalle):
 * km y duración estimados y el ritmo de la parte principal.
 * -----------------------------------------------------------
 */
import { getWorkoutDetailGroups } from "../src/lib/intervals.js";
import { computeWorkoutTotals, stepTone, formatDurationShort, formatKmShort } from "../src/lib/workoutTotals.js";

export const TOMORROW_KIND = "tomorrow_preview";
export const PREVIEW_TYPES = new Set(["interval", "tempo", "long", "race"]);

const ZONE_RANK = { R: 6, I: 5, T10: 4, T: 3, HM: 2, M: 1 };

function prettyPace(pace) {
  const parts = String(pace || "").replace(/\/km/i, "").split(/\s*[-–]\s*/).filter(Boolean);
  if (parts.length !== 2) return String(pace || "").trim();
  const toS = (p) => { const [m, s] = p.split(":").map(Number); return m * 60 + (s || 0); };
  return toS(parts[0]) <= toS(parts[1]) ? `${parts[0]}–${parts[1]}` : `${parts[1]}–${parts[0]}`;
}

/** Ritmo de la parte principal: el paso de trabajo de zona más alta. */
function mainPace(groups) {
  const steps = groups.flatMap((g) => (g.type === "repeat" ? g.steps : [g.step])).filter(Boolean);
  const work = steps.filter((s) => {
    const tone = stepTone(s);
    return (tone === "hard" || tone === "steady") && s.pace;
  });
  if (!work.length) return "";
  work.sort((a, b) => (ZONE_RANK[String(b.zone || "").toUpperCase()] || 0) - (ZONE_RANK[String(a.zone || "").toUpperCase()] || 0));
  return prettyPace(work[0].pace);
}

/**
 * @param {object} w fila de workouts (title, type, structure, total_km, duration_min)
 * @param {number} [vdot]
 * @returns {{ title: string, body: string } | null} null si no aplica
 */
export function tomorrowPreviewCopy(w, vdot = 42.5) {
  if (!w || w.done || !PREVIEW_TYPES.has(String(w.type || ""))) return null;
  const { groups } = getWorkoutDetailGroups(w, vdot);
  const t = computeWorkoutTotals(groups);
  const km = t.totalKm ? formatKmShort(t.totalKm) : (Number(w.total_km) > 0 ? `${w.total_km} km` : "");
  const dur = t.totalSecs ? formatDurationShort(t.totalSecs) : (Number(w.duration_min) > 0 ? formatDurationShort(w.duration_min * 60) : "");
  const pace = mainPace(groups);
  const bits = [km, dur ? `≈ ${dur}` : "", pace ? `ritmo ${pace}/km` : ""].filter(Boolean);
  const name = String(w.title || "Entrenamiento").replace(/^S\d+\s+\w+\s+-\s+/, "").trim();
  return {
    title: w.type === "race" ? `🏁 Mañana: ${name}` : `🌙 Mañana: ${name}`,
    body: bits.length ? `${bits.join(" · ")}. Descansa bien y prepara tu reloj.` : "Descansa bien y prepara tu reloj.",
  };
}
