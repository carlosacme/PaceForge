import React from "react";

const fmtDate = (ymd) => {
  const [y, m, d] = String(ymd).slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es", { weekday: "short", day: "numeric", month: "short" });
};
const fmtPace = (s) => (Number(s) > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}/km` : "—");

/**
 * Carreras del reloj que no tenían entreno programado (las más recientes), para
 * que el coach vea cuándo el atleta corrió por su cuenta. Toca una para ver el detalle.
 */
export default function UnplannedRunsList({ rows = [], onOpen = null }) {
  const list = (rows || []).slice(0, 30);
  if (!list.length) return null;
  const km = list.reduce((s, r) => s + (Number(r.distance_km) || 0), 0);
  return (
    <details className="pf-intake pf-unplanned">
      <summary>
        🏃 Carreras sin programar <span>· {list.length} recientes · {(Math.round(km * 10) / 10).toLocaleString("es-CO")} km</span>
      </summary>
      <div className="pf-unplanned-list">
        {list.map((r) => (
          <button key={r.id} type="button" className="row" onClick={() => onOpen?.(r)} title="Ver detalle y mapa">
            <span className="d">{fmtDate(r.activity_date)}</span>
            <b>{Number(r.distance_km) > 0 ? `${Number(r.distance_km).toFixed(2)} km` : "—"}</b>
            <span>{r.duration_min ? `${r.duration_min} min` : "—"}</span>
            <span>{fmtPace(r.avg_pace_s)}</span>
            <span>{r.avg_hr ? `${r.avg_hr} lpm` : "—"}</span>
          </button>
        ))}
        <div className="hint">Toca una carrera para ver el detalle y el mapa. No cuentan para el cumplimiento del plan.</div>
      </div>
    </details>
  );
}
