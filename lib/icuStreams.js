/**
 * Streams de una actividad de intervals.icu → coords + distancia + tiempo
 * alineados (filtra GPS perdido) y reducidos a ≤ maxPoints.
 *
 * La API devuelve un array [{type, data, data2?}] o un objeto por tipo.
 * latlng: data = latitudes, data2 = longitudes (o data = [[lat, lng]]).
 */
import { decimateIndices } from "../src/lib/routeMap.js";

function pick(raw, type) {
  if (Array.isArray(raw)) return raw.find((s) => String(s?.type || "").toLowerCase() === type) || null;
  if (raw && typeof raw === "object") return raw[type] || null;
  return null;
}

export function parseIcuStreams(raw, { maxPoints = 2000 } = {}) {
  const ll = pick(raw, "latlng") || (Array.isArray(raw) ? raw[0] : null);
  const ds = pick(raw, "distance");
  const ts = pick(raw, "time");
  const as = pick(raw, "altitude") || pick(raw, "fixed_altitude");
  const hs = pick(raw, "heartrate");
  const lats = Array.isArray(ll?.data) ? ll.data : [];
  const lngs = Array.isArray(ll?.data2) ? ll.data2 : null;
  const dist = Array.isArray(ds?.data) ? ds.data : null;
  const time = Array.isArray(ts?.data) ? ts.data : null;
  const altA = Array.isArray(as?.data) ? as.data : null;
  const hrA = Array.isArray(hs?.data) ? hs.data : null;

  const pts = [];
  for (let i = 0; i < lats.length; i += 1) {
    let lat;
    let lng;
    if (lngs) {
      lat = Number(lats[i]);
      lng = Number(lngs[i]);
    } else if (Array.isArray(lats[i])) {
      lat = Number(lats[i][0]);
      lng = Number(lats[i][1]);
    } else continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    if (lat === 0 && lng === 0) continue;
    const d = dist ? Number(dist[i]) : NaN;
    const t = time ? Number(time[i]) : NaN;
    const al = altA ? Number(altA[i]) : NaN;
    const hr = hrA ? Number(hrA[i]) : NaN;
    pts.push([lat, lng, Number.isFinite(d) ? d : null, Number.isFinite(t) ? t : null, Number.isFinite(al) ? al : null, Number.isFinite(hr) && hr > 30 && hr < 240 ? hr : null]);
  }
  const idx = decimateIndices(pts.length, maxPoints);
  const sel = idx.map((i) => pts[i]);
  const coords = sel.map((p) => [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6]);
  const hasDT = sel.length > 1 && sel.every((p) => p[2] != null && p[3] != null);
  // Altitud y pulso: opcionales; se mandan solo si cubren casi todo el recorrido.
  const share = (k) => (sel.length ? sel.filter((p) => p[k] != null).length / sel.length : 0);
  const fill = (k, digits) => {
    if (share(k) < 0.8) return null;
    let last = sel.find((p) => p[k] != null)?.[k] ?? null;
    return sel.map((p) => {
      if (p[k] != null) last = p[k];
      return last == null ? null : Math.round(last * digits) / digits;
    });
  };
  return {
    coords,
    dist: hasDT ? sel.map((p) => Math.round(p[2] * 10) / 10) : null,
    time: hasDT ? sel.map((p) => Math.round(p[3])) : null,
    alt: fill(4, 10),
    hr: fill(5, 1),
  };
}
