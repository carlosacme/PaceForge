/**
 * api/integrations.js
 * -----------------------------------------------------------
 * Endpoint CONSOLIDADO de integraciones con relojes.
 * Una sola funcion serverless (Vercel Hobby: 12/12 usadas).
 * Todas las operaciones se enrutan por body.action.
 *
 * Puente actual: intervals.icu -> Garmin/COROS.
 * (Mientras Garmin y COROS aprueban el acceso directo a sus APIs.)
 *
 * ACCIONES:
 *   connect        { athlete_id, api_key }   guarda y valida la key
 *   disconnect     { athlete_id }            revoca OAuth y borra la fila
 *   prepare-account-deletion                 revoca antes de delete_own_account
 *   status         { athlete_id }            ¿conectado?
 *   push-workout   { athlete_id, workout_id }
 *   push-range     { athlete_id, from?, to? }  empuja workouts pendientes
 *                  (rango por defecto: hoy -> workout mas lejano, tope 90d)
 *   delete-workout { athlete_id, workout_id | workout_ids[] }
 *                  borra en intervals.icu los eventos de esos workouts
 *   pull-activity  { athlete_id, workout_id } trae lo ejecutado del reloj
 *   activity-intervals { athlete_id, activity_id } laps crudos (comparacion por bloque)
 *   activity-map { athlete_id, workout_id } coords GPS bajo demanda (no se guardan)
 *   vdot-resync    { athlete_id }            reescribe los ritmos de los workouts
 *                  futuros al VDOT de la ultima evaluacion y los reenvia al reloj
 *   oauth-start    { athlete_id }            inicia OAuth (JWT); devuelve authorize_url
 *   oauth-callback (GET ?action=oauth-callback&code&state)  SIN JWT; verificado por state
 *   icu-webhook    (POST ?action=icu-webhook) SIN JWT; verificado por 'secret'
 *                  avisos de intervals.icu: marca hechos los workouts ejecutados
 *                  y resincroniza los futuros cuando cambian las zonas del atleta
 *
 * SEGURIDAD: casi todas exigen JWT de Supabase (Authorization: Bearer <token>)
 * y validan que el usuario sea el atleta o su coach. Dos excepciones, ambas
 * llamadas desde fuera y sin sesion posible:
 *   - oauth-callback: GET del navegador redirigido por intervals.icu; se asegura
 *     con el 'state' anti-CSRF guardado en oauth_states.
 *   - icu-webhook: POST de los servidores de intervals.icu; se asegura con el
 *     'secret' compartido que viaja en el body. Falla cerrado.
 * -----------------------------------------------------------
 */

import crypto from "crypto";
import { requireUser, canAccessAthlete, jsonError, adminHeaders } from "../lib/apiAuth.js";
import { icuFetch } from "../lib/icuClient.js";
import {
  PENDING_REVOCATION_STATUS,
  connectionAllowsApiUse,
  persistDisconnect,
  revokeOauthGrant,
  revokeOwnedConnections,
} from "../lib/icuRevoke.js";
import {
  autoCompleteFromWebhook,
  localDateStr,
  mapActivityToActual,
  pickBestActivity,
} from "../lib/icuAutoComplete.js";
import {
  buildIntervalsEvent,
  buildIntervalsDeletePayload,
  intervalsExternalId,
  isRunWorkout,
} from "../src/lib/intervals.js";
import { rescaleStructureToVdot, stripTestTimeGoalsFromStructure } from "../src/lib/enrichPace.js";
import { workoutWatchSig } from "../src/lib/watchSync.js";
import { readStructure } from "../src/lib/workoutStructure.js";
import { parseIcuStreams } from "../lib/icuStreams.js";
import { weeklyZoneDistribution } from "../lib/zoneDistribution.js";
import { buildIcs, icsToken, verifyIcsToken } from "../lib/icsCalendar.js";
import { resolveTargetVdotAfterTest } from "../src/lib/vdot.js";

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY;

/* ---------- OAuth intervals.icu (client 605) ---------- */
const ICU_CLIENT_ID     = process.env.INTERVALS_CLIENT_ID;
const ICU_CLIENT_SECRET = process.env.INTERVALS_CLIENT_SECRET;
const ICU_OAUTH_AUTH    = "https://intervals.icu/oauth/authorize";
const ICU_OAUTH_TOKEN   = "https://intervals.icu/api/oauth/token";
const APP_URL           = process.env.APP_URL || "https://www.runningapexflow.com";
const REDIRECT_URI      = `${APP_URL}/oauth/intervals/callback`;

// Permisos que pedimos: leer actividades (para traer lo ejecutado)
// y escribir calendario (para empujar los workouts planificados).
const ICU_SCOPES = "ACTIVITY:READ,CALENDAR:WRITE";

// Secreto del webhook de intervals.icu. Llega en el body de cada entrega y se
// verifica en handleIcuWebhook: si esta variable falta, se rechaza todo (401).
const ICU_WEBHOOK_SECRET = process.env.INTERVALS_WEBHOOK_SECRET;

/* ---------- Supabase REST (el cliente JS cuelga en serverless) ---------- */
function sbHeaders(extra = {}) {
  return adminHeaders(extra);
}

async function sb(path, { method = "GET", body, prefer } = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: sbHeaders(prefer ? { Prefer: prefer } : {}),
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`Supabase ${method} ${path} -> ${r.status}: ${text}`);
  try { return text ? JSON.parse(text) : null; } catch { return text; }
}

/* ---------- Datos ---------- */
async function getConnection(athleteId) {
  const rows = await sb(
    `device_connections?athlete_id=eq.${athleteId}&provider=eq.intervals_icu&select=*`
  );
  return rows?.[0] || null;
}

// Solo status active puede llamar a la API. pending_revocation guarda el token
// para reintentar DELETE /disconnect-app y no sirve para sincronizar.
function usableConnection(conn) {
  return connectionAllowsApiUse(conn) ? conn : null;
}

async function removeConnectionRow(conn) {
  await sb(`device_connections?id=eq.${conn.id}`, {
    method: "DELETE", prefer: "return=minimal",
  });
}

async function markRevocationPending(conn, outcome) {
  await sb(`device_connections?id=eq.${conn.id}`, {
    method: "PATCH",
    prefer: "return=minimal",
    body: {
      status: outcome.status,
      last_error: outcome.last_error,
      updated_at: new Date().toISOString(),
    },
  });
}

const REVOKE_PENDING_MSG = "No se pudo revocar el permiso en intervals.icu. La conexión queda pendiente de revocación.";

