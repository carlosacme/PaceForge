/**
 * lib/coachAlerts.js
 * -----------------------------------------------------------
 * Bandeja "Requiere tu atención" del Panel del coach.
 * Puro (sin red): recibe lo que el Panel ya cargó y devuelve
 * alertas ordenadas por prioridad.
 *
 *  - unread   chats del atleta sin leer                  (alta)
 *  - not100   aviso "No estoy al 100%" en athlete_notes  (alta)
 *  - watch    editado después de enviarse al reloj       (alta)
 *             o de hoy/mañana sin enviar nunca           (media)
 *  - dup      mismo entreno 2+ veces el mismo día        (alta)
 *  - rpe      RPE >= 9 en un entreno hecho esta semana   (media)
 *  - missed   entreno de días pasados sin registrar      (media)
 *  - nosync   reloj conectado sin datos de entrenos pasados (alta/media)
 *  - load     carga 7 d vs promedio 4 sem (ACWR por km reales) (alta/media/baja)
 *  - ready    disposición baja hoy (VFC, pulso, sueño)  (alta/media)
 *  - adjust   el atleta avisó que no está al 100 % (alta)
 *  - race     carrera A/B en ≤21 días sin afinamiento o sin plan (alta/media)
 *  - pay      cuota del atleta vencida sin pagar        (media)
 *  - free     corrió sin entreno programado (7 días)      (baja)
 *  - noplan   sin entrenos en los próximos 7 días        (baja)
 * -----------------------------------------------------------
 */
import { watchSyncStatus } from "../src/lib/watchSync.js";
import { watchSilenceFindings, watchSilenceAlert, loadFindings, loadAlert } from "./coachHealthAlerts.js";
import { taperFindings, taperAlert } from "./raceCheck.js";
import { requestSummary } from "../src/lib/adjustPlan.js";
import { readinessAdvice } from "../src/lib/readiness.js";
import { racesNeedingRecovery } from "../src/lib/postRaceRecovery.js";
import { billingStatus, fmtMoney } from "../src/lib/billing.js";

const NOT100_RE = /\[No estoy al 100%[^\]]*\]\s*([^\n]*)/i;
const SEVERITY = { high: 0, medium: 1, low: 2 };

const ymdOf = (raw) => String(raw || "").slice(0, 10);

