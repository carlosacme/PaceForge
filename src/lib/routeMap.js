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

/* ---------- Mapa v3: estilos, color por pulso/pendiente, perfil ---------- */

/** Capas de fondo. Todas gratuitas con atribución. */
export const MAP_STYLES = [
  { id: "streets", label: "Calles", url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19 },
  { id: "satellite", label: "Satélite", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", attribution: "Imágenes &copy; Esri, Maxar, Earthstar Geographics", maxZoom: 19 },
  { id: "terrain", label: "Relieve", url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, SRTM | &copy; <a href="https://opentopomap.org">OpenTopoMap</a>', maxZoom: 17 },
];

/** Bandas de pendiente, de bajada fuerte a subida fuerte. */
export const GRADE_BANDS = [
  { label: "Bajada fuerte", max: -4, color: "#2563eb" },
  { label: "Bajada", max: -1.5, color: "#38bdf8" },
  { label: "Plano", max: 1.5, color: "#a3e635" },
  { label: "Subida", max: 4, color: "#f97316" },
  { label: "Subida fuerte", max: Infinity, color: "#dc2626" },
];

/** Bandas de pulso relativas a la FC máxima (o a la más alta del entreno). */
export const HR_BANDS = [
  { label: "Z1", max: 0.68, color: "#94a3b8" },
  { label: "Z2", max: 0.78, color: "#22c55e" },
  { label: "Z3", max: 0.86, color: "#eab308" },
  { label: "Z4", max: 0.93, color: "#f97316" },
  { label: "Z5", max: Infinity, color: "#dc2626" },
];

/** Media móvil centrada (por distancia, ventana en metros). */
export function smoothByDistance(values, dist, windowM = 60) {
  const n = Math.min(values?.length || 0, dist?.length || 0);
  if (!n) return [];
  const out = new Array(n);
  let lo = 0; let hi = 0; let sum = 0; let cnt = 0;
  for (let i = 0; i < n; i += 1) {
    while (hi < n && dist[hi] - dist[i] <= windowM / 2) { if (values[hi] != null) { sum += values[hi]; cnt += 1; } hi += 1; }
    while (dist[i] - dist[lo] > windowM / 2) { if (values[lo] != null) { sum -= values[lo]; cnt -= 1; } lo += 1; }
    out[i] = cnt ? sum / cnt : values[i];
  }
  return out;
}

/** Pendiente (%) por punto, con altitud suavizada. */
export function gradeSeries(dist, alt, { windowM = 80 } = {}) {
  const n = Math.min(dist?.length || 0, alt?.length || 0);
  if (n < 2) return null;
  const a = smoothByDistance(alt, dist, windowM);
  const out = new Array(n).fill(0);
  let j = 0;
  for (let i = 0; i < n; i += 1) {
    while (j < n - 1 && dist[j] - dist[i] < windowM) j += 1;
    let k = i;
    while (k > 0 && dist[i] - dist[k] < windowM) k -= 1;
    const dd = dist[j] - dist[k];
    out[i] = dd > 10 ? Math.max(-30, Math.min(30, ((a[j] - a[k]) / dd) * 100)) : 0;
  }
  return out;
}

/** Desnivel positivo y negativo (m) con umbral para no sumar ruido del GPS. */
export function elevationGain(alt, { threshold = 3 } = {}) {
  if (!Array.isArray(alt) || alt.length < 2) return null;
  let up = 0; let down = 0; let ref = alt.find((v) => v != null);
  if (ref == null) return null;
  for (const v of alt) {
    if (v == null) continue;
    if (v - ref >= threshold) { up += v - ref; ref = v; } else if (ref - v >= threshold) { down += ref - v; ref = v; }
  }
  const vals = alt.filter((v) => v != null);
  return { up: Math.round(up), down: Math.round(down), min: Math.round(Math.min(...vals)), max: Math.round(Math.max(...vals)) };
}

const bandIdx = (v, bands) => {
  let i = 0;
  while (i < bands.length - 1 && v > bands[i].max) i += 1;
  return i;
};

/**
 * Tramos coloreados por un valor por punto (pulso o pendiente), mismo formato
 * que paceSegments: { positions, fromIdx, toIdx, zone, color }.
 */
export function valueSegments(coords, dist, values, bandFor, { segM = 100 } = {}) {
  const n = Math.min(coords?.length || 0, dist?.length || 0, values?.length || 0);
  if (n < 2) return [];
  const raw = [];
  let start = 0;
  for (let i = 1; i < n; i += 1) {
    if (dist[i] - dist[start] >= segM || i === n - 1) {
      let sum = 0; let cnt = 0;
      for (let k = start; k <= i; k += 1) if (values[k] != null) { sum += values[k]; cnt += 1; }
      const zone = cnt ? bandFor(sum / cnt) : 0;
      raw.push({ from: start, to: i, zone });
      start = i;
    }
  }
  const merged = [];
  for (const s of raw) {
    const last = merged[merged.length - 1];
    if (last && last.zone === s.zone) last.toIdx = s.to;
    else merged.push({ fromIdx: s.from, toIdx: s.to, zone: s.zone });
  }
  return merged.map((s) => ({ ...s, positions: coords.slice(s.fromIdx, s.toIdx + 1) }));
}

export function gradeSegments(coords, dist, alt) {
  const g = gradeSeries(dist, alt);
  if (!g) return [];
  return valueSegments(coords, dist, g, (v) => bandIdx(v, GRADE_BANDS)).map((s) => ({ ...s, color: GRADE_BANDS[s.zone].color }));
}

export function hrSegments(coords, dist, hr, maxHr) {
  const vals = (hr || []).filter((v) => v != null);
  if (!vals.length) return [];
  const top = Number(maxHr) > 100 ? Number(maxHr) : Math.max(...vals);
  return valueSegments(coords, dist, hr, (v) => bandIdx(v / top, HR_BANDS)).map((s) => ({ ...s, color: HR_BANDS[s.zone].color }));
}

/** Índices [desde, hasta] del km número `km` (1 = primer km). */
export function kmRange(dist, km) {
  const n = dist?.length || 0;
  if (!n) return null;
  const a = (km - 1) * 1000; const b = km * 1000;
  let from = -1; let to = -1;
  for (let i = 0; i < n; i += 1) {
    if (from < 0 && dist[i] >= a) from = Math.max(0, i - 1);
    if (dist[i] <= b) to = i;
  }
  if (from < 0) return null;
  to = Math.min(n - 1, Math.max(to + 1, from + 1));
  return { from, to };
}

/** Índice más cercano a una distancia (m). */
export function idxAtDistance(dist, m) {
  const n = dist?.length || 0;
  if (!n) return 0;
  let lo = 0; let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (dist[mid] < m) lo = mid + 1; else hi = mid;
  }
  return lo > 0 && Math.abs(dist[lo - 1] - m) < Math.abs(dist[lo] - m) ? lo - 1 : lo;
}

/** Ritmo (s/km) alrededor de un índice, en una ventana de ±windowM. */
export function paceAround(dist, time, i, windowM = 100) {
  const n = Math.min(dist?.length || 0, time?.length || 0);
  if (n < 2) return null;
  let a = i; let b = i;
  while (a > 0 && dist[i] - dist[a] < windowM) a -= 1;
  while (b < n - 1 && dist[b] - dist[i] < windowM) b += 1;
  const dd = dist[b] - dist[a]; const dt = time[b] - time[a];
  return dd > 5 && dt > 0 ? (dt / dd) * 1000 : null;
}
