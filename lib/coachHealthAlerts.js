/**
 * Alertas de salud del entrenamiento para la bandeja del coach (puras):
 *
 *  - nosync  Reloj conectado pero sin datos: entrenos de los últimos 7 días sin
 *            actividad del reloj. ¿No corrió o su reloj no sincronizó con
 *            intervals.icu? (caso Julio, COROS que no subía la actividad).
 *  - load    Carga (ACWR por km reales): semana actual vs promedio de las 4.
 *            > 1.5 alta · > 1.3 media · < 0.6 baja (bajón fuerte).
 */
import { ACWR_SAFE_MAX, ACWR_CAUTION_MAX } from "./acwrBands.js";

const ymdOf = (raw) => String(raw || "").slice(0, 10);

export function addDaysYmd(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const NON_RUN = new Set(["strength", "fuerza", "rest", "descanso", "cross", "gym"]);
const isRun = (w) => !NON_RUN.has(String(w?.type || "").toLowerCase());

const pos = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Km reales de un entreno: reloj, luego manual. Sin dato → 0 (no se inventa con el plan). */
export function realKm(w) {
  return pos(w?.actual_distance_km) ?? pos(w?.manual_distance_km) ?? 0;
}

const hasWatchData = (w) => Boolean(w?.actual_synced_at || w?.intervals_activity_id || pos(w?.actual_distance_km));

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fmtDay = (ymd) => {
  const [, m, d] = ymd.split("-").map(Number);
  return `${d} ${MESES[m - 1]}`;
};

/**
 * Reloj sin sincronizar.
 * @returns {Array<{athleteId, severity, count, lastSyncYmd, titles}>}
 */
export function watchSilenceFindings({ history = [], watchConnectedIds, todayYmd }) {
  if (!watchConnectedIds || !todayYmd) return [];
  const from = addDaysYmd(todayYmd, -7);
  const by = new Map();
  for (const w of history || []) {
    const id = String(w.athlete_id);
    if (!watchConnectedIds.has(id) || !isRun(w)) continue;
    const d = ymdOf(w.scheduled_date);
    if (!by.has(id)) by.set(id, { missing: [], lastSync: null });
    const rec = by.get(id);
    if (hasWatchData(w) && (!rec.lastSync || d > rec.lastSync)) rec.lastSync = d;
    // Solo entrenos pasados (no hoy: puede estar corriendo o sincronizando).
    // Uno registrado a mano CON km ("Registrar sin reloj") no es un problema del reloj.
    if (d >= from && d < todayYmd && !hasWatchData(w) && !pos(w.manual_distance_km)) rec.missing.push(w);
  }
  const out = [];
  for (const [athleteId, rec] of by) {
    const n = rec.missing.length;
    if (!n) continue;
    const silentDays = rec.lastSync ? Math.round((Date.parse(todayYmd) - Date.parse(rec.lastSync)) / 86400000) : null;
    // 1 entreno sin datos solo alerta si el reloj ya lleva >= 3 días callado.
    if (n < 2 && silentDays != null && silentDays < 3) continue;
    out.push({
      athleteId,
      severity: n >= 2 ? "high" : "medium",
      count: n,
      lastSyncYmd: rec.lastSync,
      titles: rec.missing.sort((a, b) => ymdOf(a.scheduled_date).localeCompare(ymdOf(b.scheduled_date))).map((w) => w.title || "Entreno"),
    });
  }
  return out;
}

export function watchSilenceAlert(f) {
  return {
    key: `nosync-${f.athleteId}`,
    kind: "nosync",
    severity: f.severity,
    athleteId: f.athleteId,
    title: f.count === 1 ? "1 entreno sin datos del reloj" : `${f.count} entrenos sin datos del reloj`,
    detail: `${f.lastSyncYmd ? `Último dato del reloj: ${fmtDay(f.lastSyncYmd)}` : "Aún no llega ningún dato del reloj"} · ¿No corrió, no sincronizó o su cuenta de intervals.icu quedó inactiva (pasa tras 90 días sin entrar)? Que entre a intervals.icu y toque «Sincronizar».`,
    cta: "Ver",
  };
}

/**
 * Carga aguda:crónica por km reales. Agudo = últimos 7 días (hasta hoy);
 * crónico = promedio semanal de los 28 días anteriores a esos 7.
 * Sin historia suficiente (crónico < 10 km/sem o < 3 semanas con km) → null.
 */
export function athleteAcwr(workouts, todayYmd) {
  const acuteFrom = addDaysYmd(todayYmd, -6);
  const chronicFrom = addDaysYmd(todayYmd, -34);
  let acute = 0;
  let plannedAcute = 0;
  const weeks = [0, 0, 0, 0];
  for (const w of workouts || []) {
    if (!isRun(w)) continue;
    const d = ymdOf(w.scheduled_date);
    if (d >= acuteFrom && d <= todayYmd) plannedAcute += pos(w.total_km) ?? 0;
    const km = realKm(w);
    if (!km || d > todayYmd || d < chronicFrom) continue;
    if (d >= acuteFrom) acute += km;
    else {
      const idx = Math.floor((Date.parse(acuteFrom) - Date.parse(d) - 1) / (7 * 86400000));
      if (idx >= 0 && idx < 4) weeks[idx] += km;
    }
  }
  const weeksWithKm = weeks.filter((k) => k > 0).length;
  const chronic = weeks.reduce((a, b) => a + b, 0) / 4;
  if (weeksWithKm < 3 || chronic < 10) return null;
  return { ratio: acute / chronic, acuteKm: acute, chronicKm: chronic, plannedAcuteKm: plannedAcute };
}

export function loadFindings({ history = [], athletes = [], todayYmd }) {
  if (!todayYmd) return [];
  const by = new Map();
  for (const w of history || []) {
    const id = String(w.athlete_id);
    if (!by.has(id)) by.set(id, []);
    by.get(id).push(w);
  }
  const out = [];
  for (const a of athletes || []) {
    const r = athleteAcwr(by.get(String(a.id)) || [], todayYmd);
    if (!r) continue;
    let severity = null;
    if (r.ratio > ACWR_CAUTION_MAX) severity = "high";
    else if (r.ratio > ACWR_SAFE_MAX) severity = "medium";
    // Bajón solo si el plan pedía volumen normal: una semana de descanso o de
    // descarga planificada no es una alerta.
    else if (r.ratio < 0.6 && r.plannedAcuteKm >= r.chronicKm * 0.8) severity = "low";
    if (severity) out.push({ athleteId: String(a.id), severity, ...r });
  }
  return out;
}

export function loadAlert(f) {
  const up = f.ratio > 1;
  const r = f.ratio.toFixed(1).replace(".", ",");
  return {
    key: `load-${f.athleteId}`,
    kind: "load",
    severity: f.severity,
    athleteId: f.athleteId,
    title: up ? `Carga subiendo rápido (${r}×)` : `Carga muy baja (${r}×)`,
    detail: `${Math.round(f.acuteKm)} km en 7 días vs ${Math.round(f.chronicKm)} km/sem de promedio${up ? " · riesgo de lesión: en su ficha usa «Aliviar semana»" : " · ¿lesión, viaje o desmotivación?"}`,
    cta: "Ver",
  };
}
