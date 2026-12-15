import React, { useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { mondayOf, addDaysYmd } from "../../lib/calendarDates";
import { planLightenWeek } from "../../lib/lightenWeek";
import { pushToWatch } from "../../lib/watchPushClient";
import { formatLocalYMD } from "../shared/appShared";
import Icon from "../shared/Icon";

const fmtDay = (ymd) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es", { weekday: "short", day: "numeric", month: "short" });
};
const kmTxt = (n) => `${String(n).replace(".", ",")} km`;

/**
 * Aliviar semana: baja el volumen fácil (calentamientos, rodajes, partes E del
 * largo) de los entrenos pendientes, sin tocar series ni ritmos.
 */
export default function LightenWeekModal({ athlete, workouts, vdot, watchConnected, notify, onClose, onApplied }) {
  const today = formatLocalYMD(new Date());
  const thisMonday = formatLocalYMD(mondayOf(new Date()));
  const [range, setRange] = useState(() => (new Date().getDay() === 0 || new Date().getDay() === 6 ? "next" : "this"));
  const [factor, setFactor] = useState(0.8);
  const [saving, setSaving] = useState(false);

  const from = range === "this" ? today : addDaysYmd(thisMonday, 7);
  const to = range === "this" ? addDaysYmd(thisMonday, 6) : addDaysYmd(thisMonday, 13);
  const inRange = useMemo(
    () => (workouts || [])
      .filter((w) => { const d = String(w.scheduled_date).slice(0, 10); return d >= from && d <= to; })
      .sort((a, b) => String(a.scheduled_date).localeCompare(String(b.scheduled_date))),
    [workouts, from, to],
  );
  const plan = useMemo(() => planLightenWeek({ workouts: inRange, factor, vdot }), [inRange, factor, vdot]);
  const byId = new Map(plan.changes.map((c) => [String(c.id), c]));

  const apply = async () => {
    if (!plan.changes.length) return;
    setSaving(true);
    let failed = 0;
    for (const c of plan.changes) {
      const { error } = await supabase
        .from("workouts")
        .update({ structure: c.structure, total_km: c.total_km, duration_min: c.duration_min })
        .eq("id", c.id);
      if (error) failed += 1;
    }
    let pushed = 0;
    if (watchConnected) {
      const sent = inRange.filter((w) => w.watch_pushed_at && byId.has(String(w.id)));
      for (const w of sent) {
        const r = await pushToWatch({ athleteId: athlete.id, workoutId: w.id });
        if (r.ok) pushed += 1;
      }
    }
    setSaving(false);
    if (failed) notify?.(`${failed} entrenos no se pudieron actualizar.`);
    else notify?.(`Semana aliviada: ${kmTxt(plan.beforeKm)} → ${kmTxt(plan.afterKm)}${pushed ? ` · ${pushed} reenviados al reloj` : ""}`);
    onApplied?.();
    onClose?.();
  };

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.45)", zIndex: 10005, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div role="dialog" aria-modal="true" aria-label="Aliviar semana" style={{ width: "min(96vw, 560px)", maxHeight: "92vh", background: "#fff", borderRadius: 16, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "14px 18px", borderBottom: "1px solid #e2e8f0" }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: "1.02em", color: "#0f172a" }}>Aliviar semana · {athlete?.name}</div>
            <div style={{ fontSize: ".76em", color: "#475569" }}>Baja calentamientos, rodajes y la parte suave del largo. Las series y los ritmos no cambian.</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="pf-btn" style={{ width: 40, padding: 0 }}><Icon name="x" size={16} /></button>
        </div>

        <div style={{ padding: "14px 18px", overflowY: "auto", flex: "1 1 auto", display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="pf-seg" role="group" aria-label="Rango" style={{ maxWidth: "100%", overflowX: "auto" }}>
            <button type="button" aria-pressed={range === "this"} onClick={() => setRange("this")}>Lo que queda de esta semana</button>
            <button type="button" aria-pressed={range === "next"} onClick={() => setRange("next")}>Próxima semana</button>
          </div>
          <div className="pf-seg" role="group" aria-label="Cuánto bajar" style={{ maxWidth: "100%", overflowX: "auto" }}>
            {[0.9, 0.8, 0.7].map((f) => (
              <button key={f} type="button" aria-pressed={factor === f} onClick={() => setFactor(f)}>
                −{Math.round((1 - f) * 100)} % lo suave
              </button>
            ))}
          </div>

          <div style={{ display: "grid", gap: 6 }}>
            {inRange.length === 0 ? (
              <div style={{ color: "#94a3b8", fontSize: ".84em" }}>No hay entrenos en {range === "this" ? "lo que queda de la semana" : "la próxima semana"}.</div>
            ) : inRange.map((w) => {
              const c = byId.get(String(w.id));
              const d = String(w.scheduled_date).slice(0, 10);
              return (
                <div key={w.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "8px 10px", background: "var(--pf-bg-muted)", borderRadius: 10, fontSize: ".84em", alignItems: "center" }}>
                  <span style={{ color: "#475569", minWidth: 86, textTransform: "capitalize" }}>{fmtDay(d)}</span>
                  <span style={{ flex: 1, fontWeight: 700, color: "#0f172a", minWidth: 0 }}>{w.title}</span>
                  <span className="pf-num" style={{ color: c ? "#16a34a" : "#64748b", whiteSpace: "nowrap" }}>
                    {w.done ? "hecho" : c ? `${kmTxt(c.beforeKm)} → ${kmTxt(c.afterKm)}` : "sin cambios"}
                  </span>
                </div>
              );
            })}
          </div>
          {plan.changes.length ? (
            <div style={{ fontSize: ".86em", color: "#0f172a", fontWeight: 700 }}>
              Total: {kmTxt(plan.beforeKm)} → {kmTxt(plan.afterKm)} (−{plan.pct} %)
            </div>
          ) : null}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "12px 18px", borderTop: "1px solid #e2e8f0" }}>
          <button type="button" className="pf-btn" onClick={onClose}>Cancelar</button>
          <button type="button" className="pf-btn-primary" disabled={!plan.changes.length || saving} onClick={apply}>
            {saving ? "Guardando…" : plan.changes.length ? `Aliviar ${plan.changes.length} ${plan.changes.length === 1 ? "entreno" : "entrenos"}` : "Aliviar"}
          </button>
        </div>
      </div>
    </div>
  );
}
