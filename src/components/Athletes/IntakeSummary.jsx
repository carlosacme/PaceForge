import React, { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";

const fmtDate = (ymd) => {
  if (!ymd) return "";
  const [y, m, d] = String(ymd).slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" });
};

/** Ficha de ingreso del atleta para el coach (plegable). */
export default function IntakeSummary({ athleteId }) {
  const [state, setState] = useState({ id: null, row: null, loaded: false });
  useEffect(() => {
    let cancelled = false;
    if (!athleteId) return undefined;
    supabase.from("athlete_intake").select("*").eq("athlete_id", athleteId).maybeSingle()
      .then(({ data }) => { if (!cancelled) setState({ id: athleteId, row: data || null, loaded: true }); }, () => {});
    return () => { cancelled = true; };
  }, [athleteId]);
  if (!state.loaded || state.id !== athleteId) return null;
  const r = state.row;
  if (!r) {
    return <div className="pf-intake is-pending">Ficha de ingreso: <b>pendiente</b> · al atleta le aparece en su inicio para llenarla.</div>;
  }
  const rows = [
    ["Objetivo", r.goal],
    ["Carrera objetivo", [r.target_race, r.target_date ? fmtDate(r.target_date) : null].filter(Boolean).join(" · ")],
    ["Disponibilidad", r.days_per_week ? `${r.days_per_week} días/semana` : null],
    ["Km por semana", r.weekly_km != null ? `${r.weekly_km} km` : null],
    ["Mejor marca reciente", r.recent_result],
    ["Lesiones", r.injuries],
    ["Salud", r.health_notes],
  ].filter(([, v]) => v);
  return (
    <details className="pf-intake">
      <summary>Ficha de ingreso <span>· consentimiento {fmtDate(r.consent_at)}</span></summary>
      <dl>
        {rows.map(([k, v]) => (
          <React.Fragment key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </React.Fragment>
        ))}
      </dl>
    </details>
  );
}
