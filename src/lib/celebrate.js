/**
 * Celebraciones: insignia nueva o semana completa. Se disparan con un evento
 * para no cablear estado entre hooks; <CelebrationHost> las muestra.
 */
export const CELEBRATE_EVENT = "raf:celebrate";

export function celebrate(detail) {
  try {
    globalThis.dispatchEvent?.(new CustomEvent(CELEBRATE_EVENT, { detail }));
  } catch {
    /* ignore */
  }
}

const ymd = (w) => String(w?.scheduled_date || "").slice(0, 10);

/** Lunes (YYYY-MM-DD) de la semana de una fecha YYYY-MM-DD. */
export function mondayYmd(dateYmd) {
  const [y, m, d] = dateYmd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
  return dt.toISOString().slice(0, 10);
}

/** ¿Quedó completa la semana de `dateYmd`? (≥ 2 sesiones, todas hechas). */
export function weekCompletion(workouts, dateYmd) {
  const mon = mondayYmd(dateYmd);
  const [y, m, d] = mon.split("-").map(Number);
  const sun = new Date(Date.UTC(y, m - 1, d + 6)).toISOString().slice(0, 10);
  const list = (workouts || []).filter((w) => ymd(w) >= mon && ymd(w) <= sun);
  const done = list.filter((w) => w.done).length;
  return { monday: mon, done, total: list.length, complete: list.length >= 2 && done === list.length };
}

/** Una sola celebración por semana y atleta en este dispositivo. */
export function claimWeekCelebration(athleteId, monday, storage = globalThis.localStorage) {
  const key = `raf_week_celebrated_${athleteId}_${monday}`;
  try {
    if (storage?.getItem(key) === "1") return false;
    storage?.setItem(key, "1");
    return true;
  } catch {
    return false;
  }
}
