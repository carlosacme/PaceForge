import { createClient } from "@supabase/supabase-js";
import {
  requireUser,
  areRelated,
  jsonError,
} from "../lib/apiAuth.js";
import {
  pushTargets,
  sendToAllDevices,
  logDelivery,
} from "../lib/fcmPush.js";
import { addDaysYmd, colombiaMidnightIso, colombiaTodayYmd } from "../lib/cotDate.js";
import {
  planDailyPushes,
  streakRiskCopy,
  streaksByAthlete,
} from "../lib/streakRisk.js";
import {
  athleteWeekSummary,
  summaryWeekRanges,
  nextWeekPreview,
  nextWeekSentence,
  rowsInRange,
  weeklySummaryCopy,
} from "../lib/weekStats.js";
import {
  fetchWorkoutsInRange,
  loadAthleteUserMap,
  loadPushTargetsByUser,
  sentKindUserIds,
} from "../lib/pushCronQuery.js";
import { runWatchSyncBackfill } from "../lib/watchSyncBackfill.js";
import { runIcuKeepalive } from "../lib/icuKeepalive.js";
import { recordCronRun, cronHealthProblems, healthEmail, runBackup, opsAlertEmail } from "../lib/opsHealth.js";
import { sendEmailViaResend } from "../lib/emailSender.js";
import { RACE_EVE_KIND, raceEveCopy } from "../lib/raceCheck.js";
import { runMonthlySummary } from "../lib/runMonthlySummary.js";
import { athleteAdherence, coachWeeklyCopy, COACH_WEEKLY_KIND, COACH_WEEKLY_TYPE } from "../lib/teamAdherence.js";
import { tomorrowPreviewCopy, TOMORROW_KIND, PREVIEW_TYPES } from "../lib/tomorrowPreview.js";
import { billingStatus, athleteReminder, shouldPushToday } from "../src/lib/billing.js";
import { retryPendingRevocations } from "../lib/icuRevoke.js";

const STREAK_KIND = "streak_risk";
const WEEKLY_KIND = "weekly_summary";
const REMIND_KIND = "athlete_calendar";
const STREAK_WINDOW_DAYS = 60;

function userForAthlete(map, athleteId) {
  if (!map) return null;
  return map[athleteId] || map[Number(athleteId)] || map[String(athleteId)] || null;
}

function workoutYmd(w) {
  return String(w?.scheduled_date || "").slice(0, 10);
}

function adminClient() {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return { error: "Missing config" };
  return { supabase: createClient(supabaseUrl, serviceKey) };
}

function cronDate(req) {
  const asOf = typeof req.query?.as_of === "string" ? req.query.as_of.trim() : "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return asOf;
  return colombiaTodayYmd();
}

function isDryRun(req) {
  const v = req.query?.dry;
  return v === "1" || v === "true";
}

function requireCron(req, res) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = String(req.headers.authorization ?? "");
  const bearerMatch = authHeader.match(/^Bearer\s(.*)$/i);
  const receivedToken = bearerMatch ? bearerMatch[1] : "";
  // TEMP: diagnostic 401 — lengths and whitespace only; never log the values.
  console.warn("[cron-auth]", {
    receivedTokenLen: receivedToken.length,
    envLen: cronSecret == null ? 0 : String(cronSecret).length,
    envConfigured: Boolean(cronSecret),
    receivedHasOuterWs: receivedToken !== receivedToken.trim(),
    envHasOuterWs: cronSecret == null ? false : String(cronSecret) !== String(cronSecret).trim(),
    headerStartsWithBearer: /^Bearer\s/i.test(authHeader),
  });
  if (!cronSecret) {
    jsonError(res, 500, "CRON_SECRET no configurada");
    return false;
  }
  if (req.headers.authorization !== `Bearer ${cronSecret}`) {
    jsonError(res, 401, "Unauthorized");
    return false;
  }
  return true;
}

function uniqueIds(values, limit = 80) {
  const ids = [...new Set((values || []).filter((v) => v != null && v !== "").map(String))];
  return ids.slice(0, limit);
}

function cronRuntimeDebug() {
  return {
    serverNowIso: new Date().toISOString(),
    vercelEnv: process.env.VERCEL_ENV || null,
    gitSha: process.env.VERCEL_GIT_COMMIT_SHA || null,
    deploymentId: process.env.VERCEL_DEPLOYMENT_ID || null,
  };
}

function writeJson(res, status, payload) {
  const json = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-RAF-Cron", String(payload?.debug?.handler || "cron"));
  res.end(json);
}

