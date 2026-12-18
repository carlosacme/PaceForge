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
  if (n < 2) return coords?.length ? [{ positions: coords, paceS: null, zone: 1, color: ZONE_COLORS[1].color }] : [];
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
    return { positions: coords.slice(s.from, s.to + 1), paceS: s.paceS, zone, color: ZONE_COLORS[zone].color };
  });
  // Une tramos vecinos del mismo color: menos capas en el mapa.
  const merged = [];
  for (const s of segs) {
    const last = merged[merged.length - 1];
    if (last && last.zone === s.zone) last.positions = last.positions.concat(s.positions.slice(1));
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
