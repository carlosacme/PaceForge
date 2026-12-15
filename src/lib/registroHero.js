/**
 * Cifras grandes de la cabecera del registro: lo que corrió (reloj o manual)
 * con el plan como referencia pequeña. Solo las que tienen dato.
 */
const pos = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

function fmtPaceS(s) {
  const n = Math.round(s);
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
}

function fmtMin(min) {
  const m = Math.round(min);
  if (m < 60) return { value: String(m), unit: "min" };
  return { value: `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`, unit: "h" };
}

export function registroHeroStats(w) {
  if (!w) return [];
  const km = pos(w.actual_distance_km) ?? pos(w.manual_distance_km);
  const min = pos(w.actual_duration_min) ?? pos(w.manual_duration_min);
  const planKm = pos(w.total_km);
  const planMin = pos(w.duration_min);
  let pace = pos(w.actual_avg_pace_s);
  if (!pace && km && min) pace = (min * 60) / km;
  const hr = pos(w.actual_avg_hr) ?? pos(w.manual_avg_hr);
  const hrMax = pos(w.actual_max_hr) ?? pos(w.manual_max_hr);
  const out = [];
  if (km) out.push({ label: "Distancia", value: km.toFixed(km >= 10 ? 1 : 2), unit: "km", sub: planKm ? `plan ${planKm} km` : null });
  if (min) {
    const t = fmtMin(min);
    out.push({ label: "Tiempo", value: t.value, unit: t.unit, sub: planMin ? `plan ${planMin} min` : null });
  }
  if (pace) out.push({ label: "Ritmo", value: fmtPaceS(pace), unit: "/km", sub: null });
  if (hr) out.push({ label: "FC media", value: String(Math.round(hr)), unit: "lpm", sub: hrMax ? `máx ${Math.round(hrMax)}` : null });
  return out;
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

/** "2026-12-15" → "mar 15 dic" */
export function formatRegistroDate(ymd) {
  const s = String(ymd || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${DIAS[dt.getUTCDay()]} ${d} ${MESES[m - 1]}`;
}
