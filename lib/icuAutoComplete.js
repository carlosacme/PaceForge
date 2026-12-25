/**
 * Autocompletado de workouts desde una actividad de intervals.icu.
 *
 * Extraido de api/integrations.js para reutilizarlo en el webhook y en el
 * cron de watch-sync. Umbrales y candados identicos al webhook original.
 */
import { adminHeaders } from "./apiAuth.js";
import { icuFetch } from "./icuClient.js";
import { isRunWorkout } from "../src/lib/intervals.js";

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;

async function sb(path, { method = "GET", body, prefer } = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: adminHeaders(prefer ? { Prefer: prefer } : {}),
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`Supabase ${method} ${path} -> ${r.status}: ${text}`);
  try { return text ? JSON.parse(text) : null; } catch { return text; }
}

// --- helper: extrae los campos actual_* de una actividad de intervals.icu ---
/**
 * Inicio real de la actividad (UTC) para completed_at: así "Madrugador" y
 * cualquier lectura de "a qué hora corrió" no dependen de cuándo sincronizó
 * el reloj. Solo start_date con zona (Z/offset); start_date_local no la trae.
 * Fuera de los últimos 8 días o inválido -> null (se usa la hora actual).
 */
export function activityStartIso(act, now = Date.now()) {
  const raw = String(act?.start_date || "");
  if (!/T\d{2}:\d{2}/.test(raw) || !/(Z|[+-]\d{2}:?\d{2})$/.test(raw)) return null;
  const t = new Date(raw).getTime();
  if (!Number.isFinite(t) || t > now + 3600e3 || t < now - 8 * 86400e3) return null;
  return new Date(t).toISOString();
}

export function mapActivityToActual(act) {
  const distM = act.distance ?? act.icu_distance ?? null;
  const movS  = act.moving_time ?? act.elapsed_time ?? null;
  const spd   = act.average_speed ?? null;   // m/s

  // Ritmo en seg/km calculado desde velocidad (mas fiable que act.pace).
  let avgPaceS = null;
  if (spd && spd > 0) avgPaceS = Math.round(1000 / spd);
  else if (distM && movS && distM > 0) avgPaceS = Math.round(movS / (distM / 1000));

  return {
    actual_distance_km:  distM != null ? Math.round((distM / 1000) * 100) / 100 : null,
    actual_duration_min: movS != null ? Math.round(movS / 60) : null,
    actual_avg_pace_s:   avgPaceS,
    actual_avg_hr:       act.average_heartrate ?? null,
    actual_max_hr:       act.max_heartrate ?? null,
    actual_elevation_m:  act.total_elevation_gain != null ? Math.round(act.total_elevation_gain) : null,
    intervals_activity_id: act.id ?? null,
    actual_synced_at:    new Date().toISOString(),
  };
}

// --- elige la mejor actividad de un dia: Run con mayor distancia ---
export function pickBestActivity(activities) {
  const runs = activities.filter((a) => {
    const t = String(a.type || "").toLowerCase();
    return t === "run" || t.includes("run");
  });
  const pool = runs.length ? runs : activities;
  if (!pool.length) return null;
  return pool.reduce((best, a) =>
    (a.distance ?? 0) > (best.distance ?? 0) ? a : best, pool[0]);
}

// Fecha (YYYY-MM-DD) en que ocurrio la actividad de intervals.icu.
// start_date_local ya viene en la hora local del atleta, asi que basta cortar.
export function activityDate(act) {
  const s = act?.start_date_local || act?.start_date || null;
  return s ? String(s).slice(0, 10) : null;
}

// Fecha YYYY-MM-DD en la zona del atleta (UTC-5). Los scheduled_date del plan
// estan en local; si usaramos toISOString() (UTC) de noche se correria el dia.
export function localDateStr(offsetHours = -5, base = Date.now()) {
  return new Date(base + offsetHours * 3600000).toISOString().slice(0, 10);
}

// Tiempo en movimiento (segundos) y distancia (metros) en CRUDO de una actividad.
export function activityRaw(act) {
  return {
    movS:  Number(act?.moving_time ?? act?.elapsed_time ?? 0) || 0,
    distM: Number(act?.distance ?? act?.icu_distance ?? 0) || 0,
  };
}

/**
 * Paso 1 de ingestión: una actividad ya normalizada (metros/segundos/id/fecha)
 * contra el candado de corta / duplicado / pendiente. No crea entrenos.
 *
 * deps: fetchDup(activityId), fetchPending(athleteId, fecha),
 * patchWorkout(id, patch), notifyCoach(workoutId). Inyectados para goldens.
 */
/**
 * Entreno del día al que se le pueden poner los datos del reloj: primero uno
 * pendiente y, si no hay, uno que el atleta ya marcó hecho a mano pero sin
 * datos del reloj (marcó "hecho" antes de que la actividad llegara a
 * intervals.icu). Nunca uno que ya tenga actividad o distancia real.
 */
