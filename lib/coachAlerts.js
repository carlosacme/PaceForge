/**
 * lib/coachAlerts.js
 * -----------------------------------------------------------
 * Bandeja "Requiere tu atención" del Panel del coach.
 * Puro (sin red): recibe lo que el Panel ya cargó y devuelve
 * alertas ordenadas por prioridad.
 *
 *  - unread   chats del atleta sin leer                  (alta)
 *  - not100   aviso "No estoy al 100%" en athlete_notes  (alta)
 *  - rpe      RPE >= 9 en un entreno hecho esta semana   (media)
 *  - missed   entreno de días pasados sin registrar      (media)
 *  - noplan   sin entrenos en los próximos 7 días        (baja)
 * -----------------------------------------------------------
 */

const NOT100_RE = /\[No estoy al 100%[^\]]*\]\s*([^\n]*)/i;
const SEVERITY = { high: 0, medium: 1, low: 2 };

const ymdOf = (raw) => String(raw || "").slice(0, 10);

function rpeOf(w) {
  const n = Number(w?.rpe);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * @param {object} p
 * @param {Array} p.athletes          [{ id, name }]
 * @param {Array} p.weekWorkouts      workouts de la semana en curso
 * @param {Array} p.upcomingWorkouts  workouts de hoy a hoy+7 ({ athlete_id })
 * @param {Object} p.unreadByAthlete  { [athleteId]: n }
 * @param {string} p.todayYmd         "YYYY-MM-DD"
 * @param {boolean} [p.upcomingLoaded] false = no evaluar "sin plan"
 */
export function buildCoachAlerts({ athletes = [], weekWorkouts = [], upcomingWorkouts = [], unreadByAthlete = {}, todayYmd, upcomingLoaded = true }) {
  const byId = new Map((athletes || []).map((a) => [String(a.id), a]));
  const alerts = [];
  const push = (a) => { if (byId.has(String(a.athleteId))) alerts.push({ ...a, athlete: byId.get(String(a.athleteId)) }); };

  for (const [id, n] of Object.entries(unreadByAthlete || {})) {
    if (Number(n) > 0) {
      push({ key: `unread-${id}`, kind: "unread", severity: "high", athleteId: id, title: `${n} mensaje${n === 1 ? "" : "s"} sin leer`, detail: "Chat", cta: "Responder" });
    }
  }

  const missedByAthlete = new Map();
  for (const w of weekWorkouts || []) {
    const id = String(w.athlete_id);
    const d = ymdOf(w.scheduled_date);
    const m = NOT100_RE.exec(String(w.athlete_notes || ""));
    if (m) {
      push({ key: `not100-${w.id}`, kind: "not100", severity: "high", athleteId: id, title: "No está al 100 %", detail: `${w.title || "Entreno"} · ${m[1].trim() || "sin detalle"}`, cta: "Ver" });
    }
    const rpe = rpeOf(w);
    if (w.done && rpe != null && rpe >= 9) {
      push({ key: `rpe-${w.id}`, kind: "rpe", severity: "medium", athleteId: id, title: `RPE ${rpe} — sesión muy dura`, detail: w.title || "Entreno", cta: "Revisar" });
    }
    if (!w.done && d && todayYmd && d < todayYmd) {
      if (!missedByAthlete.has(id)) missedByAthlete.set(id, []);
      missedByAthlete.get(id).push(w);
    }
  }
  for (const [id, list] of missedByAthlete) {
    const n = list.length;
    push({
      key: `missed-${id}`, kind: "missed", severity: "medium", athleteId: id,
      title: n === 1 ? "1 entreno sin registrar" : `${n} entrenos sin registrar`,
      detail: list.map((w) => w.title || "Entreno").slice(0, 2).join(" · "),
      cta: "Ver",
    });
  }

  if (upcomingLoaded) {
    const withPlan = new Set((upcomingWorkouts || []).map((w) => String(w.athlete_id)));
    for (const a of athletes || []) {
      if (!withPlan.has(String(a.id))) {
        push({ key: `noplan-${a.id}`, kind: "noplan", severity: "low", athleteId: String(a.id), title: "Sin entrenos en los próximos 7 días", detail: "", cta: "Asignar" });
      }
    }
  }

  return alerts.sort((x, y) => SEVERITY[x.severity] - SEVERITY[y.severity]
    || String(x.athlete?.name || "").localeCompare(String(y.athlete?.name || ""), "es"));
}