function remindDryBody({
  ok = true,
  date = null,
  workoutsToday = 0,
  streak = 0,
  reminded = 0,
  sent = 0,
  devices = 0,
  preview = [],
  debug = {},
}) {
  return {
    ok,
    dry: true,
    date,
    workoutsToday,
    streak,
    reminded,
    sent,
    devices,
    preview,
    debug: {
      handler: "remind",
      ...cronRuntimeDebug(),
      ...debug,
    },
  };
}

async function deliverOrDry({ dry, targets, toUserId, kind, title, body, pushData }) {
  if (dry) {
    return { delivered: targets.length ? 1 : 0, devices: targets.length, dry: true };
  }
  return sendToAllDevices({ targets, toUserId, kind, title, body, pushData });
}

async function handleDailyReminders(req, res) {
  const dry = isDryRun(req);
  const today = cronDate(req);
  const windowFrom = addDaysYmd(today, -STREAK_WINDOW_DAYS);
  const silentErrors = [];
  const query = {
    action: req.query?.action ?? null,
    dry: req.query?.dry ?? null,
    as_of: req.query?.as_of ?? null,
  };

  const finishDry = (fields) => {
    return writeJson(res, 200, remindDryBody({
      date: today,
      ...fields,
      debug: {
        query,
        cotDate: today,
        windowFrom,
        ...fields.debug,
        silentErrors,
      },
    }));
  };

  try {
    const { supabase, error: cfgError } = adminClient();
    if (!supabase) {
      if (dry) {
        silentErrors.push(cfgError || "Missing config");
        return finishDry({ ok: false, debug: { windowRowCount: 0, athleteIds: [], coachIds: [] } });
      }
      return res.status(500).json({ error: cfgError });
    }

    console.log("[remind] date:", today, dry ? "(dry)" : "");

    let windowRows;
    try {
      windowRows = await fetchWorkoutsInRange(supabase, {
        from: windowFrom,
        to: today,
        columns: "id,title,type,total_km,duration_min,athlete_id,scheduled_date,done",
      });
    } catch (e) {
      const msg = e?.message || String(e);
      console.error("[remind] workouts:", msg);
      if (dry) {
        silentErrors.push(`workouts: ${msg}`);
        return finishDry({ ok: false, debug: { windowRowCount: 0, athleteIds: [], coachIds: [] } });
      }
      return res.status(500).json({ error: "No se pudieron leer los workouts" });
    }

    const todayUndone = windowRows.filter((w) => workoutYmd(w) === today && !w.done);
    const streakByAthleteId = streaksByAthlete(windowRows, today);
    const { streakAthleteIds, genericWorkouts } = planDailyPushes(todayUndone, streakByAthleteId);
    const streakIds = [...streakAthleteIds];
    const athleteIds = [...new Set([...streakIds, ...genericWorkouts.map((w) => w.athlete_id).filter(Boolean)])];

    const debugBase = {
      windowRowCount: windowRows.length,
      streakCandidateCount: streakIds.length,
      genericWorkoutCount: genericWorkouts.length,
      athleteIds: uniqueIds(athleteIds),
      coachIds: [],
    };

    if (!athleteIds.length) {
      if (dry) return finishDry({ workoutsToday: todayUndone.length, debug: debugBase });
      return res.status(200).json({
        ok: true,
        sent: 0,
        date: today,
        dry: false,
        streak: 0,
        reminded: 0,
        workoutsToday: todayUndone.length,
      });
    }

    let users = {};
    let coaches = {};
    try {
      const loaded = await loadAthleteUserMap(supabase, athleteIds);
      users = loaded.users || {};
      coaches = loaded.coaches || {};
    } catch (e) {
      const msg = e?.message || String(e);
      console.error("[remind] athletes:", msg);
      if (dry) {
        silentErrors.push(`athletes: ${msg}`);
        return finishDry({ ok: false, workoutsToday: todayUndone.length, debug: debugBase });
      }
      return res.status(500).json({ error: "No se pudieron leer los atletas" });
    }

    const userIds = Object.values(users).filter(Boolean);
    debugBase.coachIds = uniqueIds([...debugBase.coachIds, ...Object.values(coaches)]);

    let targetsFor = () => [];
    try {
      const loadedTargets = await loadPushTargetsByUser(supabase, userIds);
      targetsFor = loadedTargets.targetsFor;
    } catch (e) {
      const msg = e?.message || String(e);
      console.warn("[remind] tokens:", msg);
      silentErrors.push(`tokens: ${msg}`);
      if (!dry) throw e;
    }

    let alreadyStreak = new Set();
    try {
      alreadyStreak = await sentKindUserIds(supabase, {
        kind: STREAK_KIND,
        userIds,
        sinceIso: colombiaMidnightIso(today),
      });
    } catch (e) {
      const msg = e?.message || String(e);
      console.warn("[remind] dedup streak:", msg);
      silentErrors.push(`dedup: ${msg}`);
    }

    let streakSent = 0;
    let remindSent = 0;
    let devices = 0;
    const dryLog = [];
    let skippedNoUser = 0;
    let skippedNoToken = 0;
    let skippedAlreadySent = 0;

    for (const athleteId of streakAthleteIds) {
      const userId = userForAthlete(users, athleteId);
      if (!userId) {
        skippedNoUser += 1;
        continue;
      }
      if (alreadyStreak.has(userId)) {
        skippedAlreadySent += 1;
        continue;
      }
      const targets = targetsFor(userId);
      if (!targets.length) {
        skippedNoToken += 1;
        if (dry) {
          const { x, y } = streakByAthleteId[athleteId] || streakByAthleteId[String(athleteId)] || {};
          const copy = streakRiskCopy(x, y);
          dryLog.push({ kind: STREAK_KIND, skipped: "no_token", athleteId, x, y, title: copy.title, body: copy.body });
        }
        continue;
      }
      const { x, y } = streakByAthleteId[athleteId] || streakByAthleteId[String(athleteId)] || {};
      const { title, body } = streakRiskCopy(x, y);
      const outcome = await deliverOrDry({
        dry,
        targets,
        toUserId: userId,
        kind: STREAK_KIND,
        title,
        body,
        pushData: { type: REMIND_KIND },
      });
      devices += outcome.delivered;
      if (outcome.delivered > 0) {
        streakSent += 1;
        dryLog.push({ kind: STREAK_KIND, userId, athleteId, x, y, title, body });
        console.log(`[remind] streak ${userId}: ${body}`);
      }
    }

    for (const w of genericWorkouts) {
      const userId = userForAthlete(users, w.athlete_id);
      if (!userId) {
        skippedNoUser += 1;
        continue;
      }
      const targets = targetsFor(userId);
      const kmText = w.total_km ? ` · ${w.total_km}km` : "";
      const minText = w.duration_min ? ` · ${w.duration_min}min` : "";
      const body = `${w.title || w.type || "Entrenamiento"}${kmText}${minText}`;
      if (!targets.length) {
        skippedNoToken += 1;
        if (dry) dryLog.push({ kind: REMIND_KIND, skipped: "no_token", athleteId: w.athlete_id, workoutId: w.id, body });
        continue;
      }
      const outcome = await deliverOrDry({
        dry,
        targets,
        toUserId: userId,
        kind: REMIND_KIND,
        title: "🏃 Tienes un entreno hoy",
        body,
        pushData: { type: REMIND_KIND, workout_id: w.id },
      });
      devices += outcome.delivered;
      if (outcome.delivered > 0) {
        remindSent += 1;
        dryLog.push({ kind: REMIND_KIND, userId, athleteId: w.athlete_id, workoutId: w.id, body });
        console.log(`[remind] ✓ ${userId} (${outcome.delivered}/${outcome.devices} disp.): ${body}`);
      }
    }

    const counts = {
      workoutsToday: todayUndone.length,
      streak: streakSent,
      reminded: remindSent,
      sent: streakSent + remindSent,
      devices,
      preview: dry ? dryLog : undefined,
      debug: {
        ...debugBase,
        skippedNoUser,
        skippedNoToken,
        skippedAlreadySent,
      },
    };

    if (dry) return finishDry(counts);
    return res.status(200).json({
      ok: true,
      date: today,
      dry: false,
      workoutsToday: counts.workoutsToday,
      streak: counts.streak,
      reminded: counts.reminded,
      sent: counts.sent,
      devices: counts.devices,
    });
  } catch (e) {
    const msg = e?.message || String(e);
    console.error("[remind] uncaught:", msg);
    if (dry) {
      silentErrors.push(`uncaught: ${msg}`);
      return finishDry({ ok: false, debug: { windowRowCount: 0, athleteIds: [], coachIds: [] } });
    }
    return res.status(500).json({ error: "Error interno del cron de remind" });
  }
}

