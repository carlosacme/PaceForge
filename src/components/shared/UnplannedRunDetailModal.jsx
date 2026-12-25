import React, { useEffect } from "react";
import { unplannedAsWorkout } from "../../lib/unplannedRun";

const WorkoutRouteMap = React.lazy(() => import("../WorkoutRouteMap"));

const fmtPace = (s) => (Number(s) > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}/km` : null);
const fmtDur = (m) => {
  const n = Number(m);
  if (!(n > 0)) return null;
  const h = Math.floor(n / 60);
  return h ? `${h} h ${String(n % 60).padStart(2, "0")} min` : `${n} min`;
};
const fmtDate = (ymd) => {
  const [y, m, d] = String(ymd).slice(0, 10).split("-").map(Number);
  const t = new Date(y, m - 1, d).toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const fmtTime = (iso) => {
  if (!iso) return null;
  const t = new Date(iso);
  return Number.isFinite(t.getTime()) ? t.toLocaleTimeString("es", { hour: "numeric", minute: "2-digit" }) : null;
};

/** Detalle de una carrera que el atleta hizo sin entreno programado: datos y mapa. */
export default function UnplannedRunDetailModal({ run, athleteName = "", vdot = null, onClose }) {
  useEffect(() => {
    if (!run) return undefined;
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [run, onClose]);
  if (!run) return null;
  const km = Number(run.distance_km);
  const stats = [
    { label: "Distancia", value: km > 0 ? `${km.toLocaleString("es-CO", { maximumFractionDigits: 2 })} km` : null },
    { label: "Tiempo", value: fmtDur(run.duration_min) },
    { label: "Ritmo", value: fmtPace(run.avg_pace_s) },
    { label: "FC prom.", value: run.avg_hr ? `${run.avg_hr} lpm` : null },
    { label: "FC máx.", value: run.max_hr ? `${run.max_hr} lpm` : null },
    { label: "Desnivel +", value: run.elevation_m != null ? `${run.elevation_m} m` : null },
  ].filter((s) => s.value);
  const hour = fmtTime(run.started_at);
  const first = String(athleteName || "").trim().split(/\s+/)[0];
  return (
    <div className="pf-urun-backdrop" role="presentation" onClick={onClose}>
      <div className="pf-urun" role="dialog" aria-modal="true" aria-label="Carrera sin programar" onClick={(e) => e.stopPropagation()}>
        <div className="pf-urun-head">
          <div>
            <span className="pf-urun-tag">🏃 Sin entreno programado</span>
            <h3>{run.name || "Carrera"}</h3>
            <div className="pf-urun-sub">
              {first ? `${first} · ` : ""}{fmtDate(run.activity_date)}{hour ? ` · ${hour}` : ""}
            </div>
          </div>
          <button type="button" className="pf-urun-x" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="pf-urun-stats">
          {stats.map((s) => (
            <div key={s.label}><span>{s.label}</span><b>{s.value}</b></div>
          ))}
        </div>
        <React.Suspense fallback={<div className="pf-urun-hint">Cargando mapa…</div>}>
          <WorkoutRouteMap workout={unplannedAsWorkout(run)} vdot={vdot} athleteName={athleteName} />
        </React.Suspense>
        <div className="pf-urun-hint">
          El reloj registró esta carrera un día sin carrera planeada. No cuenta para el cumplimiento del plan.
          Si quieres que cuente, mueve un entreno de carrera a este día y toca Sincronizar.
        </div>
      </div>
    </div>
  );
}
