/**
 * src/lib/planGenerator.js
 * -----------------------------------------------------------
 * Generador de planes por objetivo (distancia + tiempo meta).
 *
 *  - VDOT objetivo con la fórmula de Daniels (vdotFromRace).
 *  - Si el atleta tiene un VDOT actual menor, los ritmos progresan
 *    semana a semana del actual al objetivo (nunca se entrena desde
 *    la semana 1 a ritmos que aún no tiene).
 *  - Fases: base -> construcción -> pico -> afinamiento, con semana
 *    de descarga cada 4 en planes de 8+ semanas.
 *  - Calidad: Q1 (series VO2/velocidad) y Q2 (umbral); largo el
 *    domingo; rodajes según los días disponibles.
 *  - La última sesión es la carrera / test a ritmo objetivo.
 *
 * Estructura en el mismo formato que la biblioteca (block_type,
 * duration_min, distance_km, target_pace, target_zone), con las
 * repeticiones expandidas: la app las vuelve a agrupar.
 * Puro: sin React ni red.
 * -----------------------------------------------------------
 */
import { pacesForVdot, fmtPace } from "./vdot.js";
import { getWorkoutDetailGroups } from "./intervals.js";
import { computeWorkoutTotals } from "./workoutTotals.js";

export const PLAN_DISTANCES = {
  "5k": { km: 5, label: "5K" },
  "10k": { km: 10, label: "10K" },
  "21k": { km: 21.0975, label: "Media maratón" },
  "42k": { km: 42.195, label: "Maratón" },
};

/** "21:00" | "1:45:00" | "45" (min) -> segundos, o null. */
export function parseRaceTime(text) {
  const parts = String(text || "").trim().split(":").map((x) => x.trim());
  if (!parts.length || parts.some((p) => !/^\d+$/.test(p))) return null;
  const n = parts.map(Number);
  let secs;
  if (n.length === 1) secs = n[0] * 60;
  else if (n.length === 2) secs = n[0] * 60 + n[1];
  else if (n.length === 3) secs = n[0] * 3600 + n[1] * 60 + n[2];
  else return null;
  return secs > 0 ? secs : null;
}

/** VDOT de Daniels para una carrera (metros, segundos). */
export function vdotFromRace(meters, secs) {
  const t = secs / 60;
  const v = meters / t;
  const vo2 = -4.6 + 0.182258 * v + 0.000104 * v * v;
  const pct = 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t);
  return Math.round((vo2 / pct) * 10) / 10;
}

/** Tiempo (s) que corresponde a un VDOT en una distancia (búsqueda binaria). */
export function raceTimeForVdot(meters, vdot) {
  let lo = meters / 7; // ~ 25 km/h
  let hi = meters / 1.2; // ~ 4 km/h
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (vdotFromRace(meters, mid) > vdot) lo = mid; else hi = mid;
  }
  return Math.round((lo + hi) / 2);
}

/** 1260 -> "21:00" ; 6300 -> "1:45:00" */
export function formatRaceTime(secs) {
  const s = Math.round(secs);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

const range = (center, spread = 3) => `${fmtPace(center + spread)}-${fmtPace(center - spread)}`;

function pacesAt(vdot, raceSecsPerKm) {
  const p = pacesForVdot(vdot);
  return {
    E: `${fmtPace(p.E[0])}-${fmtPace(p.E[1])}`,
    M: range(p.M),
    HM: range(p.HM),
    T: range(p.T),
    I: range(p.I),
    R: range(p.R),
    RC: range(raceSecsPerKm, 2),
    TROTE: `${fmtPace(p.E[0] + 30)}-${fmtPace(p.E[0] + 65)}`,
  };
}

/* ---------- bloques ---------- */
const blk = (block_type, { min, km, zone, pace, desc }) => ({
  block_type,
  duration_min: min != null ? String(min) : "",
  distance_km: km != null ? String(km) : "",
  target_pace: pace,
  target_zone: zone && zone !== "TROTE" && zone !== "RC" ? zone : "",
  zone: zone && zone !== "TROTE" && zone !== "RC" ? zone : "",
  description: desc || "",
});

function wu(P, min = 15) { return blk("Calentamiento", { min, zone: "E", pace: P.E, desc: "WU" }); }
function cd(P, min = 10) { return blk("Enfriamiento", { min, zone: "E", pace: P.E, desc: "CD" }); }

/** n repeticiones de trabajo con recuperación entre medias (no tras la última). */
function reps(P, n, work, rec) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(blk("Intervalo", { ...work, pace: P[work.zone] }));
    if (i < n - 1) out.push(blk("Recuperación", { ...rec, zone: "TROTE", pace: P.TROTE, desc: "Trote" }));
  }
  return out;
}

