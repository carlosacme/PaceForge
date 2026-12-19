import React, { useEffect, useState } from "react";
import "./exercises.css";
import { supabase } from "../../lib/supabase";
import { formEvolution } from "../../lib/runningFormHistory";

const fmtDate = (iso) => new Date(iso).toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" });
const TREND = { better: { t: "Mejoró", c: "#166534", bg: "#dcfce7" }, worse: { t: "Empeoró", c: "#991b1b", bg: "#fee2e2" }, same: { t: "Igual", c: "#475569", bg: "#f1f5f9" } };
const DOT = { good: "#16a34a", warn: "#d97706", bad: "#dc2626" };

/**
 * Historial de análisis de técnica de un atleta (atleta y coach).
 * compact: plegable, para el detalle del atleta en el panel del coach.
 */
export default function RunningFormHistory({ athleteId, refreshKey = 0, compact = false }) {
  const [state, setState] = useState({ id: null, rows: [], loaded: false });
  useEffect(() => {
    let cancelled = false;
    if (!athleteId) return undefined;
    supabase.from("running_form_analyses").select("id,created_at,score,metrics,raw")
      .eq("athlete_id", athleteId).order("created_at", { ascending: false }).limit(12)
      .then(({ data, error }) => { if (!cancelled) setState({ id: athleteId, rows: error ? [] : (data || []), loaded: true }); }, () => {});
    return () => { cancelled = true; };
  }, [athleteId, refreshKey]);

  if (!state.loaded || state.id !== athleteId || !state.rows.length) return null;
  const ev = formEvolution(state.rows);
  const body = (
    <div className="pf-formhist">
      {ev.length ? (
        <>
          <div className="k">Evolución desde el {fmtDate(state.rows[state.rows.length - 1].created_at)}</div>
          <div className="pf-formhist-ev">
            {ev.map((e) => (
              <div key={e.id}>
                <span className="l">{e.label}</span>
                <span className="v">{e.from} → <b>{e.to}</b></span>
                <span className="chip" style={{ color: TREND[e.trend].c, background: TREND[e.trend].bg }}>{TREND[e.trend].t}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
      <div className="k">Análisis</div>
      {state.rows.map((r) => (
        <div key={r.id} className="pf-formhist-row">
          <span className="d">{fmtDate(r.created_at)}</span>
          <b className="s">{r.score ?? "—"}</b>
          <span className="m">
            {(r.metrics || []).map((m) => <i key={m.id} title={`${m.label}: ${m.value}`} style={{ background: DOT[m.status] || "#94a3b8" }} />)}
          </span>
        </div>
      ))}
    </div>
  );
  if (!compact) return <div style={{ display: "grid", gap: 8 }}><div style={{ fontWeight: 900 }}>Tu historial</div>{body}</div>;
  return (
    <details className="pf-intake">
      <summary>Técnica en video <span>· {state.rows.length} {state.rows.length === 1 ? "análisis" : "análisis"} · último {state.rows[0].score}/100</span></summary>
      {body}
    </details>
  );
}
