import React, { useMemo, useState } from "react";
import { recoveryPlan } from "../../lib/postRaceRecovery";
import { deleteIntervalsEvents, insertAssignedWorkouts } from "../shared/appShared";
import { supabase } from "../../lib/supabase";
import { pushToWatch } from "../../lib/watchPushClient";
import Icon from "../shared/Icon";

const fmtDay = (ymd) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es", { weekday: "short", day: "numeric", month: "short" });
};

/** Propuesta de recuperación post-carrera: reemplaza lo planeado en esos días. */
export default function RecoveryModal({ athlete, race, workouts, vdot, coachId, watchConnected, notify, onClose, onApplied }) {
  const [saving, setSaving] = useState(false);
  const plan = useMemo(
    () => recoveryPlan({ race, vdot, athleteId: athlete.id, coachId, existing: workouts }),
    [race, vdot, athlete.id, coachId, workouts],
  );

  const apply = async () => {
    setSaving(true);
    const ids = plan.replace.map((w) => w.id);
    if (ids.length) {
      if (watchConnected) await deleteIntervalsEvents(athlete.id, ids);
      const { error } = await supabase.from("workouts").delete().in("id", ids);
      if (error) {
        setSaving(false);
        notify?.(`No se pudieron quitar los entrenos planeados: ${error.message}`);
        return;
      }
    }
    const { error } = await insertAssignedWorkouts(plan.rows);
    if (error) {
      setSaving(false);
      notify?.(`No se pudo cargar la recuperación: ${error.message}`);
      return;
    }
    if (watchConnected) await pushToWatch({ athleteId: athlete.id }).catch(() => {});
    setSaving(false);
    notify?.(`Recuperación cargada: ${plan.rows.length} rodajes suaves hasta el ${fmtDay(plan.to)}.`);
    onApplied?.();
    onClose?.();
  };

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.45)", zIndex: 10005, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div role="dialog" aria-modal="true" aria-label="Recuperación post-carrera" style={{ width: "min(96vw, 520px)", maxHeight: "92vh", background: "#fff", borderRadius: 16, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "14px 18px", borderBottom: "1px solid #e2e8f0" }}>
          <div>
            <div style={{ fontWeight: 800, color: "#0f172a" }}>Recuperación · {race.name}</div>
            <div style={{ fontSize: ".78em", color: "#64748b" }}>{plan.days.length} días de vuelta gradual · {athlete.name}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="pf-btn" style={{ width: 40, padding: 0 }}><Icon name="x" size={16} /></button>
        </div>
        <div style={{ padding: "14px 18px", overflowY: "auto", display: "grid", gap: 6 }}>
          {plan.days.map((d) => (
            <div key={d.date} style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", borderRadius: 10, background: d.minutes ? "#f0fdf4" : "var(--pf-bg-muted)", fontSize: ".86em" }}>
              <span style={{ textTransform: "capitalize", color: "#475569" }}>{fmtDay(d.date)}</span>
              <b style={{ color: d.minutes ? "#15803d" : "#64748b" }}>{d.minutes ? `Rodaje muy suave ${d.minutes}'` : "Descanso"}</b>
            </div>
          ))}
          {plan.replace.length ? (
            <div style={{ fontSize: ".8em", color: "#9a3412", background: "#fff7ed", borderRadius: 10, padding: "8px 10px", marginTop: 6 }}>
              Reemplaza {plan.replace.length} {plan.replace.length === 1 ? "entreno planeado" : "entrenos planeados"} en esos días: {plan.replace.map((w) => w.title).join(", ")}.
            </div>
          ) : null}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "12px 18px", borderTop: "1px solid #e2e8f0" }}>
          <button type="button" className="pf-btn" onClick={onClose}>Cancelar</button>
          <button type="button" className="pf-btn-primary" disabled={saving} onClick={apply}>{saving ? "Cargando…" : "Cargar recuperación"}</button>
        </div>
      </div>
    </div>
  );
}