async function handleWeeklySummary(req, res) {
  // Cron: domingo 23:00 UTC = 18:00 COT. Resume la semana que cierra hoy y
  // anticipa la siguiente; va dos horas antes del aviso de "mañana" (01:00 UTC).
  const { supabase, error: cfgError } = adminClient();
  if (!supabase) return res.status(500).json({ error: cfgError });

  const today = cronDate(req);
  const dry = isDryRun(req);
  const range = summaryWeekRanges(today);
  console.log("[weekly] date:", today, range.closedFrom, "→", range.closedTo, dry ? "(dry)" : "");

  let rows;
  try {
    rows = await fetchWorkoutsInRange(supabase, {
      from: addDaysYmd(range.closedTo, -27) < range.prevFrom ? addDaysYmd(range.closedTo, -27) : range.prevFrom,
      to: range.nextTo,
      columns: "athlete_id,scheduled_date,done,total_km,actual_distance_km,manual_distance_km,structure,title,type",
    });
  } catch (e) {
    console.error("[weekly] workouts:", e.message);
    return res.status(500).json({ error: "No se pudieron leer los workouts" });
  }

  const byAthlete = new Map();
  for (const w of rows) {
    if (w?.athlete_id == null) continue;
    const key = String(w.athlete_id);
    if (!byAthlete.has(key)) byAthlete.set(key, []);
    byAthlete.get(key).push(w);
  }

  const summaries = [];
  for (const [athleteId, athleteRows] of byAthlete) {
    const closedRows = rowsInRange(athleteRows, range.closedFrom, range.closedTo);
    if (!closedRows.length) continue;
    const prevRows = rowsInRange(athleteRows, range.prevFrom, range.prevTo);
    const next = nextWeekPreview(rowsInRange(athleteRows, range.nextFrom, range.nextTo));
    summaries.push({ athleteId, summary: athleteWeekSummary(closedRows, prevRows), next });
  }

  let coachSummary = null;
  try {
    coachSummary = await sendCoachWeeklySummaries(supabase, { rows, closedTo: range.closedTo, dry });
  } catch (e) {
    coachSummary = { error: String(e?.message || e) };
  }

  if (!summaries.length) {
    return res.status(200).json({ ok: true, sent: 0, date: today, dry, range, coachSummary });
  }

  // Atletas con reloj conectado: si la semana llegó en cero, el motivo más
  // probable es la sincronización (intervals.icu inactivo), no que no corrió.
  let watchIds = new Set();
  try {
    const { data: wc } = await supabase
      .from("device_connections")
      .select("athlete_id")
      .eq("provider", "intervals_icu")
      .eq("status", "active")
      .in("athlete_id", summaries.map((s) => s.athleteId));
    watchIds = new Set((wc || []).map((c) => String(c.athlete_id)));
  } catch (e) {
    console.warn("[weekly] conexiones:", e.message);
  }

  let users = {};
  try {
    const loaded = await loadAthleteUserMap(supabase, summaries.map((s) => s.athleteId));
    users = loaded.users || {};
  } catch (e) {
    console.error("[weekly] athletes:", e.message);
    return res.status(500).json({ error: "No se pudieron leer los atletas" });
  }
  const userIds = Object.values(users).filter(Boolean);
  const { targetsFor } = await loadPushTargetsByUser(supabase, userIds);

  let already = new Set();
  try {
    already = await sentKindUserIds(supabase, {
      kind: WEEKLY_KIND,
      userIds,
      sinceIso: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
    });
  } catch (e) {
    console.warn("[weekly] dedup:", e.message);
  }

  let sent = 0;
  let devices = 0;
  const dryLog = [];

  for (const { athleteId, summary, next } of summaries) {
    const userId = userForAthlete(users, athleteId);
    if (!userId || already.has(userId)) continue;
    const targets = targetsFor(userId);
    if (!targets.length) continue;
    const copy = weeklySummaryCopy(summary);
    const title = copy.title;
    const zeroWithWatch = watchIds.has(String(athleteId)) && summary.total > 0 && !summary.done && !(Number(summary.km) > 0);
    const body = zeroWithWatch
      ? `0/${summary.total} entrenos: no nos llegó ningún dato de tu reloj. Si sí corriste, entra a intervals.icu: tu cuenta puede estar inactiva.`
      : `${copy.body} ${nextWeekSentence(next)}`;
    const outcome = await deliverOrDry({
      dry,
      targets,
      toUserId: userId,
      kind: WEEKLY_KIND,
      title,
      body,
      pushData: { type: REMIND_KIND },
    });
    devices += outcome.delivered;
    if (outcome.delivered > 0) {
      sent += 1;
      dryLog.push({ kind: WEEKLY_KIND, userId, athleteId, summary, next, title, body });
      console.log(`[weekly] ${userId}: ${body}`);
    }
  }

  return res.status(200).json({
    ok: true,
    date: today,
    dry,
    range,
    candidates: summaries.length,
    sent,
    devices,
    coachSummary,
    ...(dry ? { preview: dryLog } : {}),
  });
}

