/**
 * Progreso de VDOT para la gráfica de Evaluación: serie ordenada por fecha,
 * eje X proporcional al tiempo y resumen de qué significa el cambio
 * (tiempos equivalentes y ritmos), para que el atleta lo entienda en carrera.
 */
import { pacesForVdot } from "./vdot.js";
import { raceTimeForVdot } from "./planGenerator.js";

const DAY = 86400000;

export function buildVdotSeries(history) {
  return (Array.isArray(history) ? history : [])
    .map((h) => ({ id: h?.id, vdot: Number(h?.vdot), t: Date.parse(h?.created_at) }))
    .filter((p) => Number.isFinite(p.vdot) && p.vdot > 0 && Number.isFinite(p.t))
    .sort((a, b) => a.t - b.t);
}

/** Escalas del gráfico: X por tiempo real, Y con margen y paso redondo. */
export function vdotChartScales(series, { width = 320, height = 150, padL = 30, padR = 12, padT = 16, padB = 26 } = {}) {
  if (!series.length) return null;
  const vs = series.map((p) => p.vdot);
  const lo = Math.floor(Math.min(...vs) - 1);
  const hi = Math.ceil(Math.max(...vs) + 1);
  const t0 = series[0].t;
  const t1 = series[series.length - 1].t;
  const span = Math.max(t1 - t0, DAY);
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const x = (t) => (series.length === 1 ? padL + innerW / 2 : padL + ((t - t0) / span) * innerW);
  const y = (v) => padT + innerH - ((v - lo) / (hi - lo || 1)) * innerH;
  const step = hi - lo <= 4 ? 1 : hi - lo <= 10 ? 2 : 5;
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ticks.push(v);
  return { x, y, lo, hi, ticks, width, height, padL, padR, padT, padB };
}

/** Resumen: cambio total, tiempos equivalentes 5K/10K y ritmos T/E antes y ahora. */
export function vdotProgressSummary(series) {
  if (!series.length) return null;
  const first = series[0];
  const last = series[series.length - 1];
  const delta = Math.round((last.vdot - first.vdot) * 10) / 10;
  const days = Math.round((last.t - first.t) / DAY);
  const races = [
    { label: "5K", meters: 5000 },
    { label: "10K", meters: 10000 },
    { label: "21K", meters: 21097.5 },
  ].map((r) => {
    const before = raceTimeForVdot(r.meters, first.vdot);
    const now = raceTimeForVdot(r.meters, last.vdot);
    return { label: r.label, before, now, diff: Number.isFinite(before) && Number.isFinite(now) ? Math.round(now - before) : null };
  });
  const pb = pacesForVdot(first.vdot);
  const pn = pacesForVdot(last.vdot);
  const paces = pb && pn
    ? [
        { label: "Umbral (T)", before: pb.T, now: pn.T },
        { label: "Suave (E)", before: pb.E[0], now: pn.E[0] },
      ]
    : [];
  return { first: first.vdot, last: last.vdot, delta, days, count: series.length, races, paces };
}

/** "+1:23" / "-0:45" en segundos -> texto con signo (negativo = más rápido). */
export function formatSignedDuration(secs) {
  if (!Number.isFinite(secs)) return "";
  const sign = secs < 0 ? "−" : secs > 0 ? "+" : "±";
  const a = Math.abs(Math.round(secs));
  const h = Math.floor(a / 3600);
  const m = Math.floor((a % 3600) / 60);
  const s = a % 60;
  return h ? `${sign}${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${sign}${m}:${String(s).padStart(2, "0")}`;
}
