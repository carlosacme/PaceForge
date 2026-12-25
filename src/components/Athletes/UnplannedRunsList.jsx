import React, { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";

const fmtDate = (ymd) => {
  const [y, m, d] = String(ymd).slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es", { weekday: "short", day: "numeric", month: "short" });
};
const fmtPace = (s) => (Number(s) > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}/km` : "—");

/**
 * Carreras del reloj que no tenían entreno programado (últimos 60 días), para
 * que el coach vea cuándo el atleta corrió por su cuenta.
 */
export default function UnplannedRunsList({ athleteId }) {
  const [st, setSt] = useState({ id: null, rows: [] });
  useEffect(() => {
    let alive = true;
    if (!athleteId) return undefined;
    const since = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
    supabase.from("unplanned_activities")
      .select("id, activity_date, name, distance_km, duration_min, avg_pace_s, avg_hr")
      .eq("athlete_id", athleteId).gte("activity_date", since)
      .order("activity_date", { ascending: false }).limit(30)
      .then(({ data, error }) => { if (alive) setSt({ id: athleteId, rows: error ? [] : (data || []) }); }, () => {});
    return () => { alive = false; };
  }, [athleteId]);

  if (st.id !== athleteId || !st.rows.length) return null;
  const km = st.rows.reduce((s, r) => s + (Number(r.distance_km) || 0), 0);
  return (
    <details className="pf-intake pf-unplanned">
      <summary>
        🏃 Carreras sin programar <span>· {st.rows.length} en 60 días · {(Math.round(km * 10) / 10).toLocaleString("es-CO")} km</span>
      </summary>
      <div className="pf-unplanned-list">
        {st.rows.map((r) => (
          <div key={r.id} className="row">
            <span className="d">{fmtDate(r.activity_date)}</span>
            <b>{Number(r.distance_km) > 0 ? `${Number(r.distance_km).toFixed(2)} km` : "—"}</b>
            <span>{r.duration_min ? `${r.duration_min} min` : "—"}</span>
            <span>{fmtPace(r.avg_pace_s)}</span>
            <span>{r.avg_hr ? `${r.avg_hr} lpm` : "—"}</span>
          </div>
        ))}
        <div className="hint">El reloj registró estas carreras en días sin carrera planeada. No cuentan para el cumplimiento del plan.</div>
      </div>
    </details>
  );
}
