/**
 * Recordatorio a los atletas con intervals.icu conectado: entrar al sitio
 * cada ~60 días para que su cuenta gratuita no quede inactiva (a los 90 días
 * deja de procesar las actividades del reloj). Corre con el cron watch-sync.
 */
import { ICU_KEEPALIVE_DAYS, ICU_KEEPALIVE_KIND, icuKeepalivePush, isKeepaliveDue } from "../src/lib/watchHealth.js";
import { loadPushTargetsByUser, sentKindUserIds } from "./pushCronQuery.js";
import { sendToAllDevices } from "./fcmPush.js";

export async function runIcuKeepalive({ supabase, nowMs = Date.now(), dry = false }) {
  const { data: conns, error } = await supabase
    .from("device_connections")
    .select("athlete_id,created_at")
    .eq("provider", "intervals_icu")
    .eq("status", "active");
  if (error) throw error;
  const due = (conns || []).filter((c) => isKeepaliveDue({ connectedAtIso: c.created_at, nowMs }));
  if (!due.length) return { candidates: 0, sent: 0, preview: [] };

  const { data: athletes, error: aErr } = await supabase
    .from("athletes")
    .select("id,name,user_id")
    .in("id", due.map((c) => c.athlete_id));
  if (aErr) throw aErr;
  const users = (athletes || []).filter((a) => a.user_id);
  const since = new Date(nowMs - ICU_KEEPALIVE_DAYS * 86400000).toISOString();
  const already = await sentKindUserIds(supabase, { kind: ICU_KEEPALIVE_KIND, userIds: users.map((a) => a.user_id), sinceIso: since });
  const pending = users.filter((a) => !already.has(a.user_id));
  const { targetsFor } = await loadPushTargetsByUser(supabase, pending.map((a) => a.user_id));
  const { title, body } = icuKeepalivePush();

  let sent = 0;
  const preview = [];
  for (const a of pending) {
    const targets = targetsFor(a.user_id);
    if (!targets.length) continue;
    if (dry) {
      preview.push({ athleteId: a.id, athleteName: a.name, title, body });
      continue;
    }
    const out = await sendToAllDevices({
      targets, toUserId: a.user_id, kind: ICU_KEEPALIVE_KIND, title, body,
      pushData: { type: "athlete_calendar" },
    });
    if (out.delivered > 0) {
      sent += 1;
      preview.push({ athleteId: a.id, athleteName: a.name });
    }
  }
  return { candidates: pending.length, sent, preview };
}
