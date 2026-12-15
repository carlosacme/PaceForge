/**
 * Push al atleta cuando el servidor le otorga logros (ingesta del reloj).
 * Best effort: nunca lanza. Nombres/íconos iguales a la grilla
 * (ATHLETE_ACHIEVEMENT_DISPLAY_LIST en appShared; aquí sin importar el cliente).
 */
import { adminClient, pushTargets, sendToAllDevices } from "./fcmPush.js";

export const ACHIEVEMENT_NAMES = {
  FIRST_WORKOUT: "🥇 Primera Carrera", FIRST_KM: "🥇 Primera Carrera",
  STREAK_3: "🔥 Tres en Raya", STREAK_7: "🔥 Tres en Raya",
  KM_10: "🏃 Primeros 10K", WEEK_COMPLETE_1: "💪 Racha Semanal",
  SPEED_DEMON: "⚡ Velocista", KM_50: "🎯 Medio Centenar", KM_100: "🏅 Centurión",
  EARLY_BIRD: "🌅 Madrugador", CONSISTENT: "🗓️ Constante", WORKOUT_50: "🚀 Súper Atleta",
  NO_EXCUSES_10: "💯 Sin Excusas", KM_200: "🏆 Maratonista", HR_10: "❤️ Corazón de Atleta",
  RPE_MASTER: "❤️ Corazón de Atleta", VDOT_UP_2: "📈 En Forma", KM_500: "🌟 Élite",
  WORKOUT_100: "🎖️ Leyenda", KM_1000: "🎖️ Leyenda",
};

export function achievementsPushCopy(awarded) {
  const names = [...new Set((awarded || []).map((a) => ACHIEVEMENT_NAMES[a.code] || a.code))];
  if (!names.length) return null;
  return {
    title: names.length === 1 ? "🏅 ¡Nuevo logro!" : `🏅 ¡${names.length} logros nuevos!`,
    body: names.length === 1 ? `Desbloqueaste ${names[0]}` : `Desbloqueaste ${names.join(", ")}`,
  };
}

export async function notifyAthleteAchievements({ athleteId, awarded }) {
  try {
    const copy = achievementsPushCopy(awarded);
    if (!copy) return { sent: false, skipped: "sin logros" };
    const supabase = adminClient();
    if (!supabase) return { sent: false, reason: "sin supabase admin" };
    const { data: a } = await supabase.from("athletes").select("user_id").eq("id", athleteId).maybeSingle();
    if (!a?.user_id) return { sent: false, skipped: "atleta sin usuario" };
    const targets = await pushTargets(a.user_id);
    if (!targets.length) return { sent: false, skipped: "sin dispositivos" };
    const out = await sendToAllDevices({
      targets, toUserId: a.user_id, kind: "achievement_awarded",
      title: copy.title, body: copy.body, pushData: { type: "athlete_calendar" },
    });
    return { sent: (out?.delivered || 0) > 0 };
  } catch (e) {
    console.warn("[awards] push:", e?.message || e);
    return { sent: false, reason: e?.message || String(e) };
  }
}