const strides = (P, n = 6) => reps(P, n, { min: "0:20", zone: "R", desc: "Stride" }, { min: "0:40" });

/* ---------- sesiones por distancia y fase ---------- */
// Cada función recibe (P, k) con k = factor de carga 0.8 (descarga) .. 1.
const Q1 = {
  "5k": {
    base: (P, k) => ({ t: `${Math.round(8 * k)}x400 R`, s: [wu(P), ...reps(P, Math.round(8 * k), { km: 0.4, zone: "R" }, { km: 0.4 }), cd(P)] }),
    build: (P, k) => ({ t: `${Math.round(5 * k)}x1000 I`, s: [wu(P), ...reps(P, Math.round(5 * k), { km: 1, zone: "I" }, { km: 0.4 }), cd(P)] }),
    peak: (P, k) => ({ t: `${Math.round(4 * k)}x1200 I`, s: [wu(P), ...reps(P, Math.round(4 * k), { km: 1.2, zone: "I" }, { km: 0.4 }), cd(P)] }),
    taper: (P) => ({ t: "3x1000 ritmo carrera", s: [wu(P), ...reps(P, 3, { km: 1, zone: "RC" }, { min: 2 }), cd(P)] }),
  },
  "10k": {
    base: (P, k) => ({ t: `${Math.round(6 * k)}x800 I`, s: [wu(P), ...reps(P, Math.round(6 * k), { km: 0.8, zone: "I" }, { km: 0.4 }), cd(P)] }),
    build: (P, k) => ({ t: `${Math.round(5 * k)}x1000 I`, s: [wu(P), ...reps(P, Math.round(5 * k), { km: 1, zone: "I" }, { km: 0.4 }), cd(P)] }),
    peak: (P, k) => ({ t: `${Math.round(4 * k)}x1600 I`, s: [wu(P), ...reps(P, Math.round(4 * k), { km: 1.6, zone: "I" }, { min: 3 }), cd(P)] }),
    taper: (P) => ({ t: "3x1000 ritmo carrera", s: [wu(P), ...reps(P, 3, { km: 1, zone: "RC" }, { min: 2 }), cd(P)] }),
  },
  "21k": {
    base: (P, k) => ({ t: `${Math.round(5 * k)}x1000 I`, s: [wu(P), ...reps(P, Math.round(5 * k), { km: 1, zone: "I" }, { km: 0.4 }), cd(P)] }),
    build: (P, k) => ({ t: `${Math.round(3 * k)}x2 km T`, s: [wu(P), ...reps(P, Math.round(3 * k), { km: 2, zone: "T" }, { min: 2 }), cd(P)] }),
    peak: (P, k) => ({ t: `${Math.round(3 * k)}x3 km ritmo carrera`, s: [wu(P), ...reps(P, Math.round(3 * k), { km: 3, zone: "RC" }, { min: 3 }), cd(P)] }),
    taper: (P) => ({ t: "2x2 km ritmo carrera", s: [wu(P), ...reps(P, 2, { km: 2, zone: "RC" }, { min: 2 }), cd(P)] }),
  },
  "42k": {
    base: (P, k) => ({ t: `${Math.round(5 * k)}x1000 I`, s: [wu(P), ...reps(P, Math.round(5 * k), { km: 1, zone: "I" }, { km: 0.4 }), cd(P)] }),
    build: (P, k) => ({ t: `${Math.round(4 * k)}x2 km T`, s: [wu(P), ...reps(P, Math.round(4 * k), { km: 2, zone: "T" }, { min: 2 }), cd(P)] }),
    peak: (P, k) => ({ t: `2x${Math.round(6 * k)} km M`, s: [wu(P), ...reps(P, 2, { km: Math.round(6 * k), zone: "M" }, { min: 3 }), cd(P)] }),
    taper: (P) => ({ t: "6 km a ritmo M", s: [wu(P), blk("Intervalo", { km: 6, zone: "M", pace: P.M }), cd(P)] }),
  },
};

