/**
 * Operación: registro de crons, revisión diaria y copia de seguridad semanal.
 *
 *  - recordCronRun: una fila en cron_runs por ejecución (best effort: si la
 *    tabla no existe o falla, el cron sigue igual).
 *  - cronHealthProblems (puro): qué cron falló o lleva demasiado sin correr.
 *  - runBackup: exporta las tablas del negocio a un JSON gzip en el bucket
 *    privado "backups" y deja las últimas 8 copias.
 */
import { gzipSync } from "node:zlib";
import { Buffer } from "node:buffer";
import process from "node:process";

/** Cada cron y cada cuánto debería correr (horas, con holgura). */
export const CRON_EXPECTATIONS = [
  { job: "remind", label: "Recordatorio diario (7 a. m.)", maxAgeHours: 26 },
  { job: "watch-sync", label: "Sincronización del reloj (8 a. m.)", maxAgeHours: 26 },
  { job: "tomorrow-preview", label: "Aviso de mañana (8 p. m.)", maxAgeHours: 26 },
  { job: "weekly-summary", label: "Resumen del domingo", maxAgeHours: 8 * 24 },
  { job: "backup", label: "Copia de seguridad semanal", maxAgeHours: 8 * 24 },
  { job: "monthly-summary", label: "Resumen mensual (día 1)", maxAgeHours: 32 * 24 },
];

export async function recordCronRun(supabase, { job, startedAt, ok, status = null, error = null }) {
  try {
    await supabase.from("cron_runs").insert({
      job,
      started_at: new Date(startedAt).toISOString(),
      finished_at: new Date().toISOString(),
      ok,
      status,
      error: error ? String(error).slice(0, 500) : null,
    });
  } catch (e) {
    console.warn("[cron_runs]", e?.message || e);
  }
}

/**
 * @param {Array<{job, started_at, ok, error}>} runs últimas ejecuciones (cualquier orden)
 * @param {{nowMs: number, trackingSinceMs: number|null}} opts trackingSince = fila más vieja
 *   de cron_runs: un cron que nunca corrió solo es problema si ya pasó su plazo desde entonces.
 * @returns {Array<{job, label, kind: "failed"|"missing", detail}>}
 */
export function cronHealthProblems(runs, { nowMs, trackingSinceMs = null }) {
  const latest = new Map();
  for (const r of runs || []) {
    const prev = latest.get(r.job);
    if (!prev || Date.parse(r.started_at) > Date.parse(prev.started_at)) latest.set(r.job, r);
  }
  const out = [];
  for (const exp of CRON_EXPECTATIONS) {
    const maxMs = exp.maxAgeHours * 3600000;
    const last = latest.get(exp.job);
    if (!last) {
      if (trackingSinceMs != null && nowMs - trackingSinceMs > maxMs) {
        out.push({ ...exp, kind: "missing", detail: "No ha corrido ni una vez." });
      }
      continue;
    }
    const age = nowMs - Date.parse(last.started_at);
    if (age > maxMs) {
      out.push({ ...exp, kind: "missing", detail: `Última ejecución hace ${Math.round(age / 3600000)} h.` });
    } else if (last.ok === false) {
      out.push({ ...exp, kind: "failed", detail: `Falló${last.status ? ` (HTTP ${last.status})` : ""}${last.error ? `: ${last.error}` : "."}` });
    }
  }
  return out;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function healthEmail(problems) {
  const items = problems.map((p) => `<li><b>${esc(p.label)}</b> — ${esc(p.detail)}</li>`).join("");
  return {
    subject: `⚠️ RunningApexFlow: ${problems.length === 1 ? "un proceso automático" : `${problems.length} procesos automáticos`} con problemas`,
    html: `<p>La revisión diaria encontró esto:</p><ul>${items}</ul>`
      + `<p>Los detalles están en los logs de Vercel (función <code>api/send-push</code>). `
      + `Si el problema sigue mañana, vuelve a llegar este correo.</p>`,
  };
}

/** Tablas del negocio. Las de log y tokens de dispositivo no van. */
export const BACKUP_TABLES = [
  "profiles", "coach_profiles", "coaches", "coach_staff", "staff_athletes", "coach_requests", "invitations",
  "athletes", "athlete_evaluations", "races", "workouts", "workout_library", "library_folders", "training_plans",
  "plan_drafts", "plan_marketplace", "plan_purchases", "subscription_payments", "athlete_payments", "promo_codes",
  "messages", "challenges", "challenge_participants", "achievements", "athlete_achievements", "device_connections",
];
/** Columnas secretas que nunca se copian. */
const SECRET_COLUMNS = new Set(["api_key", "access_token", "refresh_token", "fcm_token"]);
export const BACKUP_BUCKET = "backups";
export const BACKUP_KEEP = 8;

export function stripSecrets(rows) {
  return (rows || []).map((r) => {
    const o = {};
    for (const [k, v] of Object.entries(r)) if (!SECRET_COLUMNS.has(k)) o[k] = v;
    return o;
  });
}

async function fetchAll(supabase, table) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select("*").range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function runBackup({ supabase, todayYmd, dry = false }) {
  const tables = {};
  const counts = {};
  const skipped = {};
  for (const t of BACKUP_TABLES) {
    try {
      tables[t] = stripSecrets(await fetchAll(supabase, t));
      counts[t] = tables[t].length;
    } catch (e) {
      skipped[t] = String(e?.message || e);
    }
  }
  const payload = { created_at: new Date().toISOString(), counts, tables };
  const gz = gzipSync(Buffer.from(JSON.stringify(payload)));
  const path = `backup-${todayYmd}.json.gz`;
  if (dry) return { ok: true, dry, path, bytes: gz.length, counts, skipped };

  const { error: upErr } = await supabase.storage
    .from(BACKUP_BUCKET)
    .upload(path, gz, { contentType: "application/gzip", upsert: true });
  if (upErr) throw new Error(`upload: ${upErr.message}`);

  const { data: list } = await supabase.storage.from(BACKUP_BUCKET).list("", { limit: 100, sortBy: { column: "name", order: "desc" } });
  const old = (list || []).map((f) => f.name).filter((n) => /^backup-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(n)).sort().reverse().slice(BACKUP_KEEP);
  if (old.length) await supabase.storage.from(BACKUP_BUCKET).remove(old);
  return { ok: Object.keys(skipped).length === 0, path, bytes: gz.length, counts, skipped, removed: old };
}

/**
 * Destinatario del aviso: OPS_ALERT_EMAIL o, si no está, el correo del coach
 * con más atletas (el dueño). El repo es público: ningún correo va en el código.
 */
export async function opsAlertEmail(supabase) {
  if (process.env.OPS_ALERT_EMAIL) return process.env.OPS_ALERT_EMAIL;
  const { data } = await supabase.from("athletes").select("coach_id").not("coach_id", "is", null);
  const counts = new Map();
  for (const a of data || []) counts.set(a.coach_id, (counts.get(a.coach_id) || 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!top) return null;
  const { data: u } = await supabase.auth.admin.getUserById(top);
  return u?.user?.email || null;
}
