/**
 * Resumen mensual (puro): rango del mes anterior y textos para el atleta y el coach.
 */
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export const MONTHLY_KIND = "monthly_summary";
export const MONTHLY_COACH_KIND = "monthly_summary_coach";

/** Mes anterior a todayYmd: { from, to, name }. */
export function previousMonth(todayYmd) {
  const [y, m] = todayYmd.split("-").map(Number);
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const mm = String(pm).padStart(2, "0");
  return { from: `${py}-${mm}-01`, to: `${py}-${mm}-${String(last).padStart(2, "0")}`, name: MESES[pm - 1] };
}

const pos = (v) => (Number(v) > 0 ? Number(v) : null);

/**
 * @param {{name, month, workouts, precisions: number[], lowPct?: number|null, vdotFrom?, vdotTo?}} p
 */
export function athleteMonthStats({ workouts, precisions = [], lowPct = null, vdotFrom = null, vdotTo = null }) {
  const planned = (workouts || []).filter((w) => !["rest", "descanso"].includes(String(w.type || "")));
  const done = planned.filter((w) => w.done || pos(w.actual_distance_km) || pos(w.manual_distance_km));
  const km = done.reduce((s, w) => s + (pos(w.actual_distance_km) ?? pos(w.manual_distance_km) ?? 0), 0);
  const precision = precisions.length ? Math.round(precisions.reduce((a, b) => a + b, 0) / precisions.length) : null;
  return {
    planned: planned.length,
    done: done.length,
    adherence: planned.length ? Math.round((done.length / planned.length) * 100) : null,
    km: Math.round(km),
    precision,
    qualitySessions: precisions.length,
    lowPct,
    vdotFrom,
    vdotTo,
  };
}

export function athleteMonthCopy(month, s) {
  if (!s.planned) return null;
  const parts = [`${s.done}/${s.planned} entrenos (${s.adherence} %)`, `${s.km} km`];
  if (s.precision != null) parts.push(`precisión en series ${s.precision} %`);
  if (s.lowPct != null) parts.push(`${s.lowPct} % suave`);
  if (s.vdotFrom && s.vdotTo && s.vdotTo !== s.vdotFrom) parts.push(`VDOT ${String(s.vdotFrom).replace(".", ",")} → ${String(s.vdotTo).replace(".", ",")}`);
  const cap = month.charAt(0).toUpperCase() + month.slice(1);
  return { title: `📈 Tu ${month}`, body: `${cap}: ${parts.join(" · ")}.` };
}

export function coachMonthCopy(month, rows) {
  const valid = rows.filter((r) => r.stats.planned);
  if (!valid.length) return null;
  const planned = valid.reduce((s, r) => s + r.stats.planned, 0);
  const done = valid.reduce((s, r) => s + r.stats.done, 0);
  const team = Math.round((done / planned) * 100);
  const first = (n) => String(n || "Atleta").split(/\s+/)[0];
  const sorted = [...valid].sort((a, b) => a.stats.adherence - b.stats.adherence);
  const low = sorted.filter((r) => r.stats.adherence < 70).slice(0, 2).map((r) => `${first(r.name)} ${r.stats.adherence} %`);
  const prec = valid.filter((r) => r.stats.precision != null).sort((a, b) => b.stats.precision - a.stats.precision)[0];
  const parts = [`Equipo ${team} % (${done}/${planned})`];
  if (low.length) parts.push(`más bajo: ${low.join(", ")}`);
  if (prec) parts.push(`mejor precisión en series: ${first(prec.name)} ${prec.stats.precision} %`);
  return { title: `📈 Resumen de ${month} del equipo`, body: `${parts.join(" · ")}.` };
}
