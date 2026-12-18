/**
 * Reparto de intensidad por zonas de FC (puro) a partir de las actividades de
 * intervals.icu (icu_hr_zone_times = segundos por zona, Z1 primero).
 *
 * Suave = Z1+Z2 · Media = Z3 · Fuerte = Z4 en adelante. Referencia 80/20:
 * ~80 % del tiempo suave. Mucha zona media es el error más común (rodajes
 * demasiado rápidos).
 */
const RUN = /run/i;

function mondayOf(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}

export function splitZones(times) {
  const z = (Array.isArray(times) ? times : []).map((v) => (Number(v) > 0 ? Number(v) : 0));
  const low = (z[0] || 0) + (z[1] || 0);
  const mid = z[2] || 0;
  const high = z.slice(3).reduce((a, b) => a + b, 0);
  return { low, mid, high, total: low + mid + high };
}

/**
 * @param {Array} activities actividades de intervals.icu
 * @param {{weeks: number, todayYmd: string}} opts
 * @returns {{weeks: Array<{weekStart, low, mid, high, total}>, last4: {low, mid, high, total, lowPct, midPct, highPct}|null, verdict: string|null}}
 */
export function weeklyZoneDistribution(activities, { weeks = 8, todayYmd }) {
  const thisMonday = mondayOf(todayYmd);
  const starts = [];
  for (let i = weeks - 1; i >= 0; i -= 1) {
    const [y, m, d] = thisMonday.split("-").map(Number);
    starts.push(new Date(Date.UTC(y, m - 1, d - 7 * i)).toISOString().slice(0, 10));
  }
  const byWeek = new Map(starts.map((s) => [s, { weekStart: s, low: 0, mid: 0, high: 0, total: 0 }]));
  for (const a of activities || []) {
    if (!RUN.test(String(a?.type || ""))) continue;
    const day = String(a.start_date_local || a.start_date || "").slice(0, 10);
    if (!day) continue;
    const wk = byWeek.get(mondayOf(day));
    if (!wk) continue;
    const z = splitZones(a.icu_hr_zone_times);
    wk.low += z.low;
    wk.mid += z.mid;
    wk.high += z.high;
    wk.total += z.total;
  }
  const list = [...byWeek.values()];
  const last = list.slice(-4).reduce((acc, w) => ({ low: acc.low + w.low, mid: acc.mid + w.mid, high: acc.high + w.high, total: acc.total + w.total }), { low: 0, mid: 0, high: 0, total: 0 });
  let last4 = null;
  let verdict = null;
  if (last.total >= 3600) {
    const pct = (v) => Math.round((v / last.total) * 100);
    last4 = { ...last, lowPct: pct(last.low), midPct: pct(last.mid), highPct: pct(last.high) };
    if (last4.lowPct >= 75) verdict = `Bien repartido: ${last4.lowPct} % suave.`;
    else if (last4.midPct >= 20) verdict = `Mucho tiempo en zona media (${last4.midPct} %): los rodajes suaves probablemente van rápido.`;
    else verdict = `Poco tiempo suave (${last4.lowPct} %): conviene más volumen en Z1–Z2.`;
  }
  return { weeks: list, last4, verdict };
}