export function pendingWorkoutPath(athleteId, day) {
  return (
    `workouts?athlete_id=eq.${athleteId}&scheduled_date=eq.${day}` +
    `&intervals_activity_id=is.null&actual_distance_km=is.null` +
    `&select=id,done,type,title,total_km,structure&order=done.asc,id.asc&limit=6`
  );
}

/**
 * ¿La actividad del reloj es una carrera? Run, TrailRun, VirtualRun… Sin tipo
 * (llega en esqueleto) se trata como carrera, como antes.
 */
export function isRunActivity(act) {
  const t = String(act?.type || "").trim().toLowerCase();
  return !t || t.includes("run");
}

/**
 * De los entrenos pendientes del día, el que puede recibir esta actividad:
 * una carrera solo va a un entreno de carrera, nunca a una sesión de fuerza o
 * movilidad (antes, si ese día solo había fuerza, la carrera caía ahí). Otras
 * actividades con distancia (caminata, bici) no marcan ningún entreno.
 */
export function choosePendingWorkout(rows, act) {
  const list = Array.isArray(rows) ? rows : [];
  if (!isRunActivity(act)) return null;
  return list.find((w) => isRunWorkout(w)) || null;
}

export async function completeFromNormalizedActivity({
  athleteId,
  activity,
  source = "payload",
  dry = false,
  fetchDup,
  fetchPending,
  patchWorkout,
  notifyCoach,
  saveUnplanned = null,
} = {}) {
  const act = activity || {};
  const { movS, distM } = activityRaw(act);
  if (movS < 300 || distM < 500) {
    return {
      ok: true,
      source,
      discarded: true,
      activity_id: act.id ?? null,
      reason: `muy corta (${movS}s / ${Math.round(distM)}m)`,
    };
  }

  if (act.id != null && fetchDup) {
    const dup = await fetchDup(act.id);
    if (dup) {
      return {
        ok: true,
        source,
        activity_id: act.id,
        workout_id: dup.id,
        reason: "ya procesada",
        rewritten: false,
        notified: false,
      };
    }
  }

  const fecha = activityDate(act);
  const w = fetchPending ? await fetchPending(athleteId, fecha, act) : null;
  if (!w) {
    // Carrera sin entreno de carrera ese día: se registra aparte y se avisa
    // al coach (no crea entrenos ni cambia el cumplimiento).
    let unplanned = false;
    if (saveUnplanned && isRunActivity(act) && act.id != null && !dry) {
      try {
        const u = await saveUnplanned(act);
        unplanned = u?.saved === true;
      } catch (e) {
        console.warn("[ingest] carrera sin programar:", e?.message || e);
      }
    }
    return {
      ok: true,
      source,
      activity_id: act.id ?? null,
      created: false,
      unplanned,
      reason: isRunActivity(act)
        ? `sin carrera planeada pendiente para ${fecha || "?"}`
        : `actividad «${act.type}» no se empareja con entrenos de carrera`,
    };
  }

  if (dry) {
    return {
      ok: true, source, marked: false, would_mark: true,
      workout_id: w.id, activity_id: act.id ?? null, fecha,
    };
  }

  const patch = {
    ...mapActivityToActual(act),
    done: true,
    completed_at: activityStartIso(act) || new Date().toISOString(),
  };
  if (patchWorkout) await patchWorkout(w.id, patch);

  let notified = false;
  if (notifyCoach) {
    try {
      const n = await notifyCoach(w.id);
      notified = n?.sent === true;
    } catch (e) {
      console.warn("[ingest] notify coach workout completed:", e?.message || e);
    }
  }

  return {
    ok: true, source, marked: true, notified,
    workout_id: w.id, activity_id: act.id ?? null, fecha,
    attached_to_manual: w.done === true,
  };
}

