/**
 * Fechas del calendario del atleta. Sin imports de componentes para que
 * node --test pueda cargarlo (appShared arrastra el cliente de Supabase).
 * formatLocalYMD / scheduledYmd replican los de appShared.
 */
const formatLocalYMD = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function scheduledYmd(raw) {
  if (raw == null || raw === "") return "";
  const t = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const d = raw instanceof Date ? raw : new Date(t);
  return Number.isNaN(d.getTime()) ? "" : formatLocalYMD(d);
}

/** Lunes (00:00 local) de la semana de `date`. */
export function mondayOf(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dow = (d.getDay() + 6) % 7; // 0 = lunes
  d.setDate(d.getDate() - dow);
  return d;
}

export function addDaysYmd(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  return formatLocalYMD(new Date(y, m - 1, d + n));
}

/** Entreno a destacar: el de hoy pendiente; si no, el próximo en 7 días. */
export function pickNextWorkout(workouts, todayYmd) {
  const limit = addDaysYmd(todayYmd, 7);
  const rows = (workouts || [])
    .map((w) => ({ w, d: scheduledYmd(w.scheduled_date) }))
    .filter(({ w, d }) => d && !w.done && d >= todayYmd && d <= limit)
    .sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : Number(a.w.id) - Number(b.w.id)));
  return rows[0] || null;
}

