/**
 * Al llegar los datos del reloj: ¿mejor marca? Aviso al atleta y al coach.
 * Best effort: nunca tumba la ingesta.
 */
import { adminClient, pushTargets, sendToAllDevices, COACH_WORKOUT_COMPLETED_TYPE } from "./fcmPush.js";
import { personalBestsFor, personalBestPushCopy } from "../src/lib/personalBests.js";

const COLS = "id,athlete_id,scheduled_date,type,actual_distance_km,actual_avg_pace_s,actual_duration_min";

export async function notifyPersonalBests({ workoutId }) {
  try {
    const supabase = adminClient();
    if (!supabase || workoutId == null) return { sent: false };
    const { data: w } = await supabase.from("workouts").select(COLS).eq("id", workoutId).maybeSingle();
    if (!w) return { sent: false, skipped: "sin workout" };
    const { data: history } = await supabase
      .from("workouts").select(COLS).eq("athlete_id", w.athlete_id).not("actual_distance_km", "is", null);
    const pbs = personalBestsFor(w, history || []);
    if (!pbs.length) return { sent: false, skipped: "sin marca" };
    const { data: a } = await supabase.from("athletes").select("id,name,user_id,coach_id").eq("id", w.athlete_id).maybeSingle();
    const copy = personalBestPushCopy(pbs, a?.name);
    let sent = 0;
    if (a?.user_id) {
      const t = await pushTargets(a.user_id);
      if (t.length) {
        const o = await sendToAllDevices({ targets: t, toUserId: a.user_id, kind: "personal_best", ...copy.athlete, pushData: { type: "athlete_calendar", workout_id: String(w.id) } });
        sent += o.delivered > 0 ? 1 : 0;
      }
    }
    if (a?.coach_id) {
      const t = await pushTargets(a.coach_id);
      if (t.length) {
        const o = await sendToAllDevices({
          targets: t, toUserId: a.coach_id, fromUserId: a.user_id || null, kind: "personal_best_coach", ...copy.coach,
          pushData: { type: COACH_WORKOUT_COMPLETED_TYPE, athlete_id: String(a.id), workout_id: String(w.id) },
        });
        sent += o.delivered > 0 ? 1 : 0;
      }
    }
    return { sent: sent > 0, pbs };
  } catch (e) {
    console.warn("[personal-best]", e?.message || e);
    return { sent: false, reason: e?.message || String(e) };
  }
}
