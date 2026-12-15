/**
 * Sugerencia de VDOT a partir de las sesiones de calidad (puro).
 *
 * Por cada bloque de trabajo con zona Daniels (M, HM, T, T10, I, R) se busca el
 * VDOT cuyo ritmo de esa zona coincide con el ritmo real. Si en 3+ sesiones
 * recientes el atleta va consistentemente por encima (o por debajo) de su VDOT
 * actual, se sugiere ajustarlo. Cambios de máximo 3 puntos por ajuste.
 */
import { pacesForVdot } from "./vdot.js";

const ZONES = new Set(["M", "HM", "T", "T10", "I", "R"]);
export const MIN_SESSIONS = 3;
export const MIN_DIFF = 1;
export const MAX_STEP = 3;

/** VDOT cuyo ritmo de `zone` es `paceS` (s/km). Bisección: más VDOT = más rápido. */
export function impliedVdotForPace(zone, paceS) {
  if (!ZONES.has(zone) || !(paceS > 0)) return null;
  const pace = (v) => pacesForVdot(v)?.[zone];
  let lo = 20;
  let hi = 90;
  if (paceS > pace(lo) || paceS < pace(hi)) return null;
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (pace(mid) > paceS) lo = mid; else hi = mid;
  }
  return Math.round(((lo + hi) / 2) * 10) / 10;
}

/**
 * VDOT implícito de una sesión: promedio de sus bloques de trabajo, pesado por
 * duración. Descarta bloques incompletos o de menos de 200 m.
 * @param {object} comparison salida de compareBlocks
 */
export function sessionImpliedVdot(comparison) {
  if (!comparison || comparison.mode !== "matched") return null;
  let sum = 0;
  let weight = 0;
  let n = 0;
  for (const b of comparison.blocks || []) {
    if (b.kind !== "work" || !b.has_objective || b.incomplete) continue;
    if (!(b.actual_dist_m >= 200) || !(b.actual_dur_s > 0)) continue;
    const v = impliedVdotForPace(b.target_zone, b.actual_pace_s);
    if (v == null) continue;
    sum += v * b.actual_dur_s;
    weight += b.actual_dur_s;
    n += 1;
  }
  if (!weight) return null;
  return { vdot: Math.round((sum / weight) * 10) / 10, blocks: n };
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * @param {{samples: Array<{date, title, vdot}>, currentVdot: number}} p
 * @returns {null | {direction: "up"|"down", current, suggested, median, sessions, consistent, samples}}
 */
export function vdotSuggestion({ samples, currentVdot }) {
  const cur = Number(currentVdot);
  const list = (samples || []).filter((s) => Number.isFinite(s?.vdot));
  if (!Number.isFinite(cur) || cur <= 0 || list.length < MIN_SESSIONS) return null;
  const med = median(list.map((s) => s.vdot));
  const diff = med - cur;
  if (Math.abs(diff) < MIN_DIFF) return null;
  const direction = diff > 0 ? "up" : "down";
  const consistent = list.filter((s) => (direction === "up" ? s.vdot > cur + 0.5 : s.vdot < cur - 0.5)).length;
  // Todas menos una como mucho en la misma dirección.
  if (consistent < Math.max(MIN_SESSIONS, list.length - 1)) return null;
  const step = Math.max(-MAX_STEP, Math.min(MAX_STEP, diff));
  const suggested = Math.round((cur + step) * 2) / 2;
  if (suggested === cur) return null;
  return {
    direction,
    current: cur,
    suggested,
    median: Math.round(med * 10) / 10,
    sessions: list.length,
    consistent,
    samples: list,
  };
}

const fmt = (v) => String(v).replace(".", ",");

export function vdotSuggestionCopy(s) {
  if (!s) return null;
  const up = s.direction === "up";
  const capped = Math.abs(s.median - s.current) > MAX_STEP ? ` Se ajusta máximo ${MAX_STEP} puntos por vez.` : "";
  return {
    title: `Sugerencia: VDOT ${fmt(s.current)} → ${fmt(s.suggested)}`,
    body: up
      ? `En ${s.consistent} de ${s.sessions} sesiones de calidad corrió más rápido que su zona (equivale a VDOT ${fmt(s.median)}). Sus ritmos actuales se le están quedando cortos.${capped}`
      : `En ${s.consistent} de ${s.sessions} sesiones de calidad corrió más lento que su zona (equivale a VDOT ${fmt(s.median)}). Puede ser cansancio, calor o terreno: revisa antes de bajarlo.${capped}`,
    cta: `Actualizar a ${fmt(s.suggested)}`,
  };
}