const Q2 = {
  base: (P, k) => ({ t: `Tempo ${Math.round(20 * k)} min`, s: [wu(P), blk("Intervalo", { min: Math.round(20 * k), zone: "T", pace: P.T, desc: "Tempo" }), cd(P)] }),
  build: (P, k) => ({ t: `${Math.round(3 * k)}x8 min T`, s: [wu(P), ...reps(P, Math.round(3 * k), { min: 8, zone: "T" }, { min: 2 }), cd(P)] }),
  peak: (P, k) => ({ t: `2x${Math.round(12 * k)} min T`, s: [wu(P), ...reps(P, 2, { min: Math.round(12 * k), zone: "T" }, { min: 3 }), cd(P)] }),
  taper: (P) => ({ t: "Tempo 12 min", s: [wu(P), blk("Intervalo", { min: 12, zone: "T", pace: P.T, desc: "Tempo" }), cd(P)] }),
};

const LONG_MIN = { "5k": [60, 75], "10k": [70, 90], "21k": [80, 115], "42k": [100, 160] };

function longRun(P, dist, progress, phase, k) {
  const [a, b] = LONG_MIN[dist];
  let min = Math.round((a + (b - a) * progress) * k / 5) * 5;
  if (phase === "taper") min = Math.round(a * 0.7 / 5) * 5;
  // Final a ritmo de maratón en los planes largos (construcción y pico).
  if ((dist === "42k" || dist === "21k") && (phase === "build" || phase === "peak")) {
    const fin = dist === "42k" ? (phase === "peak" ? 30 : 20) : 15;
    return { t: `Largo ${min} min (últimos ${fin} a M)`, s: [blk("Rodaje", { min: min - fin, zone: "E", pace: P.E, desc: "Largo E" }), blk("Intervalo", { min: fin, zone: "M", pace: P.M, desc: "Final a M" })] };
  }
  return { t: `Largo ${min} min`, s: [blk("Rodaje", { min, zone: "E", pace: P.E, desc: "Largo E" })] };
}

const easy = (P, min, withStrides) => ({
  t: withStrides ? `Rodaje ${min} min + strides` : `Rodaje ${min} min`,
  s: [blk("Rodaje", { min, zone: "E", pace: P.E, desc: "Rodaje E" }), ...(withStrides ? strides(P) : [])],
});

/* ---------- calendario ---------- */
// Días (0 = lunes) por cantidad de sesiones semanales.
const LAYOUT = {
  3: [["Q1", 1], ["Q2", 3], ["L", 6]],
  4: [["Q1", 1], ["Q2", 3], ["ES", 5], ["L", 6]],
  5: [["Q1", 1], ["E", 2], ["Q2", 3], ["ES", 5], ["L", 6]],
  6: [["E", 0], ["Q1", 1], ["E", 2], ["Q2", 3], ["ES", 5], ["L", 6]],
};
const DAY_NAMES = ["Lun", "Mar", "Mie", "Jue", "Vie", "Sab", "Dom"];

