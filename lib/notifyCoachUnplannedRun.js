/**
 * Aviso al coach: el atleta corrió y ese día no tenía carrera programada.
 * Best-effort: nunca tumba la ingesta del webhook.
 */
import { adminClient, pushTargets, sendToAllDevices, logDelivery } from "./fcmPush.js";
import { unplannedPushCopy } from "./unplannedActivity.js";

export const COACH_UNPLANNED_KIND = "coach_unplanned_run";
// Empieza por coach_ y trae athlete_id: el deep link abre la ficha del atleta.
export const COACH_UNPLANNED_TYPE = "coach_unplanned_run";

export async function notifyCoachUnplannedRun({ athleteId, row }) {
  const supabase = adminClient();
  if (!supabase) return { sent: false, reason: "sin supabase admin" };
  const { data: athlete } = await supabase
    .from("athletes").select("id, name, coach_id, user_id").eq("id", athleteId).maybeSingle();
  if (!athlete?.coach_id) return { sent: false, reason: "sin coach" };
  const { title, body } = unplannedPushCopy(athlete.name, row);
  const targets = await pushTargets(athlete.coach_id);
  if (!targets.length) {
    await logDelivery({ fromUserId: athlete.user_id || null, toUserId: athlete.coach_id, kind: COACH_UNPLANNED_KIND, title, status: "no_token", reason: "sin token" });
    return { sent: false, reason: "sin token" };
  }
  const out = await sendToAllDevices({
    targets,
    toUserId: athlete.coach_id,
    fromUserId: athlete.user_id || null,
    kind: COACH_UNPLANNED_KIND,
    title,
    body,
    pushData: { type: COACH_UNPLANNED_TYPE, athlete_id: String(athlete.id) },
  });
  return { sent: out.delivered > 0 };
}