function addDays(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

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
 * @param {Set|null} [p.watchConnectedIds] atletas con intervals.icu; null = no evaluar reloj
 * @param {Array|null} [p.history]   entrenos de los últimos ~35 días (y próximos 21); null = no evaluar reloj, carga ni carreras
 * @param {Array|null} [p.races]     carreras de los próximos 21 días
 * @param {Array|null} [p.adjustRequests] pedidos "no me siento al 100 %" pendientes
 * @param {Object} [p.readinessById] athleteId → disposición del día (readinessFromWellness)
 * @param {Array|null} [p.unplanned] carreras sin programar de los últimos 7 días [{ athlete_id, activity_date, distance_km }]
 * @param {Array|null} [p.billing]   cuotas activas [{ athlete_id, amount, currency, due_day, remind_days, since_period }]
 * @param {Array|null} [p.payments]  pagos recientes [{ athlete_id, payment_date, status }]
 */
export function buildCoachAlerts({ athletes = [], weekWorkouts = [], upcomingWorkouts = [], unreadByAthlete = {}, todayYmd, upcomingLoaded = true, watchConnectedIds = null, history = null, races = null, adjustRequests = null, readinessById = null, billing = null, payments = null, unplanned = null }) {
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
  // Reloj callado: reemplaza a "sin registrar" de ese atleta (es el mismo
  // síntoma y la causa probable es la sincronización, no que no corrió).
  const silent = history ? watchSilenceFindings({ history, watchConnectedIds, todayYmd }) : [];
  const silentIds = new Set(silent.map((f) => f.athleteId));
  for (const f of silent) push(watchSilenceAlert(f));
  if (history) for (const f of loadFindings({ history, athletes, todayYmd })) push(loadAlert(f));
  if (history && races) for (const f of taperFindings({ races, workouts: history, todayYmd })) push(taperAlert(f));
  if (history && races) {
    for (const r of racesNeedingRecovery({ races, workouts: history, todayYmd })) {
      push({
        key: `recovery-${r.athlete_id}-${r.date}`,
        kind: "recovery",
        severity: "medium",
        athleteId: String(r.athlete_id),
        title: `🏁 Terminó ${r.name || "su carrera"}`,
        detail: "Carga su recuperación post-carrera desde su ficha («Ver propuesta»).",
        cta: "Ver",
      });
    }
  }
  const QUALITY = new Set(["interval", "tempo", "race", "long"]);
  for (const [id, r] of Object.entries(readinessById || {})) {
    if (!r || r.status === "green") continue;
    const todayW = [...(weekWorkouts || []), ...(upcomingWorkouts || [])]
      .filter((w) => String(w.athlete_id) === String(id) && String(w.scheduled_date).slice(0, 10) === todayYmd && !w.done);
    const quality = todayW.some((w) => QUALITY.has(w.type));
    if (r.status === "yellow" && !quality) continue;
    push({
      key: `ready-${id}`,
      kind: "ready",
      severity: r.status === "red" && quality ? "high" : "medium",
      athleteId: String(id),
      title: r.status === "red" ? "Disposición baja hoy" : "Disposición a vigilar hoy",
      detail: `${r.flags.join(" · ")}. ${readinessAdvice(r, quality)}`,
      cta: "Ver",
    });
  }
  {
    const by = new Map();
    for (const u of unplanned || []) {
      const id = String(u.athlete_id);
      if (!by.has(id)) by.set(id, []);
      by.get(id).push(u);
    }
    for (const [id, list] of by) {
      const km = list.reduce((s, u) => s + (Number(u.distance_km) || 0), 0);
      const last = [...list].sort((x, y) => String(y.activity_date).localeCompare(String(x.activity_date)))[0];
      push({
        key: `free-${id}-${last.activity_date}-${list.length}`,
        kind: "free",
        severity: "low",
        athleteId: id,
        title: list.length === 1 ? "Corrió sin entreno programado" : `${list.length} carreras sin entreno programado`,
        detail: `${(Math.round(km * 10) / 10).toLocaleString("es-CO")} km · última el ${String(last.activity_date).slice(8, 10)}/${String(last.activity_date).slice(5, 7)}`,
        cta: "Ver",
      });
    }
  }

  for (const b of billing || []) {
    const st = billingStatus(b, (payments || []).filter((p) => String(p.athlete_id) === String(b.athlete_id)), todayYmd);
    if (st?.state !== "overdue") continue;
    push({
      key: `pay-${b.athlete_id}-${st.period}`,
      kind: "pay",
      severity: "medium",
      athleteId: String(b.athlete_id),
      title: `Cuota de ${st.label} sin pagar`,
      detail: `${fmtMoney(b.amount, b.currency)} · venció hace ${st.daysLate} ${st.daysLate === 1 ? "día" : "días"}`,
      cta: "Ver",
    });
  }

  for (const r of adjustRequests || []) {
    push({
      key: `adjust-${r.id}`,
      kind: "adjust",
      severity: "high",
      athleteId: String(r.athlete_id),
      title: "No se siente al 100 %",
      detail: `${requestSummary(r)} · en su ficha: «Ver propuesta»`,
      cta: "Ver",
    });
  }

  for (const [id, list] of missedByAthlete) {
    if (silentIds.has(id)) continue;
    const n = list.length;
    push({
      key: `missed-${id}`, kind: "missed", severity: "medium", athleteId: id,
      title: n === 1 ? "1 entreno sin registrar" : `${n} entrenos sin registrar`,
      detail: list.map((w) => w.title || "Entreno").slice(0, 2).join(" · "),
      cta: "Ver",
    });
  }

  // Duplicados: mismo título (sin prefijo "S09 Mar - ") el mismo día y atleta,
  // pendientes y de hoy en adelante. Pasa al reasignar un entreno ya asignado.
  if (upcomingLoaded) {
    const seen = new Map();
    for (const w of upcomingWorkouts || []) {
      if (w.done || w.title == null || w.scheduled_date == null) continue;
      const k = `${w.athlete_id}|${ymdOf(w.scheduled_date)}|${String(w.title).replace(/^S\d+\s+\S+\s+-\s+/, "").trim().toLowerCase()}`;
      if (!seen.has(k)) seen.set(k, []);
      seen.get(k).push(w);
    }
    for (const list of seen.values()) {
      if (list.length < 2) continue;
      const w = list[0];
      push({
        key: `dup-${w.athlete_id}-${ymdOf(w.scheduled_date)}-${w.id}`, kind: "dup", severity: "high", athleteId: String(w.athlete_id),
        title: `${list.length} veces el mismo entreno el ${ymdOf(w.scheduled_date)}`,
        detail: `${String(w.title).replace(/^S\d+\s+\S+\s+-\s+/, "")} · borra los que sobran`,
        cta: "Ver",
      });
    }
  }

  if (upcomingLoaded && watchConnectedIds && todayYmd) {
    const tomorrow = addDays(todayYmd, 1);
    const stale = new Map();
    const unsent = new Map();
    for (const w of upcomingWorkouts || []) {
      const id = String(w.athlete_id);
      if (!watchConnectedIds.has(id) || w.scheduled_date == null) continue;
      const st = watchSyncStatus(w, { connected: true, todayYmd });
      const bucket = st === "stale" ? stale : (st === "pending" && ymdOf(w.scheduled_date) <= tomorrow ? unsent : null);
      if (!bucket) continue;
      if (!bucket.has(id)) bucket.set(id, []);
      bucket.get(id).push(w);
    }
    const names = (list) => list.map((w) => w.title || "Entreno").slice(0, 2).join(" · ");
    for (const [id, list] of stale) {
      push({ key: `watchstale-${id}`, kind: "watch", severity: "high", athleteId: id, title: list.length === 1 ? "Editado: reenviar al reloj" : `${list.length} editados: reenviar al reloj`, detail: names(list), cta: "Reenviar", action: "push" });
    }
    for (const [id, list] of unsent) {
      push({ key: `watchunsent-${id}`, kind: "watch", severity: "medium", athleteId: id, title: list.length === 1 ? "Sin enviar al reloj (hoy/mañana)" : `${list.length} sin enviar al reloj (hoy/mañana)`, detail: names(list), cta: "Enviar", action: "push" });
    }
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
