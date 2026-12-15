/**
 * lib/awardAchievements.js
 * -----------------------------------------------------------
 * Otorga logros DESDE EL SERVIDOR (service_role).
 *
 * Antes la evaluación corría en el teléfono del atleta: un entreno
 * completado por el reloj (webhook) no daba logros hasta que el
 * atleta abría la app, y "Madrugador" dependía de la hora del
 * teléfono. Ahora:
 *   - api/achievements POST {action:"evaluate"} lo llama al abrir la app;
 *   - la ingesta del reloj lo llama al marcar un entreno.
 * Mismas reglas (lib/athleteAchievements.js). Idempotente: el índice
 * único (athlete_id, achievement_code) + ignore-duplicates evita dobles.
 * -----------------------------------------------------------
 */
import { adminHeaders } from "./apiAuth.js";
import { earnedCodesFromRows, proposeNewAthleteAwards, totalKmFromWorkouts } from "./athleteAchievements.js";

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;

const WORKOUT_COLS =
  "id,scheduled_date,done,total_km,type,completed_at,manual_avg_hr,manual_max_hr,actual_avg_hr,actual_max_hr";

async function get(path) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: adminHeaders() });
  const text = await r.text();
  if (!r.ok) throw new Error(`Supabase GET ${path.split("?")[0]} -> ${r.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : [];
}

/**
 * Evalúa y guarda los logros nuevos de un atleta.
 * @returns {Promise<{ ok: boolean, awarded: Array<{code, achieved_on}>, error?: string }>}
 */
export async function awardAchievementsForAthlete(athleteId, { dry = false } = {}) {
  if (!athleteId || !SUPABASE_URL) return { ok: false, awarded: [], error: "sin atleta o sin config" };
  const id = encodeURIComponent(String(athleteId));
  const [workouts, evaluations, earned] = await Promise.all([
    get(`workouts?athlete_id=eq.${id}&select=${WORKOUT_COLS}&limit=5000`),
    get(`athlete_evaluations?athlete_id=eq.${id}&select=vdot,created_at&order=created_at.asc`),
    get(`athlete_achievements?athlete_id=eq.${id}&select=achievement_code`),
  ]);
  const proposals = proposeNewAthleteAwards({
    workouts,
    evaluations,
    earnedCodes: earnedCodesFromRows(earned),
    value: totalKmFromWorkouts(workouts),
  });
  if (dry || !proposals.length) {
    return { ok: true, awarded: proposals.map((p) => ({ code: p.code, achieved_on: p.achieved_on })), dry };
  }

  const awarded = [];
  for (const p of proposals) {
    const body = { athlete_id: Number(athleteId), achievement_code: p.code, value: p.value };
    if (p.achieved_on) body.achieved_on = p.achieved_on;
    const r = await fetch(`${SUPABASE_URL}/rest/v1/athlete_achievements?on_conflict=athlete_id,achievement_code`, {
      method: "POST",
      headers: adminHeaders({ Prefer: "resolution=ignore-duplicates,return=representation" }),
      body: JSON.stringify(body),
    });
    const text = await r.text();
    if (!r.ok) {
      console.warn(`[awards] ${athleteId} ${p.code}: ${r.status} ${text.slice(0, 200)}`);
      continue;
    }
    // ignore-duplicates devuelve [] si ya existía: solo cuenta lo insertado.
    let rows = [];
    try { rows = text ? JSON.parse(text) : []; } catch { rows = []; }
    if (Array.isArray(rows) && rows.length) awarded.push({ code: p.code, achieved_on: p.achieved_on || null });
  }
  return { ok: true, awarded };
}