/** VDOT mas reciente del atleta; null si nunca se evaluo */
async function getLatestVdot(athleteId) {
  const rows = await sb(
    `athlete_evaluations?athlete_id=eq.${athleteId}&select=vdot,test_date` +
    `&order=test_date.desc&limit=1`
  );
  const v = Number(rows?.[0]?.vdot);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/* ---------- Acciones ---------- */

async function actionConnect(res, athleteId, apiKey) {
  if (!apiKey || String(apiKey).trim().length < 8) {
    return jsonError(res, 400, "API key inválida");
  }
  const key = String(apiKey).trim();

  // Validar la key contra intervals.icu antes de guardarla.
  // Aun no existe conexion: se pasa un objeto temporal con la key.
  const probe = await icuFetch({ auth_type: "api_key", api_key: key }, "/athlete/0/profile");
  if (probe.status === 401 || probe.status === 403) {
    return jsonError(res, 401, "La API key no es válida en intervals.icu");
  }
  // Otros estados (404, etc.) no invalidan la key: el endpoint de perfil
  // puede variar. Si no fue 401/403, la aceptamos.

  const providerAthleteId = probe.data?.id || probe.data?.athlete?.id || null;

  const existing = await getConnection(athleteId);
  if (existing?.status === PENDING_REVOCATION_STATUS) {
    return jsonError(res, 409, "Hay una desconexión pendiente de revocación. Reintenta desconectar antes de volver a conectar.");
  }
  const payload = {
    athlete_id: athleteId,
    provider: "intervals_icu",
    api_key: key,
    provider_athlete_id: providerAthleteId,
    status: "active",
    last_error: null,
    updated_at: new Date().toISOString(),
  };

  if (existing) {
    await sb(`device_connections?id=eq.${existing.id}`, {
      method: "PATCH", body: payload, prefer: "return=minimal",
    });
  } else {
    await sb("device_connections", {
      method: "POST", body: payload, prefer: "return=minimal",
    });
  }

  return res.status(200).json({
    ok: true,
    connected: true,
    provider_athlete_id: providerAthleteId,
  });
}

async function actionDisconnect(res, athleteId) {
  const c = await getConnection(athleteId);
  if (!c) return res.status(200).json({ ok: true, connected: false });
  // OAuth: DELETE /api/v1/disconnect-app antes de borrar la fila.
  // Si intervals.icu no confirma, la fila pasa a pending_revocation.
  const settled = await persistDisconnect(c, {
    revoke: (conn) => revokeOauthGrant(conn),
    removeRow: removeConnectionRow,
    markPending: markRevocationPending,
  });
  if (!settled.deleted) return jsonError(res, 502, REVOKE_PENDING_MSG);
  return res.status(200).json({ ok: true, connected: false, revoked: settled.remote });
}

/**
 * Revoca las conexiones que delete_own_account borraría: atletas con
 * user_id = quien pide el borrado, y atletas huérfanos (coach_id = uid y
 * user_id nulo). No borra la cuenta. El cliente llama al RPC solo si esto
 * responde ok. La función SQL no puede hacer el HTTP a intervals.icu.
 */
async function actionPrepareAccountDeletion(res, userId) {
  const own = await sb(`athletes?user_id=eq.${encodeURIComponent(userId)}&select=id`);
  const orphans = await sb(
    `athletes?coach_id=eq.${encodeURIComponent(userId)}&user_id=is.null&select=id`
  );
  const ids = [...new Set(
    [...(own || []), ...(orphans || [])]
      .map((row) => row?.id)
      .filter((id) => id != null)
      .map((id) => String(id)),
  )];
  if (!ids.length) return res.status(200).json({ ok: true, revoked: 0, pending: 0 });

  const conns = await sb(
    `device_connections?athlete_id=in.(${ids.join(",")})&provider=eq.intervals_icu&select=*`
  );
  const summary = await revokeOwnedConnections(conns || [], (conn) => persistDisconnect(conn, {
    revoke: (row) => revokeOauthGrant(row),
    removeRow: removeConnectionRow,
    markPending: markRevocationPending,
  }));
  if (!summary.ok) return jsonError(res, 409, REVOKE_PENDING_MSG);
  return res.status(200).json({ ok: true, revoked: summary.revoked, pending: 0 });
}

async function actionStatus(res, athleteId) {
  const c = await getConnection(athleteId);
  if (!c) return res.status(200).json({ ok: true, connected: false });
  return res.status(200).json({
    ok: true,
    connected: c.status === "active",
    revocation_pending: c.status === PENDING_REVOCATION_STATUS,
    provider: c.provider,
    auth_type: c.auth_type,
    last_push_at: c.last_push_at,
    last_error: c.last_error,
    // Nunca devolvemos la api_key al cliente.
  });
}

/**
 * Empareja la respuesta del bulk con los eventos que se enviaron.
 *
 * intervals.icu devuelve la representacion completa de cada evento creado o
 * actualizado, asi que el emparejamiento va por `external_id` (raf-<workout.id>),
 * la unica correspondencia que tenemos con la tabla `workouts`. Si algun evento
 * viniera sin external_id se cae al orden del array, que respeta el del envio.
 *
 * @returns {Map<string, {ok: boolean, event: object|null, error: string|null}>}
 *          indexado por external_id del evento enviado
 */
function matchBulkResponse(events, r) {
  const out = new Map();

  // El lote entero fallo (401, 429, 5xx...): ningun evento se guardo.
  if (!r.ok) {
    const error = (r.text || `intervals.icu respondió ${r.status}`).slice(0, 200);
    for (const ev of events) out.set(ev.external_id, { ok: false, event: null, error });
    return out;
  }

  const list = Array.isArray(r.data) ? r.data : [];
  const byExternalId = new Map();
  for (const ev of list) {
    if (ev?.external_id) byExternalId.set(String(ev.external_id), ev);
  }
  const echoesExternalId = byExternalId.size > 0;

  events.forEach((sent, i) => {
    // Solo se recurre a la posicion si NINGUN evento trae external_id: con la
    // respuesta a medias, emparejar por indice mezclaria entrenos distintos.
    const got = echoesExternalId
      ? byExternalId.get(String(sent.external_id)) || null
      : (list.length === events.length ? list[i] : null);

    if (!got) {
      out.set(sent.external_id, {
        ok: false, event: null,
        error: `intervals.icu no devolvió el evento ${sent.external_id}`,
      });
      return;
    }
    // Si la respuesta trae detalle por evento, manda ese error.
    const perEvent = got.error || got.errors;
    if (perEvent) {
      out.set(sent.external_id, {
        ok: false, event: got,
        error: String(Array.isArray(perEvent) ? perEvent.join("; ") : perEvent).slice(0, 200),
      });
      return;
    }
    out.set(sent.external_id, { ok: true, event: got, error: null });
  });

  return out;
}

/**
 * workouts no guarda is_fitness_test ni ningún library_id/source_workout_id.
 * Lo reconstruimos por título exacto (case-insensitive) contra plantillas
 * flagged del coach: mismo criterio que MarketplaceHub/Plan2Weeks (true solo
 * si el origen estaba flagged; undefined deja el regex del título).
 *
 * Si el workout tiene library_id, ese id manda (aunque el coach haya
 * renombrado al asignar). Sin library_id se cae al titulo, que falla si
 * assignTitle ya no calza la plantilla ni /TEST\\s*\\d*K/i.
 */
async function loadFitnessTestLookup(coachIds) {
  const ids = [...new Set((coachIds || []).filter(Boolean))];
  const byLibraryId = new Set();
  const titles = new Set();
  if (!ids.length) return { byLibraryId, titles };
  const filter = ids.length === 1
    ? `coach_id=eq.${ids[0]}`
    : `coach_id=in.(${ids.join(",")})`;
  const rows = await sb(`workout_library?${filter}&is_fitness_test=eq.true&select=id,title`);
  for (const r of rows || []) {
    if (r.id) byLibraryId.add(String(r.id));
    const t = String(r.title || "").trim().toLowerCase();
    if (t) titles.add(t);
  }
  return { byLibraryId, titles };
}

function fitnessTestFlagForTitle(title, flaggedTitles) {
  const key = String(title || "").trim().toLowerCase();
  if (key && flaggedTitles.has(key)) return true;
  return undefined;
}

/** library_id manda; el título solo si la fila aun no tiene plantilla. */
function fitnessTestFlagForWorkout(w, lookup) {
  const libId = w?.library_id != null && String(w.library_id).trim() !== ""
    ? String(w.library_id)
    : "";
  if (libId) return lookup.byLibraryId.has(libId) ? true : undefined;
  return fitnessTestFlagForTitle(w?.title, lookup.titles);
}

/**
 * Empuja una lista de workouts a intervals.icu en UNA sola llamada.
 *
 * events/bulk?upsert=true crea los que no existen y ACTUALIZA los que ya
 * estan, emparejando por external_id. Al resolverlo el servidor sobran las dos
 * cosas que hacia esto antes: la consulta previa del calendario para decidir
 * POST vs PUT, y una llamada por entreno. Un plan de dos semanas pasa de ~15
 * llamadas a 1, que es lo que pide David para no chocar con los rate limits.
 *
 * Contrapartida: la respuesta no dice si cada evento se creo o se actualizo,
 * asi que la accion reportada es "upserted" para todos.
 */
/** true solo si la columna existe y el atleta la tiene ON. Missing column → false. */
async function athleteWatchStepLabels(athleteId) {
  if (!athleteId) return false;
  try {
    const rows = await sb(`athletes?id=eq.${athleteId}&select=watch_step_labels`);
    return rows?.[0]?.watch_step_labels === true;
  } catch (err) {
    // 42703 / columna aun no migrada: el push sigue con el formato de siempre.
    console.warn("[pushWorkouts] watch_step_labels no disponible:", err?.message || err);
    return false;
  }
}

async function pushWorkouts(conn, workouts, vdot) {
  if (!workouts?.length) return [];

  // Sin fecha no hay sitio en el calendario: no ocupan hueco en el lote.
  const sendable = workouts.filter((w) => w.scheduled_date);
  const fitnessLookup = await loadFitnessTestLookup(sendable.map((w) => w.coach_id));
  const watchStepLabels = await athleteWatchStepLabels(sendable[0]?.athlete_id || workouts[0]?.athlete_id);
  const events = sendable.map((w) =>
    buildIntervalsEvent({
      ...w,
      structure: stripTestTimeGoalsFromStructure(
        w.title,
        readStructure(w),
        fitnessTestFlagForWorkout(w, fitnessLookup),
      ),
    }, vdot, { watchStepLabels }),
  );

  let byExternalId = new Map();
  if (events.length) {
    const r = await icuFetch(conn, "/athlete/0/events/bulk?upsert=true", {
      method: "POST",
      body: events,
    });
    byExternalId = matchBulkResponse(events, r);
    const ok = [...byExternalId.values()].filter((v) => v.ok).length;
    console.log(
      `[pushWorkouts] bulk upsert enviados=${events.length} ok=${ok} status=${r.status}`,
    );
  }

  const results = workouts.map((w) => {
    if (!w.scheduled_date) {
      return {
        id: w.id, title: w.title, ok: false, action: null,
        steps: 0, moving_time: null, error: "sin scheduled_date",
      };
    }
    const out = byExternalId.get(intervalsExternalId(w.id)) || {
      ok: false, event: null, error: "sin respuesta de intervals.icu",
    };
    return {
      id: w.id,
      title: w.title,
      ok: out.ok,
      action: "upserted",
      steps: out.event?.workout_doc?.steps?.length ?? 0,
      moving_time: out.event?.moving_time ?? null,
      error: out.error,
    };
  });

  await markWorkoutsPushed(workouts, results);
  return results;
}

/**
 * Sella watch_pushed_at / watch_pushed_sig en cada workout aceptado, para que
 * la app muestre "En el reloj" o "Editado · reenviar" por entreno. La firma es
 * de la fila tal como se leyó (src/lib/watchSync.js), igual que en el cliente.
 * Best effort: si la columna aún no existe o el PATCH falla, el envío ya ocurrió.
 */
async function markWorkoutsPushed(workouts, results) {
  const okIds = new Set(results.filter((r) => r.ok).map((r) => String(r.id)));
  const at = new Date().toISOString();
  const rows = workouts.filter((w) => okIds.has(String(w.id)));
  await Promise.all(rows.map(async (w) => {
    try {
      await sb(`workouts?id=eq.${w.id}`, {
        method: "PATCH",
        prefer: "return=minimal",
        body: { watch_pushed_at: at, watch_pushed_sig: workoutWatchSig(w) },
      });
    } catch (e) {
      console.warn(`[pushWorkouts] no se pudo sellar watch_pushed_at de ${w.id}:`, e?.message || e);
    }
  }));
}

async function finishPush(athleteId, connId, results) {
  const failed = results.filter((r) => !r.ok);
  await sb(`device_connections?id=eq.${connId}`, {
    method: "PATCH",
    prefer: "return=minimal",
    body: {
      last_push_at: new Date().toISOString(),
      last_error: failed.length ? failed[0].error : null,
      updated_at: new Date().toISOString(),
    },
  });
}

async function actionPushWorkout(res, athleteId, workoutId) {
  const conn = usableConnection(await getConnection(athleteId));
  if (!conn) return jsonError(res, 400, "El atleta no tiene intervals.icu conectado");

  const rows = await sb(`workouts?id=eq.${workoutId}&select=*`);
  const w = rows?.[0];
  if (!w) return jsonError(res, 404, "Workout no encontrado");
  if (String(w.athlete_id) !== String(athleteId)) {
    return jsonError(res, 403, "Ese workout no pertenece al atleta");
  }

  // Sin evaluacion no hay ritmos reales: mandar un VDOT inventado
  // al reloj de un atleta es peor que no mandar nada.
  const vdot = await getLatestVdot(athleteId);
  if (!vdot) {
    return jsonError(res, 400,
      "El atleta no tiene evaluación VDOT. Evalúalo antes de enviar entrenamientos al reloj.");
  }

  if (!isRunWorkout(w, vdot)) {
    return jsonError(res, 400,
      `"${w.title}" no es un entrenamiento de carrera (no tiene ritmos). No se envía al reloj.`);
  }

  // Empujar al pasado no sirve: intervals.icu solo envia al reloj
  // los planificados de hoy/manana. Un workout viejo se crea en el
  // calendario pero nunca llega al dispositivo.
  const hoy = new Date().toISOString().slice(0, 10);
  if (w.scheduled_date < hoy) {
    return jsonError(res, 400,
      `"${w.title}" está programado para ${w.scheduled_date}, en el pasado. No se envía al reloj.`);
  }

  const results = await pushWorkouts(conn, [w], vdot);
  await finishPush(athleteId, conn.id, results);

  const r = results[0];
  if (!r.ok) return jsonError(res, 502, `intervals.icu rechazó el envío: ${r.error}`);
  return res.status(200).json({ ok: true, vdot_used: vdot, result: r });
}

async function actionPushRange(res, athleteId, from, to) {
  const conn = usableConnection(await getConnection(athleteId));
  if (!conn) return jsonError(res, 400, "El atleta no tiene intervals.icu conectado");

  // Rango: hoy -> workout pendiente mas lejano del atleta (tope 90 dias).
  // from/to del cliente son opcionales y solo se usan como pista; nunca
  // acortamos por debajo del plan real (el bug de "solo 14 dias" venia del
  // boton del cliente hardcodeado a days=14).
  const hoy = new Date().toISOString().slice(0, 10);
  const farRows = await sb(
    `workouts?athlete_id=eq.${athleteId}&scheduled_date=gte.${hoy}` +
    `&select=scheduled_date&order=scheduled_date.desc&limit=1`,
  );
  const farthest = farRows?.[0]?.scheduled_date || hoy;
  const cap = (() => {
    const d = new Date(`${hoy}T12:00:00`);
    d.setDate(d.getDate() + 90);
    return d.toISOString().slice(0, 10);
  })();
  const fromDate = hoy;
  let toDate = farthest > cap ? cap : farthest;
  // Si el cliente pide un "to" mas amplio (dentro del tope), lo respetamos.
  if (to && String(to) > toDate && String(to) <= cap) toDate = String(to);

  const workouts = await sb(
    `workouts?athlete_id=eq.${athleteId}` +
    `&scheduled_date=gte.${fromDate}&scheduled_date=lte.${toDate}` +
    `&select=*&order=scheduled_date.asc`,
  );
  if (!workouts?.length) {
    return res.status(200).json({
      ok: true, pushed: 0, upserted: 0, results: [],
      from: fromDate, to: toDate,
    });
  }

  // Sin evaluacion no hay ritmos reales: mandar un VDOT inventado
  // al reloj de un atleta es peor que no mandar nada.
  const vdot = await getLatestVdot(athleteId);
  if (!vdot) {
    return jsonError(res, 400,
      "El atleta no tiene evaluación VDOT. Evalúalo antes de enviar entrenamientos al reloj.");
  }

  // Omitir sesiones que no son de carrera (gimnasio, fuerza, etc.) y
  // las que estan en el pasado: no tienen ritmos o nunca llegan al reloj.
  const runnable = workouts.filter(
    (w) => isRunWorkout(w, vdot) && w.scheduled_date >= hoy,
  );
  const skipped = workouts.length - runnable.length;

  const results = await pushWorkouts(conn, runnable, vdot);
  await finishPush(athleteId, conn.id, results);

  // Ya no se distingue creado de actualizado: el bulk con upsert=true lo
  // resuelve el servidor y no dice cual de las dos cosas hizo con cada evento.
  const pushed = results.filter((r) => r.ok).length;

  return res.status(200).json({
    ok: true,
    vdot_used: vdot,
    from: fromDate,
    to: toDate,
    pushed,
    upserted: pushed,
    failed: results.filter((r) => !r.ok).length,
    skipped,
    results,
  });
}

/**
 * Borra en intervals.icu los eventos de estos workouts.
 *
 * Se usa bulk-delete porque acepta `external_id`, y ese es el unico dato que
 * tenemos: el id numerico del evento nunca se guardo. Ademas resuelve el borrado
 * por rango en UNA llamada en vez de una por entreno.
 */
async function deleteWorkoutEvents(conn, workoutIds) {
  const payload = buildIntervalsDeletePayload(workoutIds);
  if (!payload.length) return { ok: true, requested: 0, deleted: 0, status: 200, error: null };
  const r = await icuFetch(conn, "/athlete/0/events/bulk-delete", {
    method: "PUT",
    body: payload,
  });
  // intervals.icu devuelve cuantos borro de verdad: los external_id que ya no
  // existian no cuentan, y eso no es un fallo (el evento ya no molestaba).
  const deleted = Number(r.data?.deleted);
  console.log(`[deleteWorkoutEvents] pedidos=${payload.length} borrados=${Number.isFinite(deleted) ? deleted : "?"} status=${r.status}`);
  return {
    ok: r.ok,
    requested: payload.length,
    deleted: Number.isFinite(deleted) ? deleted : null,
    status: r.status,
    error: r.ok ? null : (r.text || "").slice(0, 200),
  };
}

/**
 * Acepta un workout (workout_id) o varios (workout_ids), para que el borrado
 * individual y el borrado por rango usen la misma accion.
 *
 * NO comprueba que los workouts existan: cuando esto se llama, ya se borraron de
 * la tabla. Lo que autoriza es `canAccessAthlete`, en el handler.
 */
async function actionDeleteWorkoutEvents(res, athleteId, workoutIds) {
  const ids = (Array.isArray(workoutIds) ? workoutIds : [workoutIds])
    .filter((v) => v != null && String(v).trim() !== "");
  if (!ids.length) return jsonError(res, 400, "Falta workout_id o workout_ids");

  // Un atleta sin reloj conectado no es un error: no hay nada que borrar alla.
  // Devolver 400 llenaria de ruido rojo un borrado que fue perfecto. Con la
  // conexion caida tampoco se intenta: sin credenciales validas solo saldria un
  // 401 y un aviso inutil para el coach.
  const conn = usableConnection(await getConnection(athleteId));
  if (!conn) {
    return res.status(200).json({ ok: true, requested: ids.length, skipped: "sin conexión activa a intervals.icu" });
  }

  const out = await deleteWorkoutEvents(conn, ids);
  if (!out.ok) return jsonError(res, 502, `intervals.icu rechazó el borrado: ${out.error}`);
  return res.status(200).json({ ok: true, requested: out.requested, deleted: out.deleted });
}

// Logica PURA del pull: no depende de res, devuelve un objeto con el resultado.
// La usa la ruta HTTP (actionPullActivity), que la pide para UN workout concreto.
// El webhook NO pasa por aqui: tiene su propio flujo (autoCompleteFromWebhook).
async function pullActivityCore(athleteId, workoutId) {
  const conn = usableConnection(await getConnection(athleteId));
  if (!conn) return { ok: false, reason: "sin conexion" };

  const rows = await sb(`workouts?id=eq.${workoutId}&select=*`);
  const w = rows?.[0];
  if (!w || String(w.athlete_id) !== String(athleteId)) {
    return { ok: false, reason: "workout no valido" };
  }
  if (!w.scheduled_date) return { ok: false, reason: "sin fecha" };

  // Trae actividades del dia del workout (intervals usa oldest/newest por fecha).
  const day = w.scheduled_date;
  const r = await icuFetch(conn, `/athlete/0/activities?oldest=${day}&newest=${day}`);
  if (!r.ok) return { ok: false, reason: `icu ${r.status}` };

  const activities = Array.isArray(r.data) ? r.data : [];
  if (!activities.length) return { ok: true, found: false };

  const best = pickBestActivity(activities);
  if (!best) return { ok: true, found: false };
  // Una carrera no se le pone a una sesión de fuerza/movilidad.
  if (!isRunWorkout(w)) return { ok: true, found: false, reason: "entreno sin carrera" };

  const patch = mapActivityToActual(best);
  await sb(`workouts?id=eq.${workoutId}`, {
    method: "PATCH", body: patch, prefer: "return=minimal",
  });

  return { ok: true, found: true, activity_name: best.name, actual: patch };
}

// Ruta HTTP: envuelve pullActivityCore y traduce el resultado a res.
/**
 * "Sincronizar ahora" (atleta o coach): trae de intervals.icu las actividades
 * de los últimos 3 días y completa los entrenos pendientes de esas fechas con
 * la misma lógica del webhook (idempotente por intervals_activity_id: una
 * actividad ya usada no marca dos veces). Cubre el caso de webhooks perdidos
 * sin esperar al cron de las 8:00.
 */
/**
 * Bienestar de los últimos 15 días (VFC, pulso en reposo, sueño) para la
 * disposición del día. Solo los campos que usa la app.
 */
async function actionWellness(res, athleteId) {
  const conn = usableConnection(await getConnection(athleteId));
  if (!conn) return res.status(200).json({ ok: true, connected: false, rows: [] });
  const hoy = localDateStr(-5);
  const desde = localDateStr(-5, Date.now() - 15 * 86400000);
  const icuAth = conn.provider_athlete_id || "0";
  const r = await icuFetch(conn, `/athlete/${encodeURIComponent(icuAth)}/wellness?oldest=${desde}&newest=${hoy}`);
  if (!r.ok) return jsonError(res, 502, `intervals.icu respondió ${r.status}`);
  const rows = (Array.isArray(r.data) ? r.data : []).map((w) => ({
    id: w.id,
    hrv: w.hrv ?? null,
    restingHR: w.restingHR ?? null,
    sleepSecs: w.sleepSecs ?? null,
    sleepScore: w.sleepScore ?? null,
  }));
  return res.status(200).json({ ok: true, connected: true, today: hoy, rows });
}

/** Reparto de intensidad (zonas de FC) de las últimas 8 semanas de carreras. */
async function actionZones(res, athleteId) {
  const conn = usableConnection(await getConnection(athleteId));
  if (!conn) return res.status(200).json({ ok: true, connected: false });
  const hoy = localDateStr(-5);
  const desde = localDateStr(-5, Date.now() - 56 * 86400000);
  const icuAth = conn.provider_athlete_id || "0";
  const r = await icuFetch(conn, `/athlete/${encodeURIComponent(icuAth)}/activities?oldest=${desde}&newest=${hoy}`);
  if (!r.ok) return jsonError(res, 502, `intervals.icu respondió ${r.status}`);
  const dist = weeklyZoneDistribution(Array.isArray(r.data) ? r.data : [], { weeks: 8, todayYmd: hoy });
  return res.status(200).json({ ok: true, connected: true, ...dist });
}

async function actionSyncNow(res, athleteId) {
  const conn = usableConnection(await getConnection(athleteId));
  if (!conn) return jsonError(res, 400, "No tienes intervals.icu conectado");
  const hoy = localDateStr(-5);
  const desde = localDateStr(-5, Date.now() - 2 * 86400000);
  const icuAth = conn.provider_athlete_id || "0";
  const r = await icuFetch(conn, `/athlete/${encodeURIComponent(icuAth)}/activities?oldest=${desde}&newest=${hoy}`);
  if (!r.ok) return jsonError(res, 502, `intervals.icu respondió ${r.status}`);
  const activities = (Array.isArray(r.data) ? r.data : [])
    .sort((a, b) => String(a.start_date_local || a.start_date || "").localeCompare(String(b.start_date_local || b.start_date || "")));

  let marked = 0;
  const results = [];
  for (const act of activities) {
    try {
      const pr = await autoCompleteFromWebhook(conn, act);
      if (pr?.marked) marked += 1;
      results.push({ activity_id: act.id, workout_id: pr?.workout_id ?? null, marked: Boolean(pr?.marked), reason: pr?.reason || null });
    } catch (e) {
      results.push({ activity_id: act.id, marked: false, reason: e?.message || "error" });
    }
  }
  try {
    await sb(`device_connections?id=eq.${conn.id}`, {
      method: "PATCH", prefer: "return=minimal",
      body: { last_pull_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    });
  } catch (e) {
    console.warn("[sync-now] no se pudo sellar last_pull_at:", e.message);
  }
  console.log(`[sync-now] atleta ${athleteId}: actividades=${activities.length} marcadas=${marked}`);
  return res.status(200).json({ ok: true, from: desde, to: hoy, activities: activities.length, marked, results });
}

async function actionPullActivity(res, athleteId, workoutId) {
  const result = await pullActivityCore(athleteId, workoutId);
  if (!result.ok) return jsonError(res, 400, result.reason);
  return res.status(200).json(result);
}

/**
 * La actividad que viene DENTRO del evento del webhook.
 *
 * Los webhooks ACTIVITY_UPLOADED y ACTIVITY_ANALYZED incluyen el objeto
 * `activity` completo (documentado en el cookbook de intervals.icu), con los
 * mismos campos que devuelve la lista de actividades. Se exige `id` porque sin
 * el no hay candado de idempotencia: en ese caso es mejor ir a preguntar.
 */
function webhookActivity(ev) {
  const act = ev?.activity;
  return act && typeof act === "object" && act.id != null ? act : null;
}

/**
 * Un mismo webhook puede traer VARIOS eventos de la misma actividad:
 * ACTIVITY_ANALYZED se envia con 60s de retraso justamente para consolidar en
 * una entrega lo que ya se aviso con ACTIVITY_UPLOADED. Procesar los dos
 * repetia la pasada completa; la idempotencia evitaba marcar el workout dos
 * veces, pero las llamadas ya se habian gastado.
 *
 * Clave de deduplicacion: el id de la actividad. Cuando el evento no la trae,
 * la clave es el atleta, porque entonces el procesamiento es "la mas reciente
 * del rango" y dos eventos del mismo atleta hacen exactamente el mismo trabajo.
 * NO se deduplica por atleta si hay actividad: dos actividades distintas del
 * mismo atleta son dos entrenos distintos que marcar.
 *
 * Gana ACTIVITY_ANALYZED, que llega con los datos ya calculados.
 */
function dedupeActivityEvents(events) {
  const byKey = new Map();
  for (const ev of events) {
    if (ev?.type !== "ACTIVITY_UPLOADED" && ev?.type !== "ACTIVITY_ANALYZED") continue;
    const act = webhookActivity(ev);
    const key = act ? `activity:${act.id}` : `athlete:${ev.athlete_id}`;
    const prev = byKey.get(key);
    if (!prev || (ev.type === "ACTIVITY_ANALYZED" && prev.type !== "ACTIVITY_ANALYZED")) {
      byKey.set(key, ev);
    }
  }
  return [...byKey.values()];
}

/**
 * Un cambio de ajustes puede llegar repetido en la misma entrega: el atleta
 * toca las zonas de varios deportes de una vez y sale un aviso por cada uno.
 * Todos provocarian exactamente el mismo reenvio, asi que se queda uno por
 * atleta.
 */
function dedupeSettingsEvents(events) {
  const byAthlete = new Map();
  for (const ev of events) {
    if (ev?.type !== "SPORT_SETTINGS_UPDATED") continue;
    const key = `athlete:${ev.athlete_id}`;
    if (!byAthlete.has(key)) byAthlete.set(key, ev);
  }
  return [...byAthlete.values()];
}

// Ventana de reenvio cuando cambian las zonas del atleta. Un plan puede ocupar
// meses, y reenviarlo entero en cada cambio gastaria rate limit en entrenos que
// aun pueden cambiar de sitio o desaparecer. Cuatro semanas cubre lo que el
// atleta va a correr de verdad antes del siguiente ajuste.
const RESYNC_WINDOW_DAYS = 28;

/**
 * Reenvia los workouts futuros pendientes del atleta para que sus ritmos se
 * recalculen con el VDOT actual.
 *
 * Se dispara con SPORT_SETTINGS_UPDATED: si el atleta cambia su umbral o sus
 * zonas en intervals.icu, todo lo que ya le enviamos quedo con ritmos calculados
 * sobre los valores viejos.
 *
 * No duplica nada porque pushWorkouts va por events/bulk?upsert=true: empareja
 * por external_id (raf-<id>) y ACTUALIZA el evento en su sitio.
 *
 * OJO: los ritmos se regeneran desde NUESTRO VDOT, no desde las zonas nuevas de
 * intervals.icu. Lo que arregla esto es que el reloj vuelva a tener los ritmos
 * que el coach planifico, no adoptar el criterio del atleta.
 */
async function resyncFutureWorkouts(conn) {
  const athleteId = conn.athlete_id;
  const hoy = localDateStr(-5);
  const hasta = localDateStr(-5, Date.now() + RESYNC_WINDOW_DAYS * 86400000);

  // Sin evaluacion no hay ritmos que recalcular, y mandar un VDOT inventado al
  // reloj es peor que no mandar nada (mismo criterio que el envio manual).
  const vdot = await getLatestVdot(athleteId);
  if (!vdot) return { ok: true, resynced: 0, reason: "el atleta no tiene VDOT" };

  const rows = await sb(
    `workouts?athlete_id=eq.${athleteId}` +
    `&scheduled_date=gte.${hoy}&scheduled_date=lte.${hasta}` +
    // not.is.true y no is.false: si `done` viniera en NULL, ese entreno tampoco
    // esta hecho y dejarlo fuera seria dejarlo con los ritmos viejos.
    `&done=not.is.true&select=*&order=scheduled_date.asc`
  );
  // Lo que no es de carrera (gimnasio, fuerza) no lleva ritmos que recalcular.
  const runnable = (rows || []).filter((w) => isRunWorkout(w, vdot));
  if (!runnable.length) {
    return { ok: true, resynced: 0, reason: "sin workouts futuros pendientes en la ventana" };
  }

  const results = await pushWorkouts(conn, runnable, vdot);
  const resynced = results.filter((r) => r.ok).length;
  try {
    await finishPush(athleteId, conn.id, results);
  } catch (e) {
    // El sello en device_connections es informativo: no vale perder por el el
    // resultado de un reenvio que si ocurrio.
    console.warn("[icu-webhook] no se pudo sellar last_push_at:", e.message);
  }
  return {
    ok: true,
    resynced,
    failed: results.length - resynced,
    vdot_used: vdot,
    window: `${hoy}..${hasta}`,
  };
}

/* ---------- Recalculo de ritmos tras una evaluacion nueva ---------- */

// Ventana maxima del recalculo. Mas alla de 6 semanas el plan se reescribe
// igual, asi que los ritmos de dentro de tres meses no son un problema de hoy.
const VDOT_RESYNC_WINDOW_DAYS = 42;

// Un workout de prueba cierra la ventana: lo que venga despues se planificara
// con el VDOT que mida ESE test, no con el de ahora.
// "marat[oó]n" ya cubre "MEDIA MARATON", que lo contiene.
const TEST_WORKOUT_RE = /(test|marat[oó]n)/i;

/**
 * Reescribe los ritmos de los workouts futuros del atleta al VDOT de su ultima
 * evaluacion y los reenvia al reloj.
 *
 * Los ritmos se guardan absolutos ("4:23-4:31"), y un ritmo absoluto es opaco:
 * para llevarlo al VDOT nuevo hay que deducir primero su zona Daniels, y eso
 * solo sale bien sabiendo con que VDOT se escribio. De ahi la columna
 * generated_with_vdot. Cuando falta, la fila se SALTA a proposito: con el origen
 * equivocado el mapeo se desplaza de zona entera y en silencio (a VDOT 42.5 la
 * zona R son 4:03, que en un plan escrito a 47.2 es la zona I), y un workout con
 * los ritmos viejos es mucho menos dano que uno con los ritmos de otra zona.
 *
 * Idempotente: cada fila recalculada guarda el target como nuevo origen, asi que
 * repetir la operacion no vuelve a desplazar nada.
 */
async function resyncPacesAfterEvaluation(athleteId) {
  // Toda la serie de tests: hace falta el primero (tope), el anterior (guardas)
  // y el ultimo (lo medido). Orden unificado con el resto de la app: manda la
  // fecha real del test y created_at solo desempata entre tests del mismo dia.
  const evals = await sb(
    `athlete_evaluations?athlete_id=eq.${athleteId}&select=vdot,test_date,created_at` +
    `&order=test_date.asc,created_at.asc`
  );
  const vdots = (evals || [])
    .map((e) => Number(e.vdot))
    .filter((v) => Number.isFinite(v) && v > 0);
  if (!vdots.length) {
    return { ok: true, recalculated: 0, reason: "el atleta no tiene evaluaciones con VDOT" };
  }

  const measured = vdots[vdots.length - 1];
  const previous = vdots.length > 1 ? vdots[vdots.length - 2] : null;
  const first = vdots[0];
  const { target, delta, reason } = resolveTargetVdotAfterTest({ measured, previous, first });

  const hoy   = localDateStr(-5);
  const limite = localDateStr(-5, Date.now() + VDOT_RESYNC_WINDOW_DAYS * 86400000);
  const rows = await sb(
    `workouts?athlete_id=eq.${athleteId}` +
    `&scheduled_date=gte.${hoy}&scheduled_date=lte.${limite}` +
    // not.is.true y no is.false: un `done` en NULL tampoco esta hecho.
    `&done=not.is.true&select=*&order=scheduled_date.asc`
  );

  // El corte es el proximo test ESTRICTAMENTE futuro. Si el test que se acaba de
  // hacer sigue en el calendario sin marcar, cortar en el dejaria la ventana en
  // un solo dia y el recalculo no tocaria nada.
  const nextTest = (rows || []).find(
    (w) => w.scheduled_date > hoy && TEST_WORKOUT_RE.test(String(w.title || ""))
  );
  // El propio test entra en la ventana: su ritmo objetivo tambien sale del VDOT.
  const hasta = nextTest?.scheduled_date || limite;
  const enVentana = (rows || []).filter((w) => w.scheduled_date <= hasta);

  const actualizados = [];
  let sinOrigen = 0;
  let sinCambio = 0;
  const fitnessLookup = await loadFitnessTestLookup((enVentana || []).map((w) => w.coach_id));

  for (const w of enVentana) {
    const origen = Number(w.generated_with_vdot);
    if (!Number.isFinite(origen) || origen <= 0) { sinOrigen += 1; continue; }

    const antes = readStructure(w);
    if (!antes.length) { sinCambio += 1; continue; }

    const despues = stripTestTimeGoalsFromStructure(
      w.title,
      rescaleStructureToVdot(antes, target, origen),
      fitnessTestFlagForWorkout(w, fitnessLookup),
    );
    if (JSON.stringify(antes) === JSON.stringify(despues)) { sinCambio += 1; continue; }

    await sb(`workouts?id=eq.${w.id}`, {
      method: "PATCH",
      prefer: "return=minimal",
      body: { structure: despues, generated_with_vdot: target },
    });
    actualizados.push({ ...w, structure: despues, generated_with_vdot: target });
  }

  // Reenvio al reloj: bulk con upsert por external_id, actualiza en su sitio.
  let pushed = 0;
  let pushFailed = 0;
  let pushSkipped = null;
  if (!actualizados.length) {
    pushSkipped = "sin workouts recalculados";
  } else {
    // Solo una fila active. pending_revocation no se usa para reenviar al reloj.
    const conn = usableConnection(await getConnection(athleteId));
    if (!conn) {
      pushSkipped = "el atleta no tiene intervals.icu conectado";
    } else {
      // Lo que no es de carrera (fuerza, gimnasio) no lleva ritmos al reloj.
      const runnable = actualizados.filter((w) => isRunWorkout(w, target));
      if (!runnable.length) {
        pushSkipped = "nada de carrera que enviar";
      } else {
        const results = await pushWorkouts(conn, runnable, target);
        pushed = results.filter((r) => r.ok).length;
        pushFailed = results.length - pushed;
        try {
          await finishPush(athleteId, conn.id, results);
        } catch (e) {
          // El sello es informativo: no vale perder por el un reenvio que ocurrio.
          console.warn("[vdot-resync] no se pudo sellar last_push_at:", e.message);
        }
      }
    }
  }

  console.log(
    `[vdot-resync] atleta ${athleteId}: test VDOT ${measured} → target ${target} ` +
    `(${reason}), ${actualizados.length} workouts recalculados hasta ${hasta}` +
    ` · sin VDOT de origen ${sinOrigen} · sin cambio ${sinCambio}` +
    ` · reenviados al reloj ${pushed}${pushFailed ? ` (fallaron ${pushFailed})` : ""}` +
    `${pushSkipped ? ` · sin reenviar: ${pushSkipped}` : ""}`
  );

  return {
    ok: true,
    measured,
    previous,
    first,
    target,
    delta,
    reason,
    until: hasta,
    capped_by_test: nextTest ? { title: nextTest.title, date: nextTest.scheduled_date } : null,
    scanned: enVentana.length,
    recalculated: actualizados.length,
    without_origin: sinOrigen,
    unchanged: sinCambio,
    pushed,
    push_failed: pushFailed,
    push_skipped: pushSkipped,
  };
}

async function actionVdotResync(res, athleteId) {
  const out = await resyncPacesAfterEvaluation(athleteId);
  return res.status(200).json(out);
}

// Trae los intervalos/laps crudos de una actividad para la comparacion por
// bloque del coach (plan vs ejecutado). No escribe nada; solo lee.
async function actionActivityIntervals(res, athleteId, activityId) {
  if (!activityId) return jsonError(res, 400, "Falta 'activity_id'");

  const conn = usableConnection(await getConnection(athleteId));
  if (!conn) return jsonError(res, 400, "El atleta no tiene intervals.icu conectado");

  const r = await icuFetch(conn, `/activity/${activityId}/intervals`);
  if (!r.ok) {
    return jsonError(res, 502, `intervals.icu no respondio (${r.status})`);
  }

  const raw = Array.isArray(r.data?.icu_intervals) ? r.data.icu_intervals : [];
  const laps = raw.map((it) => ({
    moving_time: it.moving_time,
    distance: it.distance,
    // WORK / RECOVERY de intervals.icu: ayuda a ubicar series y descansos.
    type: it.type || "",
    average_speed: it.average_speed,
    average_heartrate: it.average_heartrate,
  }));

  return res.status(200).json({ ok: true, count: laps.length, icu_intervals: laps });
}

/**
 * Coordenadas GPS de una actividad (bajo demanda, no se guardan en workouts).
 * streams latlng + distance + time (alineados, ≤ 2000 puntos) para colorear
 * el recorrido por ritmo y sacar los parciales por km.
 */
async function actionActivityMap(res, athleteId, workoutId, unplannedId = null) {
  if (!workoutId && !unplannedId) return jsonError(res, 400, "Falta 'workout_id'");

  // Carrera sin entreno programado: misma ruta, leída desde unplanned_activities.
  const rows = unplannedId
    ? ((await sb(`unplanned_activities?id=eq.${encodeURIComponent(unplannedId)}&select=id,athlete_id,activity_id`)) || [])
        .map((u) => ({ id: u.id, athlete_id: u.athlete_id, intervals_activity_id: u.activity_id }))
    : await sb(`workouts?id=eq.${encodeURIComponent(workoutId)}&select=id,athlete_id,intervals_activity_id`);
  const w = rows?.[0];
  if (!w) return jsonError(res, 404, "Workout no encontrado");
  if (String(w.athlete_id) !== String(athleteId)) {
    return jsonError(res, 403, "Ese workout no pertenece al atleta");
  }
  if (!w.intervals_activity_id) {
    return res.status(200).json({
      ok: true,
      coords: [],
      reason: "no_activity",
      message: "Esta actividad no tiene datos de ruta",
    });
  }

  const conn = usableConnection(await getConnection(athleteId));
  if (!conn) return jsonError(res, 400, "El atleta no tiene intervals.icu conectado");

  const r = await icuFetch(
    conn,
    `/activity/${encodeURIComponent(w.intervals_activity_id)}/streams?types=latlng,distance,time,altitude,heartrate`
  );
  if (!r.ok) {
    return jsonError(res, 502, `intervals.icu no respondio (${r.status})`);
  }
  const { coords, dist, time, alt, hr } = parseIcuStreams(r.data, { maxPoints: 2000 });

  if (!coords.length) {
    return res.status(200).json({
      ok: true,
      coords: [],
      reason: "no_gps",
      message: "Esta actividad no tiene datos de ruta",
      activity_id: w.intervals_activity_id,
    });
  }

  // FC máx para las zonas del mapa: la del perfil (prueba/evaluación) o, si no
  // hay, la más alta registrada en el último año.
  let maxHr = null;
  if (hr) {
    try {
      const a = await sb(`athletes?id=eq.${encodeURIComponent(athleteId)}&select=fc_max`);
      maxHr = Number(a?.[0]?.fc_max) > 100 ? Number(a[0].fc_max) : null;
      if (!maxHr) {
        const since = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
        const top = await sb(
          `workouts?athlete_id=eq.${encodeURIComponent(athleteId)}&scheduled_date=gte.${since}&actual_max_hr=not.is.null&select=actual_max_hr&order=actual_max_hr.desc&limit=3`
        );
        // La segunda más alta: un pico suelto del sensor no infla las zonas.
        const vals = (top || []).map((r) => Number(r.actual_max_hr)).filter((v) => v > 100 && v < 230);
        maxHr = vals.length >= 2 ? vals[1] : vals[0] || null;
      }
    } catch {
      maxHr = null;
    }
  }

  return res.status(200).json({
    ok: true,
    coords,
    dist,
    time,
    alt,
    hr,
    max_hr: maxHr,
    count: coords.length,
    activity_id: w.intervals_activity_id,
  });
}

/* ---------- OAuth: autorizacion + callback ---------- */

// El frontend llama a esto con JWT; devolvemos la URL a la que
// hay que redirigir al atleta.
async function actionOauthStart(res, athleteId, userId) {
  if (!ICU_CLIENT_ID) return jsonError(res, 500, "Falta INTERVALS_CLIENT_ID");
  const pending = await getConnection(athleteId);
  if (pending?.status === PENDING_REVOCATION_STATUS) {
    return jsonError(res, 409, "Hay una desconexión pendiente de revocación. Reintenta desconectar antes de volver a conectar.");
  }

  const state = crypto.randomBytes(32).toString("hex");

  await sb("oauth_states", {
    method: "POST",
    prefer: "return=minimal",
    body: { state, athlete_id: athleteId, user_id: userId },
  });

  const url = new URL(ICU_OAUTH_AUTH);
  url.searchParams.set("client_id", ICU_CLIENT_ID);
  url.searchParams.set("redirect_uri", REDIRECT_URI);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", ICU_SCOPES);
  url.searchParams.set("state", state);

  return res.status(200).json({ ok: true, authorize_url: url.toString() });
}

// Callback: SIN JWT, verificado por 'state' anti-CSRF.
// Siempre aterriza en Perfil → Config del atleta para que IntervalsConnect
// (aviso de conexion + "falta conectar el reloj") quede a la vista.
function redirectToApp(res, params) {
  const url = new URL(`${APP_URL}/`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("tab", "profile");
  url.searchParams.set("profile_tab", "config");
  res.writeHead(302, { Location: url.toString() });
  return res.end();
}

async function handleOauthCallback(req, res) {
  const { code, state, error } = req.query || {};

  // El atleta cancelo en intervals.icu
  if (error) return redirectToApp(res, { intervals: "cancelled" });
  if (!code || !state) return redirectToApp(res, { intervals: "error" });

  // 1) Validar el state (anti-CSRF) y que no haya expirado
  const rows = await sb(
    `oauth_states?state=eq.${encodeURIComponent(state)}&select=*`
  );
  const st = rows?.[0];
  if (!st) return redirectToApp(res, { intervals: "invalid_state" });

  // Consumir el state siempre (un solo uso)
  await sb(`oauth_states?state=eq.${encodeURIComponent(state)}`, {
    method: "DELETE", prefer: "return=minimal",
  });

  if (new Date(st.expires_at) < new Date()) {
    return redirectToApp(res, { intervals: "expired" });
  }

  const pendingConn = await getConnection(st.athlete_id);
  if (pendingConn?.status === PENDING_REVOCATION_STATUS) {
    return redirectToApp(res, { intervals: "error" });
  }

  // 2) Canjear el code por tokens (form-encoded, sin redirect_uri)
  let tok;
  try {
    const form = new URLSearchParams();
    form.set("client_id", ICU_CLIENT_ID);
    form.set("client_secret", ICU_CLIENT_SECRET);
    form.set("code", code);

    const r = await fetch(ICU_OAUTH_TOKEN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    tok = await r.json();
    if (!r.ok || !tok.access_token) {
      console.error("[oauth] token exchange fallo:", r.status, JSON.stringify(tok));
      return redirectToApp(res, { intervals: "token_error" });
    }
  } catch (e) {
    console.error("[oauth] token exchange error:", e.message);
    return redirectToApp(res, { intervals: "token_error" });
  }

  // 3) La respuesta trae el athlete directamente: { token_type, access_token, scope, athlete: { id, name } }
  const providerAthleteId = tok.athlete?.id || null;

  // 4) Guardar la conexion (upsert por athlete_id + provider).
  // intervals.icu no emite refresh tokens ni expiracion (confirmado por David).
  const payload = {
    athlete_id: st.athlete_id,
    provider: "intervals_icu",
    auth_type: "oauth",
    access_token: tok.access_token,
    refresh_token: null,
    expires_at: null,
    scope: tok.scope || ICU_SCOPES,
    provider_athlete_id: providerAthleteId,
    api_key: null,              // en OAuth no hay api_key
    status: "active",
    last_error: null,
    updated_at: new Date().toISOString(),
  };

  const existing = await getConnection(st.athlete_id);
  if (existing?.status === PENDING_REVOCATION_STATUS) {
    return redirectToApp(res, { intervals: "error" });
  }
  if (existing) {
    await sb(`device_connections?id=eq.${existing.id}`, {
      method: "PATCH", body: payload, prefer: "return=minimal",
    });
  } else {
    await sb("device_connections", {
      method: "POST", body: payload, prefer: "return=minimal",
    });
  }

  // Limpieza oportunista de states caducados
  try {
    await sb(`oauth_states?expires_at=lt.${new Date().toISOString()}`, {
      method: "DELETE", prefer: "return=minimal",
    });
  } catch { /* no critico */ }

  return redirectToApp(res, { intervals: "connected" });
}

/* ---------- Webhook intervals.icu ---------- */
/**
 * Recibe los avisos de intervals.icu y hace dos cosas:
 * - ACTIVITY_UPLOADED / ACTIVITY_ANALYZED: marcan hecho el workout ejecutado.
 * - SPORT_SETTINGS_UPDATED: el atleta cambio su umbral o sus zonas, asi que se
 *   reenvian sus workouts futuros para que el reloj recupere los ritmos que el
 *   coach planifico.
 *
 * Los de calendario (CALENDAR_UPDATED y los legacy CALENDAR_EVENT_*) se cuentan
 * y se ignoran, porque el puente con el reloj es de ida: lo que el atleta cambie
 * en su calendario de intervals.icu no vuelve a la app.
 *
 * Se autentica con el `secret` del body y responde SIEMPRE 200 con cuerpo
 * cuando el secret es valido: intervals.icu reintenta con backoff exponencial
 * ante cualquier respuesta que no sea 2xx (y hay reportes de que un 204 tambien
 * le dispara reintentos), asi que nada que ya se haya procesado debe salir de
 * aqui con otro codigo.
 */
async function handleIcuWebhook(req, res) {
  const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
  console.log("[icu-webhook] recibido:", JSON.stringify(body?.events?.map(e => ({
    type: e.type, athlete_id: e.athlete_id, activity_id: e.activity?.id ?? null,
  }))));

  // 1) Verificar el secret (viene en el body, no en headers)
  if (!ICU_WEBHOOK_SECRET || body.secret !== ICU_WEBHOOK_SECRET) {
    console.warn("[icu-webhook] secret invalido");
    return res.status(401).json({ error: "Unauthorized" });
  }
  const events = Array.isArray(body.events) ? body.events : [];

  // 2) Deduplicar: de los dos avisos de una misma actividad sale UNA pasada, y
  //    de varios cambios de ajustes del mismo atleta, un solo reenvio.
  const pending = [...dedupeActivityEvents(events), ...dedupeSettingsEvents(events)];
  console.log(
    `[icu-webhook] secret OK eventos=${events.length} a_procesar=${pending.length}`,
  );

  // 3) Procesar ANTES de responder. En serverless, el trabajo que queda pendiente
  //    despues de enviar la respuesta puede quedar congelado por el runtime. El
  //    procesamiento es corto y la idempotencia (intervals_activity_id) cubre los
  //    reintentos si tardamos, asi que es seguro procesar y luego responder 200.
  const results = [];
  for (const ev of pending) {
    const esAjustes = ev.type === "SPORT_SETTINGS_UPDATED";
    const activity = esAjustes ? null : webhookActivity(ev);
    console.log("[icu-webhook] procesando", ev.type, "athlete", ev.athlete_id,
      esAjustes ? "(cambio de zonas)" : `activity ${activity?.id ?? "(no viene en el payload)"}`);
    try {
      // El evento identifica al atleta por su id de intervals.icu. Buscamos su
      // conexion COMPLETA por provider_athlete_id: hace falta el token para
      // icuFetch si toca recurrir al fallback.
      const rows = await sb(
        `device_connections?provider_athlete_id=eq.${encodeURIComponent(ev.athlete_id)}` +
        `&provider=eq.intervals_icu&status=eq.active&select=*`
      );
      const conn = usableConnection(rows?.[0]);
      if (!conn) {
        console.warn("[icu-webhook] sin conexion activa para", ev.athlete_id);
        continue;
      }
      console.log("[icu-webhook] conexion athlete_id", conn.athlete_id);
      const pr = esAjustes
        ? await resyncFutureWorkouts(conn)
        : await autoCompleteFromWebhook(conn, activity);
      console.log("[icu-webhook] resultado:", JSON.stringify(pr));
      if (esAjustes) {
        console.log(
          `[icu-webhook] SPORT_SETTINGS_UPDATED athlete ${conn.athlete_id}: ` +
          `resincronizados ${pr.resynced} workouts` +
          (pr.reason ? ` (${pr.reason})` : ""),
        );
      }
      if (pr.marked) {
        console.log(`[icu-webhook] workout ${pr.workout_id} marcado hecho athlete ${conn.athlete_id}`);
      }
      results.push(pr);
    } catch (e) {
      // Best effort: un fallo nuestro de resync no debe provocar reintentos de
      // intervals.icu, asi que se loguea y la respuesta sigue siendo 200.
      console.error("[icu-webhook] error evento:", e.message);
    }
  }

  // 4) Responder 200 una vez terminado TODO el procesamiento.
  return res.status(200).json({
    ok: true, received: events.length, processed: pending.length, results,
  });
}

/* ---------- Handler ---------- */
/* ---------- Calendario .ics (suscripción desde el celular) ---------- */
const ICS_SECRET = () => process.env.ICS_SECRET || `ics|${SERVICE_KEY}`;

/** GET público con token firmado: devuelve el plan del atleta en .ics. */
async function handleIcsFeed(req, res) {
  const raw = String(req.query?.t || "").replace(/\.ics$/i, "");
  const athleteId = verifyIcsToken(raw, ICS_SECRET());
  if (!athleteId) return res.status(404).send("Calendario no encontrado");
  const from = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  const to = new Date(Date.now() + 200 * 86400000).toISOString().slice(0, 10);
  const [ath, rows] = await Promise.all([
    sb(`athletes?id=eq.${encodeURIComponent(athleteId)}&select=name`),
    sb(`workouts?athlete_id=eq.${encodeURIComponent(athleteId)}&scheduled_date=gte.${from}&scheduled_date=lte.${to}` +
      "&select=id,scheduled_date,title,type,total_km,duration_min,structure,description,done,generated_with_vdot&order=scheduled_date.asc&limit=600"),
  ]);
  if (!ath?.[0]) return res.status(404).send("Calendario no encontrado");
  const body = buildIcs(rows || [], { athleteName: ath[0].name || "", appUrl: APP_URL });
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'inline; filename="entrenos.ics"');
  res.setHeader("Cache-Control", "public, max-age=900");
  return res.status(200).send(body);
}

/** Enlace privado del atleta (solo él o su coach). */
function actionIcsLink(res, athleteId) {
  const token = icsToken(athleteId, ICS_SECRET());
  const https = `${APP_URL}/api/calendar/${token}.ics`;
  return res.status(200).json({ ok: true, url: https, webcal: https.replace(/^https?:/, "webcal:") });
}

export default async function handler(req, res) {
  if (!SUPABASE_URL || !SERVICE_KEY) {
    return jsonError(res, 500, "Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY");
  }

  const qAction = req.query?.action;

  // Ruta SIN JWT: viene de intervals.icu redirigiendo al navegador.
  // Se asegura con el 'state' anti-CSRF, no con sesion.
  if (qAction === "oauth-callback") {
    return handleOauthCallback(req, res);
  }

  // Webhook de intervals.icu (servidores de David, sin sesion). Se autentica
  // con el 'secret' que viene en el body, verificado dentro del handler.
  if (qAction === "icu-webhook") {
    return handleIcuWebhook(req, res);
  }

  // Feed .ics: GET sin sesión, autenticado por el token firmado del enlace.
  if (qAction === "ics") {
    try {
      return await handleIcsFeed(req, res);
    } catch (e) {
      console.error("[ics]", e.message);
      return res.status(500).send("Error generando el calendario");
    }
  }

  // A partir de aqui, todo exige POST + JWT (como hoy)
  if (req.method !== "POST") return jsonError(res, 405, "Method not allowed");

  // 1) Identidad verificada (JWT de Supabase)
  const user = await requireUser(req);
  if (!user) return jsonError(res, 401, "No autenticado");

  const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
  const { action, athlete_id } = body;

  if (!action) return jsonError(res, 400, "Falta 'action'");

  // Sin athlete_id: revoca las conexiones que delete_own_account va a borrar
  // (el atleta propio y los atletas huérfanos del coach) y no llama al RPC.
  if (action === "prepare-account-deletion") {
    try {
      return await actionPrepareAccountDeletion(res, user.id);
    } catch (err) {
      console.error("[integrations] prepare-account-deletion", err);
      return jsonError(res, 500, err.message || "Error interno");
    }
  }

  if (!athlete_id) return jsonError(res, 400, "Falta 'athlete_id'");

  // 2) Autorizacion: el atleta o su coach/staff. Evita IDOR.
  const allowed = await canAccessAthlete(user.id, athlete_id);
  if (!allowed) return jsonError(res, 403, "Sin acceso a ese atleta");

  try {
    switch (action) {
      case "connect":       return await actionConnect(res, athlete_id, body.api_key);
      case "disconnect":    return await actionDisconnect(res, athlete_id);
      case "status":        return await actionStatus(res, athlete_id);
      case "push-workout":  return await actionPushWorkout(res, athlete_id, body.workout_id);
      case "push-range":    return await actionPushRange(res, athlete_id, body.from, body.to);
      case "delete-workout": return await actionDeleteWorkoutEvents(res, athlete_id, body.workout_ids ?? body.workout_id);
      case "pull-activity": return await actionPullActivity(res, athlete_id, body.workout_id);
      case "activity-intervals": return await actionActivityIntervals(res, athlete_id, body.activity_id);
      case "activity-map":  return await actionActivityMap(res, athlete_id, body.workout_id, body.unplanned_id);
      case "vdot-resync":   return await actionVdotResync(res, athlete_id);
      case "sync-now":      return await actionSyncNow(res, athlete_id);
      case "oauth-start":   return await actionOauthStart(res, athlete_id, user.id);
      case "wellness":      return await actionWellness(res, athlete_id);
      case "zones":         return await actionZones(res, athlete_id);
      case "ics-link":      return actionIcsLink(res, athlete_id);
      default:              return jsonError(res, 400, `Acción no soportada: ${action}`);
    }
  } catch (err) {
    console.error("[integrations]", err);
    return jsonError(res, 500, err.message || "Error interno");
  }
}
