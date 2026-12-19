/**
 * Evolución de los análisis de técnica: compara el más reciente con el primero.
 * Puro (se prueba en node).
 */
const BETTER = {
  // Para cada métrica: función que dice si el cambio de a→b es mejora.
  lean: (a, b) => Math.abs(b - 7.5) < Math.abs(a - 7.5),
  knee: (a, b) => Math.abs(b - 21) < Math.abs(a - 21),
  overstride: (a, b) => b < a,
  cadence: (a, b) => Math.abs(b - 177) < Math.abs(a - 177),
  osc: (a, b) => b < a,
  arms: (a, b) => Math.abs(b - 90) < Math.abs(a - 90),
};
const RAW_KEY = { lean: "trunkLean", knee: "kneeFlex", overstride: "overstrideRatio", cadence: "cadence", osc: "oscCm", arms: "elbow" };
const LABEL = { lean: "Tronco", knee: "Rodilla", overstride: "Pie vs cadera", cadence: "Cadencia", osc: "Rebote", arms: "Codo" };

export function fmtRaw(id, v) {
  if (v == null || !Number.isFinite(Number(v))) return "—";
  const n = Number(v);
  if (id === "overstride") return `${Math.round(n * 100)} %`;
  if (id === "cadence") return `${Math.round(n)} ppm`;
  if (id === "osc") return `${(Math.round(n * 10) / 10).toLocaleString("es-CO")} cm`;
  return `${Math.round(n)}°`;
}

/** rows: análisis ordenados del más reciente al más viejo. */
export function formEvolution(rows) {
  const list = (rows || []).filter((r) => r && r.raw);
  if (list.length < 2) return [];
  const last = list[0]; const first = list[list.length - 1];
  return Object.keys(RAW_KEY).map((id) => {
    const a = Number(first.raw[RAW_KEY[id]]); const b = Number(last.raw[RAW_KEY[id]]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    const same = Math.abs(b - a) < (id === "overstride" ? 0.02 : id === "osc" ? 0.4 : 1.5);
    return { id, label: LABEL[id], from: fmtRaw(id, a), to: fmtRaw(id, b), trend: same ? "same" : BETTER[id](a, b) ? "better" : "worse" };
  }).filter(Boolean);
}

/** Fila para guardar a partir del reporte de analyzeRunningForm. */
export function analysisRow(report, { athleteId, heightCm }) {
  return {
    athlete_id: athleteId,
    score: report.score,
    metrics: report.metrics.map((m) => ({ id: m.id, label: m.label, value: m.value, status: m.status })),
    raw: report.raw,
    height_cm: Math.round(Number(heightCm)) || null,
  };
}