/** Domingo: cumplimiento de las últimas 4 semanas, un push por coach. */
async function sendCoachWeeklySummaries(supabase, { rows, closedTo, dry }) {
  const fromYmd = addDaysYmd(closedTo, -27);
  const list = athleteAdherence(rows, { fromYmd, toYmd: closedTo });
  if (!list.length) return { coaches: 0, sent: 0 };
  const { data: aRows, error } = await supabase
    .from("athletes")
    .select("id,name,coach_id")
    .in("id", list.map((r) => r.athleteId));
  if (error) throw error;
  const info = new Map((aRows || []).map((a) => [String(a.id), a]));
  const byCoach = new Map();
  for (const r of list) {
    const coachId = info.get(r.athleteId)?.coach_id;
    if (!coachId) continue;
    if (!byCoach.has(coachId)) byCoach.set(coachId, []);
    byCoach.get(coachId).push(r);
  }
  const coachIds = [...byCoach.keys()];
  const already = await sentKindUserIds(supabase, {
    kind: COACH_WEEKLY_KIND,
    userIds: coachIds,
    sinceIso: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
  });
  const { targetsFor } = await loadPushTargetsByUser(supabase, coachIds);
  const names = new Map([...info].map(([id, a]) => [id, a.name]));
  let sent = 0;
  const preview = [];
  for (const [coachId, coachList] of byCoach) {
    if (already.has(coachId)) continue;
    const copy = coachWeeklyCopy(coachList, names);
    if (!copy) continue;
    const targets = targetsFor(coachId);
    if (!targets.length) continue;
    const out = await deliverOrDry({
      dry, targets, toUserId: coachId, kind: COACH_WEEKLY_KIND,
      title: copy.title, body: copy.body, pushData: { type: COACH_WEEKLY_TYPE },
    });
    if (out.delivered > 0) {
      sent += 1;
      preview.push({ coachId, ...copy });
    }
  }
  return { coaches: byCoach.size, sent, ...(dry ? { preview } : {}) };
}

