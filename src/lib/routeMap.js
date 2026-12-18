/**
 * Mapa del recorrido (puro): tramos coloreados por ritmo, marcas de km y
 * parciales a partir de los streams de intervals.icu (latlng, distance, time).
 */
import { pacesForVdot } from "./vdot.js";

/** Zonas Daniels para colorear, de lento a rápido. */
export const ZONE_COLORS = [
  { zone: "Suave", color: "#38bdf8" },
  { zone: "E", color: "#22c55e" },
  { zone: "M", color: "#eab308" },
  { zone: "T", color: "#f97316" },
  { zone: "I", color: "#ef4444" },
  { zone: "R", color: "#a855f7" },
];

/**
 * Límites (s/km) entre zonas para un VDOT: punto medio entre zonas vecinas.
 * Devuelve [slowEdgeE, E|M, M|T, T|I, I|R]; un ritmo más lento que el primero es "Suave".
 */
export function zoneEdges(vdot) {
  const p = pacesForVdot(vdot);
  if (!p) return null;
  const eSlow = p.E[0];
  const eFast = p.E[1];
  return [eSlow + 20, (eFast + p.M) / 2, (p.M + p.T) / 2, (p.T + p.I) / 2, (p.I + p.R) / 2];
}

export function zoneForPace(paceS, edges) {
  if (!edges || !(paceS > 0)) return 0;
  let i = 0;
  while (i < edges.length && paceS < edges[i]) i += 1;
  return i; // 0 = Suave … 5 = R
}

/**
 * Tramos de ~segM metros con su ritmo y color.
 * @param {Array<[number, number]>} coords
 * @param {number[]} dist metros acumulados (alineado con coords)
 * @param {number[]} time segundos acumulados (alineado con coords)
 * @param {{vdot?: number, segM?: number}} opts
 * @returns {Array<{positions: Array, paceS: number|null, zone: number, color: string}>}
 */
export function paceSegments(coords, dist, time, { vdot, segM = 100 } = {}) {
  const n = Math.min(coords?.length || 0, dist?.length || 0, time?.length || 0);
  if (n < 2) return coords?.length ? [{ positions: coords, fromIdx: 0, toIdx: coords.length - 1, paceS: null, zone: 1, color: ZONE_COLORS[1].color }] : [];
  const edges = zoneEdges(vdot);
  const raw = [];
  let start = 0;
  for (let i = 1; i < n; i += 1) {
    const dd = dist[i] - dist[start];
    if (dd >= segM || i === n - 1) {
      const dt = time[i] - time[start];
      const pace = dd > 5 && dt > 0 ? (dt / dd) * 1000 : null;
      raw.push({ from: start, to: i, paceS: pace && pace < 1200 ? pace : null });
      start = i;
    }
  }
  // Sin VDOT: escala relativa a su propio rango (percentiles 10–90).
  let rel = null;
  if (!edges) {
    const ps = raw.map((s) => s.paceS).filter((p) => p != null).sort((a, b) => a - b);
    if (ps.length >= 4) rel = { fast: ps[Math.floor(ps.length * 0.1)], slow: ps[Math.floor(ps.length * 0.9)] };
  }
  const segs = raw.map((s) => {
    let zone = 1;
    if (s.paceS != null && edges) zone = zoneForPace(s.paceS, edges);
    else if (s.paceS != null && rel && rel.slow > rel.fast) {
      const t = (rel.slow - s.paceS) / (rel.slow - rel.fast); // 0 lento … 1 rápido
      zone = Math.max(0, Math.min(4, Math.round(t * 4)));
    }
    return { positions: coords.slice(s.from, s.to + 1), fromIdx: s.from, toIdx: s.to, paceS: s.paceS, zone, color: ZONE_COLORS[zone].color };
  });
  // Une tramos vecinos del mismo color: menos capas en el mapa.
  const merged = [];
  for (const s of segs) {
    const last = merged[merged.length - 1];
    if (last && last.zone === s.zone) {
      last.positions = last.positions.concat(s.positions.slice(1));
      last.toIdx = s.toIdx;
    }
    else merged.push({ ...s });
  }
  return merged;
}

const metersBetween = ([a, b], [c, d]) => Math.hypot((a - c) * 111320, (b - d) * 111320 * Math.cos((a * Math.PI) / 180));

/**
 * Punto donde se cruza cada km completo. En pista o circuitos las marcas caen
 * una encima de otra: se omite la que queda a menos de minGapM de otra ya puesta.
 */