function addDays(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

function phaseOf(w, weeks, dist) {
  const taperWeeks = dist === "42k" ? 2 : 1;
  if (w >= weeks - taperWeeks) return "taper";
  const body = weeks - taperWeeks;
  const r = w / Math.max(1, body);
  if (r < 0.34) return "base";
  if (r < 0.75) return "build";
  return "peak";
}

/**
 * @param {object} p
 * @param {"5k"|"10k"|"21k"|"42k"} p.distance
 * @param {string} p.targetTime  "21:00" / "1:45:00"
 * @param {number} p.weeks       4..20
 * @param {number} p.daysPerWeek 3..6
 * @param {string} p.startDate   "YYYY-MM-DD" (se usa el lunes de esa semana)
 * @param {number} [p.currentVdot]
 * @returns {{ ok: true, targetVdot, startVdot, raceDate, workouts: Array } | { ok: false, error: string }}
 */
export function generatePlan({ distance, targetTime, weeks, daysPerWeek, startDate, currentVdot }) {
  const dist = PLAN_DISTANCES[distance];
  if (!dist) return { ok: false, error: "Distancia no válida" };
  const secs = parseRaceTime(targetTime);
  if (!secs) return { ok: false, error: "Tiempo objetivo no válido (usa mm:ss o h:mm:ss)" };
  const W = Math.round(Number(weeks));
  if (!(W >= 4 && W <= 20)) return { ok: false, error: "Las semanas deben estar entre 4 y 20" };
  const D = Math.round(Number(daysPerWeek));
  if (!LAYOUT[D]) return { ok: false, error: "Los días por semana deben estar entre 3 y 6" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(startDate || ""))) return { ok: false, error: "Fecha de inicio no válida" };
  if ((distance === "42k" && W < 8) || (distance === "21k" && W < 6)) {
    return { ok: false, error: `Para ${dist.label} usa al menos ${distance === "42k" ? 8 : 6} semanas` };
  }

  const targetVdot = vdotFromRace(dist.km * 1000, secs);
  if (!(targetVdot >= 25 && targetVdot <= 85)) return { ok: false, error: "Ese tiempo no es realista para la distancia" };
  const cur = Number(currentVdot);
  const startVdot = Number.isFinite(cur) && cur > 0 && cur < targetVdot ? cur : targetVdot;
  const racePace = secs / dist.km;

  // Lunes de la semana de inicio.
  const [y, m, d] = startDate.split("-").map(Number);
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  const monday = addDays(startDate, -dow);

  const workouts = [];
  for (let w = 0; w < W; w++) {
    const phase = phaseOf(w, W, distance);
    const progress = W > 1 ? w / (W - 1) : 1;
    const vdot = Math.round((startVdot + (targetVdot - startVdot) * Math.min(1, w / Math.max(1, W - 2))) * 10) / 10;
    const P = pacesAt(vdot, racePace);
    const deload = W >= 8 && w % 4 === 3 && phase !== "taper";
    const k = deload ? 0.8 : 1;
    const isLastWeek = w === W - 1;

    for (const [slot, day] of LAYOUT[D]) {
      const date = addDays(monday, w * 7 + day);
      let s;
      let type;
      if (isLastWeek && slot === "L") {
        // 5K/10K: calentamiento completo. Media y maratón: 10 min suaves y a correr.
        const short = distance === "5k" || distance === "10k";
        const race = blk("Intervalo", { km: dist.km, zone: "RC", pace: P.RC, desc: `${dist.label} a ritmo objetivo` });
        s = { t: `CARRERA ${dist.label} en ${targetTime}`, s: short ? [wu(P, 15), race, cd(P, 10)] : [wu(P, 10), race] };
        type = "race";
      } else if (isLastWeek && slot !== "Q1" && slot !== "L") {
        s = easy(P, 25, slot === "ES" || slot === "Q2"); // víspera y días previos: activación
        type = "easy";
      } else if (slot === "Q1") { s = Q1[distance][phase](P, k); type = "interval"; }
      else if (slot === "Q2") { s = Q2[phase](P, k); type = "tempo"; }
      else if (slot === "L") { s = longRun(P, distance, progress, phase, k); type = "long"; }
      else if (slot === "ES") { s = easy(P, Math.round(40 * k), true); type = "easy"; }
      else { s = easy(P, Math.round(35 * k), false); type = "recovery"; }

      const row = { title: `S${String(w + 1).padStart(2, "0")} ${DAY_NAMES[day]} - ${s.t}`, structure: s.s };
      const t = computeWorkoutTotals(getWorkoutDetailGroups(row, vdot).groups);
      workouts.push({
        week: w + 1,
        phase,
        deload,
        scheduled_date: date,
        title: row.title,
        type,
        structure: s.s,
        total_km: t.totalKm ? Math.round(t.totalKm * 10) / 10 : 0,
        duration_min: t.totalSecs ? Math.round(t.totalSecs / 60) : 0,
        description: `Plan ${dist.label} en ${targetTime} · semana ${w + 1}/${W} · ${phase === "base" ? "base" : phase === "build" ? "construcción" : phase === "peak" ? "pico" : "afinamiento"}${deload ? " (descarga)" : ""} · VDOT ${vdot}`,
        generated_with_vdot: vdot,
      });
    }
  }
  return { ok: true, targetVdot, startVdot, raceDate: workouts[workouts.length - 1].scheduled_date, workouts };
}