async function handleWatchSyncBackfill(req, res) {
  const dry = isDryRun(req);
  const today = cronDate(req);
  const query = {
    action: req.query?.action ?? null,
    dry: req.query?.dry ?? null,
    as_of: req.query?.as_of ?? null,
  };

  try {
    const { supabase, error: cfgError } = adminClient();
    if (!supabase) {
      return writeJson(res, dry ? 200 : 500, {
        ok: false,
        dry,
        date: today,
        error: cfgError || "Missing config",
        debug: { handler: "watch-sync", ...cronRuntimeDebug(), query },
      });
    }
    let revokeRetry = null;
    try {
      revokeRetry = await retryPendingRevocations({ supabase, dry });
    } catch (revokeErr) {
      console.error("[watch-sync] revoke", revokeErr?.message || revokeErr);
      revokeRetry = { ok: false, error: "revoke_retry_failed" };
    }
    const result = await runWatchSyncBackfill({ supabase, todayYmd: today, dry });
    let keepalive;
    try {
      keepalive = await runIcuKeepalive({ supabase, dry });
    } catch (e) {
      keepalive = { error: String(e?.message || e) };
    }
    return writeJson(res, 200, {
      ...result,
      keepalive,
      revokeRetry,
      debug: {
        handler: "watch-sync",
        ...cronRuntimeDebug(),
        query,
        cotDate: today,
        silentErrors: result.silentErrors,
      },
    });
  } catch (e) {
    console.error("[watch-sync]", e);
    if (dry) {
      return writeJson(res, 200, {
        ok: false,
        dry: true,
        date: today,
        error: String(e?.message || e),
        debug: { handler: "watch-sync", ...cronRuntimeDebug(), query },
      });
    }
    return res.status(500).json({ error: "Error interno del cron de watch-sync" });
  }
}

/**
 * 20:00 Colombia: "🌙 Mañana: …" para las sesiones que piden preparación
 * (series, tempo, largo, carrera). Un aviso por atleta (la primera sesión de
 * mañana que aplique); dedup por push_deliveries del día. ?dry=1 no envía.
 */
