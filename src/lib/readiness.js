/**
 * Disposición del día a partir del bienestar de intervals.icu (puro).
 *
 * Señales (cada una suma una alerta):
 *  - VFC de hoy más de 10 % por debajo de su promedio de los 7 días previos.
 *  - Pulso en reposo 5+ lpm por encima de su promedio.
 *  - Sueño de menos de 6 h (o puntaje de sueño < 60).
 * 0 señales → verde, 1 → amarillo, 2+ → rojo. Sin datos de hoy → null.
 */
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function readinessFromWellness(rows, todayYmd) {
  const byDay = new Map((rows || []).map((r) => [String(r.id || r.date || "").slice(0, 10), r]));
  const today = byDay.get(todayYmd);
  if (!today) return null;
  const prior = [...byDay.entries()]
    .filter(([d]) => d < todayYmd)
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 7)
    .map(([, r]) => r);

  const flags = [];
  const metrics = {};
  const hrv = num(today.hrv);
  const hrvBase = prior.map((r) => num(r.hrv)).filter(Boolean);
  if (hrv && hrvBase.length >= 4) {
    const m = mean(hrvBase);
    metrics.hrv = { today: Math.round(hrv), base: Math.round(m) };
    const drop = Math.round((1 - hrv / m) * 100);
    if (drop >= 10) flags.push(`VFC ${drop} % bajo su promedio (${Math.round(hrv)} vs ${Math.round(m)})`);
  }
  const rhr = num(today.restingHR);
  const rhrBase = prior.map((r) => num(r.restingHR)).filter(Boolean);
  if (rhr && rhrBase.length >= 4) {
    const m = mean(rhrBase);
    metrics.rhr = { today: Math.round(rhr), base: Math.round(m) };
    const up = Math.round(rhr - m);
    if (up >= 5) flags.push(`Pulso en reposo +${up} lpm (${Math.round(rhr)})`);
  }
  const sleep = num(today.sleepSecs);
  const score = num(today.sleepScore);
  if (sleep) metrics.sleepH = Math.round((sleep / 3600) * 10) / 10;
  if ((sleep && sleep < 6 * 3600) || (score && score < 60)) {
    const h = sleep ? `${Math.floor(sleep / 3600)} h ${String(Math.round((sleep % 3600) / 60)).padStart(2, "0")} min` : null;
    flags.push(h ? `Durmió ${h}` : `Sueño de baja calidad (${Math.round(score)}/100)`);
  }
  const hasAny = Object.keys(metrics).length > 0 || score != null;
  if (!hasAny) return null;
  const status = flags.length >= 2 ? "red" : flags.length === 1 ? "yellow" : "green";
  return { status, flags, metrics };
}

export const READINESS_LABEL = { green: "Lista", yellow: "Atención", red: "Baja" };
export const READINESS_COLOR = { green: "#16a34a", yellow: "#eab308", red: "#dc2626" };

export function readinessAdvice(r, hasQualityToday) {
  if (!r || r.status === "green") return "";
  if (r.status === "red") return hasQualityToday ? "Cambia la calidad de hoy por un rodaje suave o descanso." : "Hoy suave o descanso.";
  return hasQualityToday ? "Haz la sesión por sensaciones; si no responde, córtala." : "Escucha al cuerpo hoy.";
}
