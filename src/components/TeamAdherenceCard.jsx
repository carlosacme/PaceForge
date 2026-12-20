import React, { useMemo } from "react";
import { athleteAdherence } from "../../lib/teamAdherence.js";
import { summaryWeekRanges } from "../../lib/weekStats.js";

const addDays = (ymd, n) => {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
};
const fmt = (ymd) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es", { day: "numeric", month: "short" });
};
const color = (pct) => (pct >= 85 ? "#16a34a" : pct >= 70 ? "#d97706" : "#dc2626");

/**
 * Lo mismo que el aviso del domingo «Cumplimiento · últimas 4 semanas», visible
 * en el inicio del coach (el aviso lleva aquí). Usa las semanas ya cerradas.
 */
export default function TeamAdherenceCard({ athletes, history, todayYmd, onOpenAthlete }) {
  const data = useMemo(() => {
    if (!Array.isArray(history) || !todayYmd) return null;
    const { closedTo } = summaryWeekRanges(todayYmd);
    const fromYmd = addDays(closedTo, -27);
    const list = athleteAdherence(history, { fromYmd, toYmd: closedTo });
    if (!list.length) return null;
    const done = list.reduce((s, r) => s + r.done, 0);
    const total = list.reduce((s, r) => s + r.total, 0);
    return { list, done, total, team: Math.round((done / total) * 100), fromYmd, toYmd: closedTo };
  }, [history, todayYmd]);

  if (!data) return null;
  const byId = new Map((athletes || []).map((a) => [String(a.id), a]));
  return (
    <section id="coach-adherence" className="pf-adherence" aria-label="Cumplimiento de las últimas 4 semanas">
      <div className="pf-adherence-head">
        <div>
          <div className="t">📊 Cumplimiento · últimas 4 semanas</div>
          <div className="s">{fmt(data.fromYmd)} – {fmt(data.toYmd)} · entrenos hechos sobre planeados</div>
        </div>
        <div className="team" style={{ color: color(data.team) }}>{data.team} %<span>{data.done}/{data.total}</span></div>
      </div>
      <div className="pf-adherence-list">
        {[...data.list].reverse().map((r) => {
          const a = byId.get(r.athleteId);
          return (
            <button key={r.athleteId} type="button" className="row" onClick={() => a && onOpenAthlete?.(a)} disabled={!a}>
              <span className="n">{a?.name || "Atleta"}</span>
              <span className="bar"><i style={{ width: `${r.pct}%`, background: color(r.pct) }} /></span>
              <span className="p" style={{ color: color(r.pct) }}>{r.pct} %</span>
              <span className="c">{r.done}/{r.total}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