// Flujo AUTOMATICO del webhook: valida la actividad ejecutada, la empareja con
// el workout PLANEADO y PENDIENTE del dia y lo marca hecho con los actual_*.
// Devuelve un objeto describiendo el resultado (para logs). No usa res; el
// caller responde 200 igualmente.
//
// `activity` es la del payload del webhook. Si no llega (o llega en esqueleto),
// se consulta a intervals.icu, y para eso hace falta la conexion COMPLETA
// (access_token/api_key). `source` en el resultado dice cual de las dos fue.
//
// `dry`: solo inspecciona. No PATCH, no push. El camino de candados es el mismo.
export async function autoCompleteFromWebhook(conn, activity = null, { dry = false } = {}) {
  const athleteId = conn.athlete_id;
  // Fechas en la zona del atleta (UTC-5), no en UTC.
  const hoy  = localDateStr(-5);
  const ayer = localDateStr(-5, Date.now() - 86400000);

  // Paso 1: la actividad. El webhook ya la trae, asi que lo normal es no
  // preguntar nada. El GET queda como FALLBACK en dos casos: eventos sin
  // `activity`, y actividades que llegan en esqueleto. ACTIVITY_UPLOADED puede
  // avisar antes de que intervals.icu procese el fichero, sin distancia ni
  // tiempo todavia; confiar en ese esqueleto lo descartaria como "muy corta".
  const enPayload = activityRaw(activity);
  let act = activity && (enPayload.movS > 0 || enPayload.distM > 0) ? activity : null;
  const source = act ? "payload" : "fetch";
  if (!act) {
    // athlete id explicito (i473586) en vez de "0": el token es per-atleta y "0"
    // ya resuelve al dueno, pero el id evita ambiguedad si el scope fuera amplio.
    const icuAth = conn.provider_athlete_id || "0";
    const r = await icuFetch(conn, `/athlete/${icuAth}/activities?oldest=${ayer}&newest=${hoy}`);
    if (!r.ok) return { ok: false, reason: `icu ${r.status}` };
    const activities = Array.isArray(r.data) ? r.data : [];
    if (!activities.length) return { ok: true, reason: "sin actividades" };

    // Sin la actividad en el payload solo queda adivinar: la mas reciente del
    // rango. De ahi que sea preferible la del evento, que no se equivoca cuando
    // el atleta sube dos seguidas. Guard + idempotencia + fecha acotan el error.
    act = activities.reduce((best, a) => {
      const ka = String(a.start_date_local || a.start_date || "");
      const kb = String(best.start_date_local || best.start_date || "");
      return ka > kb ? a : best;
    }, activities[0]);
  }

  const fechaFallback = activityDate(act) || hoy;
  return completeFromNormalizedActivity({
    athleteId,
    activity: { ...act, start_date_local: act.start_date_local || act.start_date || `${fechaFallback}T12:00:00` },
    source,
    dry,
    fetchDup: async (activityId) => {
      const dup = await sb(
        `workouts?intervals_activity_id=eq.${encodeURIComponent(activityId)}&select=id&limit=1`
      );
      return dup?.[0] || null;
    },
    fetchPending: async (aid, fecha, activityForMatch) => {
      const day = fecha || fechaFallback;
      const ws = await sb(pendingWorkoutPath(aid, day));
      return choosePendingWorkout(ws, activityForMatch);
    },
    patchWorkout: async (id, patch) => {
      await sb(`workouts?id=eq.${id}`, {
        method: "PATCH", body: patch, prefer: "return=minimal",
      });
      // Si esa actividad estaba como «sin programar» (el coach movió un entreno
      // a ese día y se sincronizó), ya no lo está.
      if (patch?.intervals_activity_id) {
        try {
          await sb(`unplanned_activities?activity_id=eq.${encodeURIComponent(patch.intervals_activity_id)}`, {
            method: "DELETE", prefer: "return=minimal",
          });
        } catch { /* tabla opcional */ }
      }
    },
    saveUnplanned: async (activityForSave) => {
      const { unplannedRow } = await import("./unplannedActivity.js");
      const row = unplannedRow(athleteId, activityForSave);
      // Idempotente: activity_id es único; si ya estaba, no se avisa otra vez.
      const inserted = await sb("unplanned_activities?on_conflict=activity_id", {
        method: "POST",
        body: row,
        prefer: "resolution=ignore-duplicates,return=representation",
      });
      if (!Array.isArray(inserted) || !inserted.length) return { saved: false };
      try {
        const { notifyCoachUnplannedRun } = await import("./notifyCoachUnplannedRun.js");
        await notifyCoachUnplannedRun({ athleteId, row });
      } catch (e) {
        console.warn("[ingest] aviso carrera sin programar:", e?.message || e);
      }
      return { saved: true };
    },
    notifyCoach: async (workoutId) => {
      const { notifyCoachWorkoutCompleted } = await import("./notifyCoachWorkoutCompleted.js");
      const n = await notifyCoachWorkoutCompleted({ workoutId });
      // Logros en el servidor: sin esperar a que el atleta abra la app.
      // Best effort: un fallo aquí no deshace la ingesta.
      try {
        const { awardAchievementsForAthlete } = await import("./awardAchievements.js");
        const { notifyAthleteAchievements } = await import("./notifyAthleteAchievements.js");
        const a = await awardAchievementsForAthlete(athleteId);
        if (a?.awarded?.length) await notifyAthleteAchievements({ athleteId, awarded: a.awarded });
      } catch (e) {
        console.warn("[ingest] logros:", e?.message || e);
      }
      // Mejores marcas: solo la primera vez que se procesa este entreno.
      if (n?.skipped !== "ya notificado o no done") {
        try {
          const { notifyPersonalBests } = await import("./notifyPersonalBests.js");
          await notifyPersonalBests({ workoutId });
        } catch (e) {
          console.warn("[ingest] marcas:", e?.message || e);
        }
      }
      return n;
    },
  });
}
