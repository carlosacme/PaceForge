/**
 * Salud de la conexión reloj → intervals.icu → app (puro: front y crons).
 *
 * intervals.icu deja "dormida" (no procesa actividades nuevas) la cuenta
 * gratuita que lleva ~90 días sin que el atleta entre al sitio. Nuestra app
 * usa su API, pero eso no cuenta como visita: el atleta tiene que abrir
 * intervals.icu de vez en cuando. Caso Alfonso: avisada el 10 nov, inactiva
 * el 17 nov, y desde ahí sus entrenos no llegaron.
 */

export const ICU_SETTINGS_URL = "https://intervals.icu/settings";
export const ICU_DORMANT_DAYS = 90;
/** Recordatorio para entrar a intervals.icu: holgado antes de los 90 días. */
export const ICU_KEEPALIVE_DAYS = 60;
/** El aviso «no llegó tu entreno» al atleta va como mucho cada 3 días. */
export const ATHLETE_MISS_COOLDOWN_HOURS = 72;

export const ATHLETE_WATCH_MISS_KIND = "athlete_watch_sync_miss";
export const ICU_KEEPALIVE_KIND = "icu_keepalive";

const NON_RUN = new Set(["strength", "fuerza", "rest", "descanso", "cross", "gym", "recovery"]);
const isRun = (w) => !NON_RUN.has(String(w?.type || "").toLowerCase());
const ymdOf = (raw) => String(raw || "").slice(0, 10);
const pos = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const hasWatchData = (w) => Boolean(w?.actual_synced_at || w?.intervals_activity_id || pos(w?.actual_distance_km));

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const addDays = (ymd, n) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export function fmtDayEs(ymd) {
  const [, m, d] = String(ymd).split("-").map(Number);
  return m && d ? `${d} ${MESES[m - 1]}` : "";
}

/**
 * ¿Llegan los entrenos del reloj?
 *  - "down": 2+ entrenos pasados (últimos 30 días, después del último dato)
 *    sin datos del reloj ni km a mano, y el reloj lleva 5+ días callado.
 *  - "ok": hay datos recientes o no hay suficientes faltantes.
 *  - "unknown": no hay entrenos pasados para juzgar.
 * @returns {{status: "ok"|"down"|"unknown", lastDataYmd: string|null, missed: number}}
 */
export function watchConnectionHealth(workouts, todayYmd) {
  if (!todayYmd) return { status: "unknown", lastDataYmd: null, missed: 0 };
  const from = addDays(todayYmd, -30);
  const past = (workouts || []).filter((w) => isRun(w) && ymdOf(w.scheduled_date) < todayYmd);
  let lastDataYmd = null;
  for (const w of past) {
    const d = ymdOf(w.scheduled_date);
    if (hasWatchData(w) && (!lastDataYmd || d > lastDataYmd)) lastDataYmd = d;
  }
  const recent = past.filter((w) => ymdOf(w.scheduled_date) >= from);
  if (!recent.length) return { status: "unknown", lastDataYmd, missed: 0 };
  const missed = recent.filter((w) => {
    const d = ymdOf(w.scheduled_date);
    return (!lastDataYmd || d > lastDataYmd) && !hasWatchData(w) && !pos(w.manual_distance_km);
  }).length;
  const silentDays = lastDataYmd ? daysBetween(lastDataYmd, todayYmd) : Infinity;
  const status = missed >= 2 && silentDays >= 5 ? "down" : "ok";
  return { status, lastDataYmd, missed };
}

/** Pasos para el atleta (banner y push): sincronizar y entrar a intervals.icu. */
export const ICU_FIX_STEPS = [
  "Abre Garmin Connect o COROS y sincroniza el reloj.",
  "Entra a intervals.icu e inicia sesión. Si dice que tu cuenta está inactiva, reactívala.",
  "Si faltan entrenos, en intervals.icu ve a Configuración → Conexiones y usa «Descargar datos antiguos».",
];

export function athleteWatchDownCopy(health) {
  const since = health?.lastDataYmd ? `desde el ${fmtDayEs(health.lastDataYmd)}` : "todavía";
  const n = health?.missed || 0;
  return {
    title: "Tus entrenos no están llegando del reloj",
    body: `No recibimos datos de tu reloj ${since}${n ? ` (${n} entrenos sin datos)` : ""}. Si sí corriste, revisa esto:`,
    steps: ICU_FIX_STEPS,
  };
}

export function coachWatchDownCopy(health) {
  const since = health?.lastDataYmd ? `desde el ${fmtDayEs(health.lastDataYmd)}` : "desde que se conectó";
  const n = health?.missed || 0;
  return {
    title: `Sin datos del reloj ${since}`,
    body: `${n} entrenos sin datos. ¿No corrió, no sincronizó o su cuenta de intervals.icu quedó inactiva (pasa tras ${ICU_DORMANT_DAYS} días sin entrar)? En su app ya le aparecen los pasos para arreglarlo.`,
  };
}

export function athleteWatchMissPush(workoutTitle) {
  const t = (workoutTitle && String(workoutTitle).trim()) || "Tu entreno";
  return {
    title: "⌚ Tu entreno de ayer no llegó",
    body: `«${t}» no tiene datos del reloj. Si corriste: sincroniza Garmin Connect / COROS y entra a intervals.icu (si tu cuenta quedó inactiva, reactívala).`,
  };
}

export function icuKeepalivePush() {
  return {
    title: "🔗 Entra a intervals.icu",
    body: `Solo inicia sesión en intervals.icu. Si pasan ${ICU_DORMANT_DAYS} días sin entrar, tu cuenta se inactiva y tus entrenos dejan de llegar a la app.`,
  };
}

/**
 * ¿Toca recordatorio de intervals.icu? Conexión con 60+ días y sin
 * recordatorio en los últimos 60 días.
 */
export function isKeepaliveDue({ connectedAtIso, lastReminderIso = null, nowMs }) {
  const ms = ICU_KEEPALIVE_DAYS * 86400000;
  const connected = Date.parse(connectedAtIso || "");
  if (!Number.isFinite(connected) || nowMs - connected < ms) return false;
  const last = Date.parse(lastReminderIso || "");
  return !Number.isFinite(last) || nowMs - last >= ms;
}