export function kmMarks(coords, dist, { minGapM = 120 } = {}) {
  const out = [];
  const n = Math.min(coords?.length || 0, dist?.length || 0);
  let next = 1000;
  for (let i = 0; i < n; i += 1) {
    if (dist[i] >= next) {
      const pos = coords[i];
      if (!out.some((m) => metersBetween(m.position, pos) < minGapM)) out.push({ km: next / 1000, position: pos });
      next += 1000;
    }
  }
  return out;
}

/** Parciales por km (y el último tramo si es ≥ 200 m). */
export function kmSplits(dist, time) {
  const n = Math.min(dist?.length || 0, time?.length || 0);
  if (n < 2) return [];
  const out = [];
  let startI = 0;
  let next = 1000;
  for (let i = 1; i < n; i += 1) {
    if (dist[i] >= next) {
      const d = dist[i] - dist[startI];
      const t = time[i] - time[startI];
      out.push({ km: next / 1000, distM: d, paceS: d > 0 ? (t / d) * 1000 : null });
      startI = i;
      next += 1000;
    }
  }
  const restD = dist[n - 1] - dist[startI];
  if (restD >= 200) {
    const t = time[n - 1] - time[startI];
    out.push({ km: Math.round((dist[n - 1] / 1000) * 100) / 100, distM: restD, paceS: (t / restD) * 1000, partial: true });
  }
  return out;
}

/** Reduce a ≤ max puntos manteniendo primero y último (índices alineados). */
export function decimateIndices(n, max) {
  if (n <= max) return Array.from({ length: n }, (_, i) => i);
  const step = (n - 1) / (max - 1);
  const out = [];
  for (let k = 0; k < max; k += 1) out.push(Math.round(k * step));
  return [...new Set(out)];
}

/* ---------- Repetición animada ---------- */

/**
 * Posición de la animación para un avance 0..1. Con tiempos, avanza según el
 * tiempo real del entreno (se ve dónde fue más rápido); sin ellos, por puntos.
 * @returns {{idx: number, point: [number, number], km: number|null, elapsedS: number|null, paceS: number|null}}
 */
export function replayAt({ coords, dist, time }, progress) {
  const n = coords?.length || 0;
  if (!n) return null;
  const p = Math.max(0, Math.min(1, progress));
  const hasT = Array.isArray(time) && time.length === n && time[n - 1] > time[0];
  let idx;
  let frac = 0;
  if (hasT) {
    const target = time[0] + p * (time[n - 1] - time[0]);
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (time[mid] <= target) lo = mid; else hi = mid - 1;
    }
    idx = lo;
    const span = idx < n - 1 ? time[idx + 1] - time[idx] : 0;
    frac = span > 0 ? (target - time[idx]) / span : 0;
  } else {
    const f = p * (n - 1);
    idx = Math.floor(f);
    frac = f - idx;
  }
  const a = coords[idx];
  const b = coords[Math.min(n - 1, idx + 1)];
  const point = [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac];
  const hasD = Array.isArray(dist) && dist.length === n;
  const km = hasD ? (dist[idx] + ((dist[Math.min(n - 1, idx + 1)] - dist[idx]) * frac)) / 1000 : null;
  const elapsedS = hasT ? time[idx] - time[0] + (time[Math.min(n - 1, idx + 1)] - time[idx]) * frac : null;
  // Ritmo de los últimos ~200 m.
  let paceS = null;
  if (hasD && hasT) {
    let j = idx;
    while (j > 0 && dist[idx] - dist[j] < 200) j -= 1;
    const dd = dist[idx] - dist[j];
    const dt = time[idx] - time[j];
    if (dd > 30 && dt > 0) paceS = (dt / dd) * 1000;
  }
  return { idx, point, km, elapsedS, paceS };
}

/** Tramos visibles hasta idx (el último cortado y terminado en `point`). */
export function segmentsUpTo(segments, idx, point) {
  const out = [];
  for (const s of segments || []) {
    const from = s.fromIdx ?? 0;
    const to = s.toIdx ?? from + s.positions.length - 1;
    if (from > idx) break;
    if (to <= idx) {
      out.push(s);
      continue;
    }
    const cut = s.positions.slice(0, idx - from + 1);
    if (point) cut.push(point);
    out.push({ ...s, positions: cut });
    break;
  }
  return out;
}

export function fmtClock(secs) {
  if (!(secs >= 0)) return "—";
  const s = Math.round(secs);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
