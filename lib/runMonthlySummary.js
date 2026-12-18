/**
 * Cron del día 1: resumen del mes anterior para cada atleta (push) y para
 * cada coach (push). Incluye precisión en series (vueltas de intervals.icu,
 * máx. 8 sesiones por atleta) y % de tiempo suave por zonas de FC.
 */
import { icuFetch } from "./icuClient.js";
import { compareBlocks } from "../src/lib/blockComparison.js";
import { readStructure } from "../src/lib/workoutStructure.js";
import { workoutPrecision } from "../src/lib/workoutPrecision.js";
import { splitZones } from "./zoneDistribution.js";
import { previousMonth, athleteMonthStats, athleteMonthCopy, coachMonthCopy, MONTHLY_KIND, MONTHLY_COACH_KIND } from "./monthlySummary.js";
import { loadPushTargetsByUser, sentKindUserIds } from "./pushCronQuery.js";
import { sendToAllDevices } from "./fcmPush.js";

const QUALITY = new Set(["interval", "tempo"]);
const MAX_SESSIONS = 8;

async function precisionsFor(conn, workouts, vdot) {
  const q = workouts
    .filter((w) => QUALITY.has(w.type) && w.intervals_activity_id && readStructure(w)?.length)
    .slice(-MAX_SESSIONS);
  const out = await Promise.all(q.map(async (w) => {
    try {
      const r = await icuFetch(conn, `/activity/${encodeURIComponent(w.intervals_activity_id)}/intervals`);
      const laps = Array.isArray(r.data?.icu_intervals) ? r.data.icu_intervals : null;
      if (!r.ok || !laps?.length) return null;
      const gen = Number(w.generated_with_vdot);
      const cmp = compareBlocks({ structure: readStructure(w), laps, vdot: gen > 0 ? gen : vdot, currentVdot: vdot });
      return workoutPrecision(cmp)?.pct ?? null;
    } catch {
      return null;
    }
  }));
  return out.filter((v) => v != null);
}

async function lowPctFor(conn, from, to) {
  try {
    const icuAth = conn.provider_athlete_id || "0";
    const r = await icuFetch(conn, `/athlete/${encodeURIComponent(icuAth)}/activities?oldest=${from}&newest=${to}`);
    if (!r.ok || !Array.isArray(r.data)) return null;
    let low = 0;
    let total = 0;
    for (const a of r.data) {
      if (!/run/i.test(String(a.type || ""))) continue;
      const z = splitZones(a.icu_hr_zone_times);
      low += z.low;
      total += z.total;
    }
    return total >= 3600 ? Math.round((low / total) * 100) : null;
  } catch {
    return null;
  }
}

export async function runMonthlySummary({ supabase, todayYmd, dry = false }) {
  const month = previousMonth(todayYmd);
  const { data: athletes, error: aErr } = await supabase
    .from("athletes").select("id,name,user_id,coach_id").not("coach_id", "is", null);
  if (aErr) throw aErr;
  const ids = (athletes || []).map((a) => a.id);
  if (!ids.length) return { month: month.name, athletes: 0, sent: 0 };

  const [{ data: rows, error: wErr }, { data: conns }, { data: evals }] = await Promise.all([
    supabase.from("workouts")
      .select("id,athlete_id,type,done,actual_distance_km,manual_distance_km,intervals_activity_id,structure,generated_with_vdot,scheduled_date")
      .in("athlete_id", ids).gte("scheduled_date", month.from).lte("scheduled_date", month.to)
      .order("scheduled_date", { ascending: true }),
    supabase.from("device_connections").select("*").eq("provider", "intervals_icu").eq("status", "active").in("athlete_id", ids),
    supabase.from("athlete_evaluations").select("athlete_id,vdot,created_at").in("athlete_id", ids).order("created_at", { ascending: true }),
  ]);
  if (wErr) throw wErr;
  const connBy = new Map((conns || []).map((c) => [String(c.athlete_id), c]));
  const wBy = new Map();
  for (const w of rows || []) {
    const k = String(w.athlete_id);
    if (!wBy.has(k)) wBy.set(k, []);
    wBy.get(k).push(w);
  }

  const results = await Promise.all((athletes || []).map(async (a) => {
    const k = String(a.id);
    const ws = wBy.get(k) || [];
    const ev = (evals || []).filter((e) => String(e.athlete_id) === k && Number(e.vdot) > 0);
    const before = ev.filter((e) => String(e.created_at).slice(0, 10) < month.from).at(-1);
    const inMonth = ev.filter((e) => { const d = String(e.created_at).slice(0, 10); return d >= month.from && d <= month.to; });
    const vdotNow = Number((inMonth.at(-1) || before)?.vdot) || null;
    const conn = connBy.get(k);
    const [precisions, lowPct] = conn
      ? await Promise.all([precisionsFor(conn, ws, vdotNow || 42), lowPctFor(conn, month.from, month.to)])
      : [[], null];
    const stats = athleteMonthStats({
      workouts: ws,
      precisions,
      lowPct,
      vdotFrom: before ? Math.round(Number(before.vdot) * 10) / 10 : null,
      vdotTo: inMonth.length ? Math.round(Number(inMonth.at(-1).vdot) * 10) / 10 : null,
    });
    return { athlete: a, name: a.name, stats };
  }));

  const userIds = [...new Set([
    ...results.map((r) => r.athlete.user_id).filter(Boolean),
    ...results.map((r) => r.athlete.coach_id).filter(Boolean),
  ])];
  const since = new Date(Date.now() - 20 * 86400000).toISOString();
  const [sentA, sentC, { targetsFor }] = await Promise.all([
    sentKindUserIds(supabase, { kind: MONTHLY_KIND, userIds, sinceIso: since }),
    sentKindUserIds(supabase, { kind: MONTHLY_COACH_KIND, userIds, sinceIso: since }),
    loadPushTargetsByUser(supabase, userIds),
  ]);

  let sent = 0;
  const preview = [];
  for (const r of results) {
    const copy = athleteMonthCopy(month.name, r.stats);
    const uid = r.athlete.user_id;
    if (!copy || !uid || sentA.has(uid)) continue;
    if (dry) { preview.push({ athlete: r.name, ...copy }); continue; }
    const t = targetsFor(uid);
    if (!t.length) continue;
    const o = await sendToAllDevices({ targets: t, toUserId: uid, kind: MONTHLY_KIND, ...copy, pushData: { type: "athlete_calendar" } });
    if (o.delivered > 0) sent += 1;
  }
  const byCoach = new Map();
  for (const r of results) {
    const c = r.athlete.coach_id;
    if (!byCoach.has(c)) byCoach.set(c, []);
    byCoach.get(c).push(r);
  }
  let coachSent = 0;
  for (const [coachId, list] of byCoach) {
    const copy = coachMonthCopy(month.name, list);
    if (!copy || sentC.has(coachId)) continue;
    if (dry) { preview.push({ coach: coachId, ...copy }); continue; }
    const t = targetsFor(coachId);
    if (!t.length) continue;
    const o = await sendToAllDevices({ targets: t, toUserId: coachId, kind: MONTHLY_COACH_KIND, ...copy, pushData: { type: "coach_attention" } });
    if (o.delivered > 0) coachSent += 1;
  }
  return { month: month.name, athletes: results.length, sent, coachSent, ...(dry ? { preview } : {}) };
}
