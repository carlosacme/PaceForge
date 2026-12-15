/**
 * Cumplimiento del equipo (últimas 4 semanas) para el resumen del domingo al
 * coach. Un entreno cuenta como cumplido si está hecho o trae km reales.
 * No cuenta descansos. Puro.
 */
const NON_PLANNED = new Set(["rest", "descanso"]);
const pos = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const isDone = (w) => w?.done === true || pos(w?.actual_distance_km) != null || pos(w?.manual_distance_km) != null;

export const COACH_WEEKLY_KIND = "coach_weekly_summary";
export const COACH_WEEKLY_TYPE = "coach_attention";

/**
 * @param {Array} rows workouts con athlete_id, scheduled_date, type, done, km reales
 * @param {{fromYmd: string, toYmd: string}} range inclusivo
 * @returns {Array<{athleteId: string, done: number, total: number, pct: number}>} de peor a mejor
 */
export function athleteAdherence(rows, { fromYmd, toYmd }) {
  const by = new Map();
  for (const w of rows || []) {
    const d = String(w?.scheduled_date || "").slice(0, 10);
    if (w?.athlete_id == null || d < fromYmd || d > toYmd) continue;
    if (NON_PLANNED.has(String(w.type || "").toLowerCase())) continue;
    const id = String(w.athlete_id);
    if (!by.has(id)) by.set(id, { athleteId: id, done: 0, total: 0 });
    const r = by.get(id);
    r.total += 1;
    if (isDone(w)) r.done += 1;
  }
  return [...by.values()]
    .map((r) => ({ ...r, pct: Math.round((r.done / r.total) * 100) }))
    .sort((a, b) => a.pct - b.pct || b.total - a.total);
}

const firstName = (name) => String(name || "Atleta").trim().split(/\s+/)[0];

/**
 * Copy del push al coach. Nombra a los 2 más bajos (< 70 %) y al mejor.
 * @param {Array} list salida de athleteAdherence
 * @param {Map|Object} names athleteId → nombre
 */
export function coachWeeklyCopy(list, names) {
  if (!list?.length) return null;
  const nameOf = (id) => firstName(names instanceof Map ? names.get(String(id)) : names?.[id]);
  const done = list.reduce((s, r) => s + r.done, 0);
  const total = list.reduce((s, r) => s + r.total, 0);
  const team = Math.round((done / total) * 100);
  const low = list.filter((r) => r.pct < 70).slice(0, 2);
  const best = list[list.length - 1];
  const parts = [`Equipo ${team} % (${done}/${total}).`];
  if (low.length) parts.push(`Más bajo: ${low.map((r) => `${nameOf(r.athleteId)} ${r.pct} %`).join(", ")}.`);
  if (best && !low.some((r) => r.athleteId === best.athleteId)) parts.push(`Mejor: ${nameOf(best.athleteId)} ${best.pct} %.`);
  return { title: "📊 Cumplimiento · últimas 4 semanas", body: parts.join(" ") };
}