/** Víspera de carrera: ritmo y tiempo objetivo según el último VDOT. */
async function sendRaceEve(supabase, { tomorrow, today, dry }) {
  const { data: races, error } = await supabase
    .from("races").select("athlete_id,name,date,distance,priority").eq("date", tomorrow);
  if (error) throw error;
  const athleteIds = new Set((races || []).map((r) => String(r.athlete_id)));
  if (!athleteIds.size) return { sent: 0, athleteIds };
  const ids = [...athleteIds];
  const { users = {} } = await loadAthleteUserMap(supabase, ids);
  const { data: evals } = await supabase
    .from("athlete_evaluations").select("athlete_id,vdot,created_at").in("athlete_id", ids)
    .order("created_at", { ascending: false });
  const vdotOf = new Map();
  for (const e of evals || []) if (!vdotOf.has(String(e.athlete_id)) && Number(e.vdot) > 0) vdotOf.set(String(e.athlete_id), Number(e.vdot));
  const userIds = Object.values(users).filter(Boolean);
  const { targetsFor } = await loadPushTargetsByUser(supabase, userIds);
  const already = await sentKindUserIds(supabase, { kind: RACE_EVE_KIND, userIds, sinceIso: colombiaMidnightIso(today) });
  let sent = 0;
  for (const r of races) {
    const userId = userForAthlete(users, r.athlete_id);
    if (!userId || already.has(userId)) continue;
    const targets = targetsFor(userId);
    if (!targets.length) continue;
    const copy = raceEveCopy({ race: r, vdot: vdotOf.get(String(r.athlete_id)) });
    const out = await deliverOrDry({
      dry, targets, toUserId: userId, kind: RACE_EVE_KIND,
      title: copy.title, body: copy.body, pushData: { type: REMIND_KIND },
    });
    if (out.delivered > 0) { sent += 1; already.add(userId); }
  }
  return { sent, athleteIds };
}

/** Recordatorio de cuota al atleta (cobro del coach). Tabla opcional: si no existe, no hace nada. */
const PAYMENT_KIND = "payment_reminder";
async function sendPaymentReminders(supabase, { today, dry }) {
  const { data: bills, error } = await supabase
    .from("athlete_billing").select("athlete_id,amount,currency,due_day,remind_days,active,since_period").eq("active", true);
  if (error || !bills?.length) return { sent: 0 };
  const ids = bills.map((b) => String(b.athlete_id));
  const since = addDaysYmd(today, -100);
  const { data: pays } = await supabase.from("athlete_payments").select("athlete_id,payment_date,status").in("athlete_id", ids).gte("payment_date", since);
  const paysBy = new Map();
  for (const p of pays || []) {
    const k = String(p.athlete_id);
    if (!paysBy.has(k)) paysBy.set(k, []);
    paysBy.get(k).push(p);
  }
  const due = [];
  for (const b of bills) {
    const st = billingStatus(b, paysBy.get(String(b.athlete_id)) || [], today);
    if (shouldPushToday(st, b)) due.push({ b, copy: athleteReminder(st, b) });
  }
  if (!due.length) return { sent: 0 };
  const { users = {} } = await loadAthleteUserMap(supabase, due.map((d) => String(d.b.athlete_id)));
  const userIds = Object.values(users).filter(Boolean);
  const { targetsFor } = await loadPushTargetsByUser(supabase, userIds);
  const already = await sentKindUserIds(supabase, { kind: PAYMENT_KIND, userIds, sinceIso: colombiaMidnightIso(today) });
  let sent = 0;
  for (const { b, copy } of due) {
    const userId = userForAthlete(users, b.athlete_id);
    if (!userId || already.has(userId) || !copy) continue;
    const targets = targetsFor(userId);
    if (!targets.length) continue;
    const out = await deliverOrDry({ dry, targets, toUserId: userId, kind: PAYMENT_KIND, title: copy.title, body: copy.body, pushData: { type: PAYMENT_KIND } });
    if (out.delivered > 0) { sent += 1; already.add(userId); }
  }
  return { sent };
}

