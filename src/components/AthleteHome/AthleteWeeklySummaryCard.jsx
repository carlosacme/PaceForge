import React, { useMemo } from "react";
import {
  athleteWeekSummary, weeklySummaryCopy, summaryWeekRanges, rowsInRange, nextWeekPreview, nextWeekSentence,
} from "../../../lib/weekStats.js";
import { colombiaTodayYmd } from "../../../lib/cotDate.js";

const fmt = (ymd) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es", { day: "numeric", month: "short" });
};

/**
 * El resumen del domingo («📬 Tu semana») dentro de la app, con el mismo
 * cálculo del aviso: semana cerrada, comparación con la anterior y lo que viene.
 */
export default function AthleteWeeklySummaryCard({ workouts }) {
  const data = useMemo(() => {
    const today = colombiaTodayYmd();
    const range = summaryWeekRanges(today);
    const rows = Array.isArray(workouts) ? workouts : [];
    const closed = rowsInRange(rows, range.closedFrom, range.closedTo);
    if (!closed.length) return null;
    const summary = athleteWeekSummary(closed, rowsInRange(rows, range.prevFrom, range.prevTo));
    const next = nextWeekPreview(rowsInRange(rows, range.nextFrom, range.nextTo));
    return { range, summary, copy: weeklySummaryCopy(summary), nextText: nextWeekSentence(next) };
  }, [workouts]);

  if (!data) return null;
  const { summary: s, range } = data;
  const delta = Number(s.deltaKm) || 0;
  return (
    <section id="athlete-weekly-summary" className="pf-weekly" aria-label="Resumen de tu semana">
      <div className="pf-weekly-head">
        <div className="t">{data.copy.title}</div>
        <div className="s">{fmt(range.closedFrom)} – {fmt(range.closedTo)}</div>
      </div>
      <div className="pf-weekly-stats">
        <div><b>{Number(s.km).toFixed(1)}</b><span>km corridos</span></div>
        <div><b>{s.done}/{s.total}</b><span>sesiones</span></div>
        <div><b>{s.total ? `${s.pct} %` : "—"}</b><span>cumplimiento</span></div>
        {s.hasPrev ? (
          <div>
            <b className={delta > 0 ? "up" : delta < 0 ? "down" : ""}>{delta > 0 ? "+" : ""}{delta.toFixed(1)}</b>
            <span>km vs anterior</span>
          </div>
        ) : null}
      </div>
      <p className="pf-weekly-body">{data.copy.body}</p>
      <p className="pf-weekly-next">{data.nextText}</p>
    </section>
  );
}
