/**
 * "No me siento al 100 %" (puro): propuesta de ajuste de los entrenos
 * pendientes de los próximos días según el motivo.
 *
 *  - sick (enfermo):   2 primeros días descanso; luego rodajes suaves al 50 %, sin ritmo.
 *  - pain (molestia):  calidad → rodaje suave al 70 % sin ritmo; rodajes al 80 %.
 *  - travel (viaje):   −30 % de lo suave; la calidad se mantiene.
 *  - busy (semana pesada): −20 % de lo suave; la calidad se mantiene.
 */
import { planLightenWeek } from "./lightenWeek.js";
import { pacesForVdot } from "./vdot.js";

export const REASONS = {
  sick: { label: "Enfermo", emoji: "🤒", hint: "Gripa, fiebre, malestar" },
  pain: { label: "Molestia o dolor", emoji: "🦵", hint: "Algo me duele al correr" },
  travel: { label: "De viaje", emoji: "✈️", hint: "Poco tiempo o sin rutina" },
  busy: { label: "Semana pesada", emoji: "📅", hint: "Trabajo, estudio, cansancio" },
};

const QUALITY = new Set(["interval", "tempo", "long", "race"]);
const addDays = (ymd, n) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const ymdOf = (v) => String(v || "").slice(0, 10);

function easyRun(w, factor, why, vdot) {
  const baseMin = Number(w.duration_min) || 45;
  const min = Math.max(20, Math.round((baseMin * factor) / 5) * 5);
  const eMid = (() => {
    const p = pacesForVdot(vdot || 40);
    return p ? (p.E[0] + p.E[1]) / 2 : 360;
  })();
  return {
    title: `Rodaje suave · ${why}`,
    type: "easy",
    structure: [{ block_type: "Rodaje", target_zone: "E", description: `${min}' suave, por sensaciones`, duration_min: String(min), target_pace: "" }],
    duration_min: min,
    total_km: Math.round(((min * 60) / eMid) * 10) / 10,
  };
}

/**
 * @param {{workouts: Array, reason: keyof REASONS, fromYmd: string, days: number, vdot?: number}} p
 * @returns {{changes: Array<{id, scheduled_date, before: {title, total_km}, after: {title, type, structure, total_km, duration_min}}>, beforeKm, afterKm}}
 */
export function planAdjustment({ workouts, reason, fromYmd, days, vdot }) {
  const toYmd = addDays(fromYmd, Math.max(1, days) - 1);
  const pending = (workouts || [])
    .filter((w) => !w.done && ymdOf(w.scheduled_date) >= fromYmd && ymdOf(w.scheduled_date) <= toYmd)
    .sort((a, b) => ymdOf(a.scheduled_date).localeCompare(ymdOf(b.scheduled_date)));
  const changes = [];
  const why = REASONS[reason]?.label.toLowerCase() || "ajuste";

  if (reason === "travel" || reason === "busy") {
    const plan = planLightenWeek({ workouts: pending, factor: reason === "travel" ? 0.7 : 0.8, vdot });
    for (const c of plan.changes) {
      const w = pending.find((x) => String(x.id) === String(c.id));
      changes.push({
        id: c.id,
        scheduled_date: c.scheduled_date,
        before: { title: w.title, total_km: Number(w.total_km) || 0 },
        after: { title: w.title, type: w.type, structure: c.structure, total_km: c.total_km, duration_min: c.duration_min },
      });
    }
  } else {
    for (const w of pending) {
      const d = ymdOf(w.scheduled_date);
      const dayIdx = Math.round((Date.parse(d) - Date.parse(fromYmd)) / 86400000);
      let after;
      if (reason === "sick" && dayIdx < 2) {
        after = { title: "Descanso · enfermo", type: "recovery", structure: [], total_km: 0, duration_min: 0 };
      } else if (reason === "sick") {
        after = easyRun(w, 0.5, "enfermo", vdot);
      } else if (QUALITY.has(w.type)) {
        after = easyRun(w, 0.7, why, vdot);
      } else {
        after = easyRun(w, 0.8, why, vdot);
      }
      changes.push({ id: w.id, scheduled_date: d, before: { title: w.title, total_km: Number(w.total_km) || 0 }, after });
    }
  }
  const beforeKm = Math.round(changes.reduce((s, c) => s + c.before.total_km, 0) * 10) / 10;
  const afterKm = Math.round(changes.reduce((s, c) => s + c.after.total_km, 0) * 10) / 10;
  return { changes, beforeKm, afterKm, fromYmd, toYmd };
}

export function requestSummary(req) {
  const r = REASONS[req?.reason];
  if (!r) return "";
  return `${r.emoji} ${r.label} · ${req.days} ${req.days === 1 ? "día" : "días"}${req.note ? ` — «${req.note}»` : ""}`;
}