async function handleTomorrowPreview(req, res) {
  const dry = isDryRun(req);
  const today = cronDate(req);
  const tomorrow = addDaysYmd(today, 1);
  try {
    const { supabase, error: cfgError } = adminClient();
    if (!supabase) return res.status(500).json({ error: cfgError });

    // Víspera de carrera: va en lugar del aviso de "mañana" de ese atleta.
    let raceEve = { sent: 0, athleteIds: new Set() };
    try {
      raceEve = await sendRaceEve(supabase, { tomorrow, today, dry });
    } catch (e) {
      console.warn("[race-eve]", e?.message || e);
    }

    // Cuotas: aviso antes del vencimiento (best effort, no frena el resto).
    let payments = { sent: 0 };
    try {
      payments = await sendPaymentReminders(supabase, { today, dry });
    } catch (e) {
      console.warn("[payments]", e?.message || e);
    }

    const rows = await fetchWorkoutsInRange(supabase, {
      from: tomorrow,
      to: tomorrow,
      columns: "id,title,type,total_km,duration_min,athlete_id,scheduled_date,done,structure",
    });
    const firstByAthlete = new Map();
    for (const w of rows) {
      if (raceEve.athleteIds.has(String(w.athlete_id))) continue;
      if (w.done || !PREVIEW_TYPES.has(String(w.type || "")) || firstByAthlete.has(w.athlete_id)) continue;
      firstByAthlete.set(w.athlete_id, w);
    }
    const athleteIds = [...firstByAthlete.keys()];
    if (!athleteIds.length) return res.status(200).json({ ok: true, dry, date: today, tomorrow, candidates: 0, sent: 0, raceEve: raceEve.sent, payments: payments.sent });

    const { users = {} } = await loadAthleteUserMap(supabase, athleteIds);
    const userIds = Object.values(users).filter(Boolean);
    const { targetsFor } = await loadPushTargetsByUser(supabase, userIds);
    let already = new Set();
    try {
      already = await sentKindUserIds(supabase, { kind: TOMORROW_KIND, userIds, sinceIso: colombiaMidnightIso(today) });
    } catch (e) {
      console.warn("[tomorrow] dedup:", e?.message || e);
    }

    let sent = 0;
    const preview = [];
    for (const [athleteId, w] of firstByAthlete) {
      const userId = userForAthlete(users, athleteId);
      if (!userId || already.has(userId)) continue;
      const copy = tomorrowPreviewCopy(w);
      if (!copy) continue;
      const targets = targetsFor(userId);
      if (!targets.length) { if (dry) preview.push({ athleteId, skipped: "no_token", ...copy }); continue; }
      const outcome = await deliverOrDry({
        dry, targets, toUserId: userId, kind: TOMORROW_KIND,
        title: copy.title, body: copy.body,
        pushData: { type: REMIND_KIND, workout_id: w.id },
      });
      if (outcome.delivered > 0) {
        sent += 1;
        if (dry) preview.push({ athleteId, workoutId: w.id, ...copy });
      }
    }
    console.log(`[tomorrow] ${tomorrow}: candidatos=${athleteIds.length} enviados=${sent}${dry ? " (dry)" : ""}`);
    return res.status(200).json({ ok: true, dry, date: today, tomorrow, candidates: athleteIds.length, sent, raceEve: raceEve.sent, payments: payments.sent, preview: dry ? preview : undefined });
  } catch (e) {
    console.error("[tomorrow] uncaught:", e?.message || e);
    return res.status(500).json({ error: "Error interno del cron de mañana" });
  }
}

/** Domingo 3 a. m.: copia de seguridad al bucket privado "backups". */
async function handleBackup(req, res) {
  const { supabase, error: cfgError } = adminClient();
  if (!supabase) return res.status(500).json({ error: cfgError });
  const result = await runBackup({ supabase, todayYmd: cronDate(req), dry: isDryRun(req) });
  return res.status(result.ok ? 200 : 500).json(result);
}

/** 10 a. m.: ¿algún cron falló o no corrió? Si sí, correo al dueño. */
async function handleHealth(req, res) {
  const { supabase, error: cfgError } = adminClient();
  if (!supabase) return res.status(500).json({ error: cfgError });
  const nowMs = Date.now();
  const since = new Date(nowMs - 10 * 86400000).toISOString();
  const { data: runs, error } = await supabase
    .from("cron_runs").select("job,started_at,ok,status,error").gte("started_at", since);
  if (error) return res.status(500).json({ error: error.message });
  const { data: first } = await supabase
    .from("cron_runs").select("started_at").order("started_at", { ascending: true }).limit(1);
  const trackingSinceMs = first?.[0] ? Date.parse(first[0].started_at) : null;
  const problems = cronHealthProblems(runs || [], { nowMs, trackingSinceMs });
  if (!problems.length || isDryRun(req)) return res.status(200).json({ ok: true, problems });
  const to = await opsAlertEmail(supabase);
  if (!to) return res.status(500).json({ error: "Sin destinatario para el aviso", problems });
  const mail = healthEmail(problems);
  const sent = await sendEmailViaResend({ to, subject: mail.subject, html: mail.html });
  return res.status(sent.ok ? 200 : 500).json({ ok: sent.ok, problems, emailed: sent.ok });
}

