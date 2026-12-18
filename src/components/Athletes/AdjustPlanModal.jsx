import React, { useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { planAdjustment, REASONS } from "../../lib/adjustPlan";
import { pushToWatch } from "../../lib/watchPushClient";
import { formatLocalYMD } from "../shared/appShared";
import { sendChatPushNotification } from "../../lib/fcmClient";
import Icon from "../shared/Icon";

const fmtDay = (ymd) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es", { weekday: "short", day: "numeric", month: "short" });
};
const km = (n) => `${String(n).replace(".", ",")} km`;

/** Propuesta de ajuste por pedido del atleta (o a mano) y aplicación con un toque. */
export default function AdjustPlanModal({ athlete, workouts, vdot, request, coachId, watchConnected, notify, onClose, onApplied }) {
  const [reason, setReason] = useState(request?.reason || "busy");
  const [days, setDays] = useState(request?.days || 7);
  const [saving, setSaving] = useState(false);
  const fromYmd = formatLocalYMD(new Date());
  const plan = useMemo(() => planAdjustment({ workouts, reason, fromYmd, days, vdot }), [workouts, reason, fromYmd, days, vdot]);

  const apply = async () => {
    setSaving(true);
    let failed = 0;
    for (const c of plan.changes) {
      const { error } = await supabase.from("workouts").update({
        title: c.after.title, type: c.after.type, structure: c.after.structure,
        total_km: c.after.total_km, duration_min: c.after.duration_min,
      }).eq("id", c.id);
      if (error) failed += 1;
    }
    if (watchConnected) {
      for (const c of plan.changes) {
        const w = workouts.find((x) => String(x.id) === String(c.id));
        if (w?.watch_pushed_at) await pushToWatch({ athleteId: athlete.id, workoutId: c.id }).catch(() => {});
      }
    }
    if (request?.id) {
      await supabase.from("athlete_adjust_requests").update({ status: "applied", resolved_at: new Date().toISOString() }).eq("id", request.id);
    }
    const msg = `Ajusté tu plan (${REASONS[reason].label.toLowerCase()}, ${days} días): ${km(plan.beforeKm)} → ${km(plan.afterKm)}. Escúchate y cuéntame cómo sigues.`;
    if (coachId) {
      await supabase.from("messages").insert({ athlete_id: athlete.id, coach_id: coachId, sender_role: "coach", body: msg });
      if (athlete.user_id) {
        sendChatPushNotification({ toUserId: athlete.user_id, title: "Tu coach ajustó tu plan", body: msg, data: { type: "athlete_chat", athlete_id: athlete.id }, logLabel: "ajuste coach→atleta" }).catch(() => {});
      }
    }
    setSaving(false);
    notify?.(failed ? `${failed} entrenos no se pudieron actualizar.` : "Plan ajustado y atleta avisado.");
    onApplied?.();
    onClose?.();
  };

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.45)", zIndex: 10005, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div role="dialog" aria-modal="true" aria-label="Ajustar plan" style={{ width: "min(96vw, 560px)", maxHeight: "92vh", background: "#fff", borderRadius: 16, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "14px 18px", borderBottom: "1px solid #e2e8f0" }}>
          <div>
            <div style={{ fontWeight: 800, color: "#0f172a" }}>Ajustar plan · {athlete?.name}</div>
            {request?.note ? <div style={{ fontSize: ".78em", color: "#475569" }}>«{request.note}»</div> : null}
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="pf-btn" style={{ width: 40, padding: 0 }}><Icon name="x" size={16} /></button>
        </div>
        <div style={{ padding: "14px 18px", overflowY: "auto", display: "grid", gap: 12 }}>
          <div className="pf-seg" role="group" aria-label="Motivo" style={{ maxWidth: "100%", overflowX: "auto" }}>
            {Object.entries(REASONS).map(([k, r]) => (
              <button key={k} type="button" aria-pressed={reason === k} onClick={() => setReason(k)}>{r.emoji} {r.label}</button>
            ))}
          </div>
          <div className="pf-seg" role="group" aria-label="Días">
            {[3, 7, 14].map((d) => (
              <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>{d} días</button>
            ))}
          </div>
          <div style={{ fontSize: ".78em", color: "#64748b" }}>
            {reason === "sick" ? "2 primeros días de descanso; luego rodajes suaves al 50 %, por sensaciones."
              : reason === "pain" ? "Las sesiones de calidad pasan a rodaje suave al 70 %; los rodajes al 80 %. Sin ritmo objetivo."
              : reason === "travel" ? "Baja 30 % la parte suave; las series se mantienen."
              : "Baja 20 % la parte suave; las series se mantienen."}
          </div>
          {plan.changes.length === 0 ? (
            <div style={{ color: "#94a3b8", fontSize: ".86em" }}>No hay entrenos pendientes en los próximos {days} días.</div>
          ) : plan.changes.map((c) => (
            <div key={c.id} style={{ display: "grid", gridTemplateColumns: "90px 1fr auto", gap: 10, alignItems: "center", padding: "8px 10px", background: "var(--pf-bg-muted)", borderRadius: 10, fontSize: ".84em" }}>
              <span style={{ color: "#475569", textTransform: "capitalize" }}>{fmtDay(c.scheduled_date)}</span>
              <span style={{ minWidth: 0 }}>
                <span style={{ color: "#94a3b8", textDecoration: c.before.title !== c.after.title ? "line-through" : "none" }}>{c.before.title}</span>
                {c.before.title !== c.after.title ? <><br /><b style={{ color: "#0f172a" }}>{c.after.title}</b></> : null}
              </span>
              <span className="pf-num" style={{ color: "#16a34a", whiteSpace: "nowrap" }}>{km(c.before.total_km)} → {km(c.after.total_km)}</span>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "12px 18px", borderTop: "1px solid #e2e8f0" }}>
          <button type="button" className="pf-btn" onClick={onClose}>Cancelar</button>
          <button type="button" className="pf-btn-primary" disabled={!plan.changes.length || saving} onClick={apply}>
            {saving ? "Guardando…" : "Aplicar y avisar"}
          </button>
        </div>
      </div>
    </div>
  );
}
