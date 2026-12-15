import { supabase } from "./supabase";

/**
 * Envía al reloj (vía /api/integrations) un entreno o todo el plan pendiente
 * de un atleta. El servidor resuelve credenciales, VDOT y fechas, y sella
 * watch_pushed_at / watch_pushed_sig en cada entreno aceptado.
 *
 * @param {{ athleteId: number|string, workoutId?: number|string }} p
 *   con workoutId -> "push-workout"; sin él -> "push-range" (hoy -> fin del plan)
 * @returns {Promise<{ ok: boolean, pushed?: number, error?: string }>}
 */
export async function pushToWatch({ athleteId, workoutId } = {}) {
  if (!athleteId) return { ok: false, error: "sin atleta" };
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) return { ok: false, error: "Sesión expirada. Vuelve a entrar." };
    const body = workoutId
      ? { action: "push-workout", athlete_id: athleteId, workout_id: workoutId }
      : { action: "push-range", athlete_id: athleteId };
    const res = await fetch("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error || `Error ${res.status}` };
    return { ok: true, pushed: workoutId ? 1 : Number(data?.pushed) || 0 };
  } catch (e) {
    return { ok: false, error: e?.message || "Error de red" };
  }
}