/** Día 1, 9 a. m.: resumen del mes anterior (atletas y coaches). */
async function handleMonthlySummary(req, res) {
  const { supabase, error: cfgError } = adminClient();
  if (!supabase) return res.status(500).json({ error: cfgError });
  const result = await runMonthlySummary({ supabase, todayYmd: cronDate(req), dry: isDryRun(req) });
  return res.status(200).json({ ok: true, ...result });
}

const CRON_ACTIONS = {
  remind: handleDailyReminders,
  "weekly-summary": handleWeeklySummary,
  "tomorrow-preview": handleTomorrowPreview,
  "watch-sync": handleWatchSyncBackfill,
  backup: handleBackup,
  health: handleHealth,
  "monthly-summary": handleMonthlySummary,
};

/**
 * Corre un cron y deja su fila en cron_runs antes de responder (en Vercel,
 * lo que corre después de enviar la respuesta puede no terminar).
 */
export async function runCron(job, fn, req, res) {
  const startedAt = Date.now();
  if (!isDryRun(req)) {
    const origEnd = res.end.bind(res);
    let recorded = false;
    res.end = (...args) => {
      if (recorded) return origEnd(...args);
      recorded = true;
      const { supabase } = adminClient();
      const status = res.statusCode;
      const done = supabase
        ? recordCronRun(supabase, { job, startedAt, ok: status < 400, status })
        : Promise.resolve();
      done.finally(() => origEnd(...args));
      return res;
    };
  }
  try {
    return await fn(req, res);
  } catch (e) {
    console.error(`[cron ${job}]`, e);
    if (!res.headersSent) return res.status(500).json({ error: String(e?.message || e) });
  }
}

export default async function handler(req, res) {
  const cronFn = req.method === "GET" ? CRON_ACTIONS[req.query.action] : null;
  if (cronFn) {
    if (!requireCron(req, res)) return;
    return runCron(req.query.action, cronFn, req, res);
  }

  if (req.method !== "POST") return res.status(405).end();

  const { to_user_id, title, body, data: pushData } = req.body || {};
  if (!to_user_id) return res.status(400).json({ error: "Falta to_user_id" });

  // try/catch exterior: excepciones ANTES del loop de FCM (areRelated/sbGet,
  // pushTargets, etc.) antes salían como 500 de Vercel sin fila en
  // push_deliveries. sendToAllDevices no relanza fallos por token; su camino
  // feliz y su log por dispositivo no se tocan.
  let fromUserId = null;
  let kind = pushData && pushData.type ? String(pushData.type) : null;
  try {
    const user = await requireUser(req);
    if (!user) return jsonError(res, 401, "No autenticado");
    fromUserId = user.id;

    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) return res.status(500).json({ error: "FIREBASE_SERVICE_ACCOUNT no configurada" });

    if (!(await areRelated(user.id, to_user_id))) {
      return jsonError(res, 403, "Sin relación con el destinatario");
    }
    const targets = await pushTargets(to_user_id);
    if (!targets.length) {
      await logDelivery({ fromUserId: user.id, toUserId: to_user_id, kind, title, status: "no_token" });
      return res.status(200).json({ ok: true, sent: false, reason: "sin token" });
    }

    const outcome = await sendToAllDevices({
      targets,
      toUserId: to_user_id,
      fromUserId: user.id,
      kind,
      title,
      body,
      pushData,
    });

    if (outcome.delivered > 0) {
      return res.status(200).json({
        ok: true,
        sent: true,
        devices: outcome.devices,
        delivered: outcome.delivered,
      });
    }
    if (outcome.dead >= outcome.devices) {
      return res.status(200).json({ ok: true, sent: false, reason: "token caducado", code: outcome.lastCode });
    }
    console.error("send-push:", outcome.lastError);
    const status = outcome.lastError?.data ? 502 : 500;
    return res.status(status).json({
      error: outcome.lastError?.message || "Error enviando push",
      code: outcome.lastCode,
      devices: outcome.devices,
    });
  } catch (e) {
    const reason = String(e?.message || e).slice(0, 300);
    console.error("[send-push] excepción no capturada:", reason);
    await logDelivery({
      fromUserId,
      toUserId: to_user_id,
      kind,
      title,
      status: "error",
      reason: reason || "excepción en /api/send-push",
    });
    return res.status(500).json({ error: "Error interno enviando push" });
  }
}
