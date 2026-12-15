/**
 * Mejores marcas del atleta a partir de los datos del reloj (puro).
 *
 *  - distance: su entreno más largo (≥ 8 km).
 *  - pace5 / pace10: su ritmo promedio más rápido en un entreno de ≥ 5 / ≥ 10 km.
 *
 * Solo cuenta con historia suficiente (≥ 5 entrenos previos con datos; para
 * ritmo, ≥ 3 previos de esa distancia) para no celebrar "récords" de novato.
 * Descarta ritmos imposibles (< 2:30/km o > 12:00/km: GPS o caminata).
 */
const NON_RUN = new Set(["strength", "fuerza", "rest", "descanso", "cross", "gym"]);
const ymdOf = (raw) => String(raw || "").slice(0, 10);
const km = (w) => {
  const n = Number(w?.actual_distance_km);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const paceOf = (w) => {
  let p = Number(w?.actual_avg_pace_s);
  if (!(p > 0)) {
    const d = km(w);
    const min = Number(w?.actual_duration_min);
    p = d && min > 0 ? (min * 60) / d : NaN;
  }
  return p >= 150 && p <= 720 ? p : null;
};
const isRunWithData = (w) => !NON_RUN.has(String(w?.type || "").toLowerCase()) && km(w) != null;

export const MIN_PRIOR = 5;
export const MIN_PRIOR_PACE = 3;

/**
 * @param {object} workout el entreno recién sincronizado
 * @param {Array} history  entrenos del atleta (puede incluir el mismo)
 * @returns {Array<{kind: "distance"|"pace10"|"pace5", value: number, previous: number}>} de más a menos importante
 */
export function personalBestsFor(workout, history) {
  if (!isRunWithData(workout)) return [];
  const d = ymdOf(workout.scheduled_date);
  const prior = (history || []).filter((w) => isRunWithData(w)
    && String(w.id) !== String(workout.id)
    && (ymdOf(w.scheduled_date) < d || (ymdOf(w.scheduled_date) === d && Number(w.id) < Number(workout.id))));
  if (prior.length < MIN_PRIOR) return [];
  const out = [];
  const dist = km(workout);
  const maxPrev = Math.max(...prior.map(km));
  if (dist >= 8 && dist > maxPrev + 0.05) out.push({ kind: "distance", value: Math.round(dist * 10) / 10, previous: Math.round(maxPrev * 10) / 10 });
  const pace = paceOf(workout);
  for (const [kind, minKm] of [["pace10", 10], ["pace5", 5]]) {
    if (pace == null || dist < minKm) continue;
    const prev = prior.filter((w) => km(w) >= minKm).map(paceOf).filter((p) => p != null);
    if (prev.length < MIN_PRIOR_PACE) continue;
    const best = Math.min(...prev);
    if (pace < best - 1) {
      out.push({ kind, value: Math.round(pace), previous: Math.round(best) });
      break; // pace10 ya implica pace5: se celebra el más valioso.
    }
  }
  return out;
}

const fmtPace = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const fmtKm = (n) => String(n).replace(".", ",");

export function personalBestText(pb) {
  if (pb.kind === "distance") return { label: "Tu entreno más largo", value: `${fmtKm(pb.value)} km`, before: `antes: ${fmtKm(pb.previous)} km` };
  const dist = pb.kind === "pace10" ? "10 km o más" : "5 km o más";
  return { label: `Tu ritmo más rápido en ${dist}`, value: `${fmtPace(pb.value)}/km`, before: `antes: ${fmtPace(pb.previous)}/km` };
}

export function personalBestPushCopy(pbs, athleteName) {
  if (!pbs?.length) return null;
  const parts = pbs.map((p) => {
    const t = personalBestText(p);
    return `${t.label}: ${t.value} (${t.before})`;
  });
  const name = (athleteName && String(athleteName).trim().split(/\s+/)[0]) || "Tu atleta";
  return {
    athlete: { title: "🏆 ¡Nueva mejor marca!", body: `${parts.join(" · ")}.` },
    coach: { title: `🏆 ${name}: nueva mejor marca`, body: `${parts.join(" · ")}.` },
  };
}

/**
 * Para la app del atleta: la marca más reciente (últimos 3 días) aún no
 * celebrada en este dispositivo. Marca el entreno como celebrado.
 */
export function claimRecentPersonalBest(workouts, todayYmd, storage = globalThis.localStorage) {
  const [y, m, d] = String(todayYmd).split("-").map(Number);
  const from = new Date(Date.UTC(y, m - 1, d - 3)).toISOString().slice(0, 10);
  const recent = (workouts || [])
    .filter((w) => km(w) != null && ymdOf(w.scheduled_date) >= from && ymdOf(w.scheduled_date) <= todayYmd)
    .sort((a, b) => ymdOf(b.scheduled_date).localeCompare(ymdOf(a.scheduled_date)));
  for (const w of recent) {
    const key = `raf_pb_celebrated_${w.id}`;
    try {
      if (storage?.getItem(key) === "1") continue;
    } catch { /* sin storage */ }
    const pbs = personalBestsFor(w, workouts);
    if (!pbs.length) continue;
    try { storage?.setItem(key, "1"); } catch { /* sin storage */ }
    return { workout: w, pbs };
  }
  return null;
}
