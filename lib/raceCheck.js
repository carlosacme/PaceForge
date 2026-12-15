/**
 * Revisión antes de carrera (puro):
 *  - taperFindings: carreras A/B en los próximos 21 días cuyo plan no baja el
 *    volumen (afinamiento) o que no tienen plan la semana de la carrera.
 *  - raceEveCopy: aviso al atleta la víspera con ritmo y tiempo objetivo.
 */
import { predictRaceSeconds } from "../src/lib/vdot.js";

export const RACE_EVE_KIND = "race_eve";
const ymdOf = (raw) => String(raw || "").slice(0, 10);
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const add = (ymd, n) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** "42K" → 42195, "21K" → 21097.5, "15K" → 15000; desconocido → null. */
export function raceMeters(distance) {
  const s = String(distance || "").trim().toUpperCase();
  if (/^42/.test(s) || /MARAT[OÓ]N(?!.*MEDIA)/.test(s)) return 42195;
  if (/^21/.test(s) || /MEDIA/.test(s)) return 21097.5;
  const m = s.match(/(\d+(?:[.,]\d+)?)\s*K/);
  return m ? Number(m[1].replace(",", ".")) * 1000 : null;
}

const plannedKm = (workouts, from, to) => (workouts || [])
  .filter((w) => { const d = ymdOf(w.scheduled_date); return d >= from && d <= to; })
  .reduce((s, w) => s + (Number(w.total_km) > 0 ? Number(w.total_km) : 0), 0);
const countIn = (workouts, from, to) => (workouts || [])
  .filter((w) => { const d = ymdOf(w.scheduled_date); return d >= from && d <= to; }).length;

/**
 * @param {{races: Array, workouts: Array, todayYmd: string}} p workouts de todos los atletas
 * @returns {Array<{athleteId, raceName, raceDate, daysTo, severity, kind: "taper"|"noplan", finalKm, baseKm, targetPct}>}
 */
export function taperFindings({ races = [], workouts = [], todayYmd }) {
  if (!todayYmd) return [];
  const out = [];
  for (const r of races || []) {
    const date = ymdOf(r.date);
    const prio = String(r.priority || "").toUpperCase();
    if (prio !== "A" && prio !== "B") continue;
    const daysTo = days(todayYmd, date);
    if (daysTo <= 0 || daysTo > 21) continue;
    const mine = (workouts || []).filter((w) => String(w.athlete_id) === String(r.athlete_id));
    const meters = raceMeters(r.distance);
    const long = meters != null && meters >= 21097;
    const targetPct = long ? 60 : 75;
    const base = plannedKm(mine, add(date, -35), add(date, -15)) / 3;
    const finalFrom = add(date, -7);
    const finalTo = add(date, -1);
    const finalCount = countIn(mine, finalFrom, finalTo);
    const severity = daysTo <= 7 ? "high" : "medium";
    const common = { athleteId: String(r.athlete_id), raceName: r.name || "Carrera", raceDate: date, daysTo, severity, targetPct };
    if (!finalCount) {
      if (daysTo <= 10) out.push({ ...common, kind: "noplan", finalKm: 0, baseKm: Math.round(base) });
      continue;
    }
    if (base < 10) continue;
    const finalKm = plannedKm(mine, finalFrom, finalTo);
    const limit = base * (long ? 0.65 : 0.8);
    if (finalKm > limit) out.push({ ...common, kind: "taper", finalKm: Math.round(finalKm), baseKm: Math.round(base) });
  }
  return out;
}

export function taperAlert(f) {
  const when = f.daysTo === 1 ? "mañana" : `en ${f.daysTo} días`;
  if (f.kind === "noplan") {
    return {
      key: `race-${f.athleteId}-${f.raceDate}`,
      kind: "race",
      severity: f.severity,
      athleteId: f.athleteId,
      title: `🏁 ${f.raceName} ${when} sin plan`,
      detail: "No hay entrenos la semana de la carrera: carga un afinamiento suave con algo de ritmo de carrera.",
      cta: "Ver",
    };
  }
  return {
    key: `race-${f.athleteId}-${f.raceDate}`,
    kind: "race",
    severity: f.severity,
    athleteId: f.athleteId,
    title: `🏁 ${f.raceName} ${when} sin afinamiento`,
    detail: `Última semana: ${f.finalKm} km vs ${f.baseKm} km/sem habitual (lo usual: ~${f.targetPct} %). Usa «Aliviar semana» en su ficha.`,
    cta: "Ver",
  };
}

const clock = (secs) => {
  const s = Math.round(secs);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
};

export function raceEveCopy({ race, vdot }) {
  const name = race?.name || "tu carrera";
  const meters = raceMeters(race?.distance);
  const v = Number(vdot);
  let target = "";
  if (meters && Number.isFinite(v) && v > 0) {
    const secs = predictRaceSeconds(v, meters, { longExponent: 1.07 });
    if (secs) target = `Ritmo objetivo ~${clock(secs / (meters / 1000))}/km (≈${clock(secs)}). `;
  }
  return {
    title: `🏁 Mañana: ${name}`,
    body: `${target}Duerme bien, desayuna lo de siempre y sal controlado el primer km. ¡A disfrutarla!`,
  };
}
