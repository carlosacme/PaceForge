import React, { useMemo } from "react";
import { buildVdotSeries, vdotChartScales, vdotProgressSummary, formatSignedDuration } from "../../lib/vdotProgress";
import { formatRaceTime } from "../../lib/planGenerator";
import { fmtPace } from "../../lib/vdot";

const fmtDate = (t) => new Date(t).toLocaleDateString("es", { day: "numeric", month: "short" });

/**
 * Evolución del VDOT con eje de tiempo real y lo que significa en carrera:
 * tiempos equivalentes y ritmos antes/ahora.
 */
export default function VdotProgressChart({ history }) {
  const series = useMemo(() => buildVdotSeries(history), [history]);
  const sc = useMemo(() => vdotChartScales(series), [series]);
  const sum = useMemo(() => vdotProgressSummary(series), [series]);
  if (!series.length || !sc || !sum) return null;

  const up = sum.delta > 0;
  const flat = sum.delta === 0;
  const tone = flat ? "var(--pf-text-muted)" : up ? "var(--pf-success)" : "var(--pf-danger)";
  const path = series.map((p, i) => `${i ? "L" : "M"}${sc.x(p.t).toFixed(1)},${sc.y(p.vdot).toFixed(1)}`).join(" ");
  const baseY = sc.height - sc.padB;
  const area = series.length > 1 ? `${path} L${sc.x(series[series.length - 1].t).toFixed(1)},${baseY} L${sc.x(series[0].t).toFixed(1)},${baseY} Z` : "";
  const labelIdx = new Set([0, series.length - 1]);
  if (series.length > 2) {
    const best = series.reduce((bi, p, i) => (p.vdot > series[bi].vdot ? i : bi), 0);
    labelIdx.add(best);
  }

  return (
    <div style={{ marginBottom: 14, padding: "14px 14px 12px", background: "#fff", borderRadius: 14, border: "1px solid var(--pf-border)" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: ".7em", color: "var(--pf-text-faint)", fontWeight: 800, letterSpacing: ".06em", textTransform: "uppercase" }}>Evolución del VDOT</div>
          <div className="pf-num" style={{ fontSize: "1.6em", fontWeight: 900, color: "var(--pf-text)", lineHeight: 1.1 }}>
            {sum.last.toFixed(1)}
            {series.length > 1 ? (
              <span style={{ fontSize: ".5em", fontWeight: 800, color: tone, marginLeft: 8 }}>
                {up ? "▲ +" : flat ? "" : "▼ "}{sum.delta.toFixed(1)} en {sum.days} días
              </span>
            ) : null}
          </div>
        </div>
        <div style={{ fontSize: ".72em", color: "var(--pf-text-faint)" }}>{sum.count} {sum.count === 1 ? "evaluación" : "evaluaciones"}</div>
      </div>

      {series.length > 1 ? (
        <svg viewBox={`0 0 ${sc.width} ${sc.height}`} role="img" aria-label={`VDOT de ${sum.first.toFixed(1)} a ${sum.last.toFixed(1)}`} style={{ width: "100%", height: "auto", display: "block", marginTop: 8 }}>
          {sc.ticks.map((v) => (
            <g key={v}>
              <line x1={sc.padL} x2={sc.width - sc.padR} y1={sc.y(v)} y2={sc.y(v)} stroke="#eef1f5" strokeWidth={1} />
              <text x={sc.padL - 6} y={sc.y(v) + 3} textAnchor="end" fontSize={8} fill="#94a3b8">{v}</text>
            </g>
          ))}
          <path d={area} fill="rgba(234,88,12,.08)" />
          <path d={path} fill="none" stroke="var(--pf-primary)" strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" />
          {series.map((p, i) => (
            <g key={p.id ?? i}>
              <circle cx={sc.x(p.t)} cy={sc.y(p.vdot)} r={i === series.length - 1 ? 4.5 : 3.2} fill={i === series.length - 1 ? "var(--pf-primary)" : "#fff"} stroke="var(--pf-primary)" strokeWidth={1.8}>
                <title>{`${fmtDate(p.t)}: ${p.vdot.toFixed(1)}`}</title>
              </circle>
              {labelIdx.has(i) ? (
                <text x={sc.x(p.t)} y={sc.y(p.vdot) - 8} textAnchor={i === 0 ? "start" : i === series.length - 1 ? "end" : "middle"} fontSize={8.5} fontWeight={800} fill="#9a3412">{p.vdot.toFixed(1)}</text>
              ) : null}
            </g>
          ))}
          <text x={sc.padL} y={sc.height - 8} fontSize={8} fill="#94a3b8">{fmtDate(series[0].t)}</text>
          <text x={sc.width - sc.padR} y={sc.height - 8} textAnchor="end" fontSize={8} fill="#94a3b8">{fmtDate(series[series.length - 1].t)}</text>
        </svg>
      ) : (
        <div style={{ fontSize: ".8em", color: "var(--pf-text-faint)", margin: "8px 0 4px" }}>Con la próxima evaluación verás aquí tu evolución.</div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginTop: 10 }}>
        {sum.races.map((r) => (
          <div key={r.label} style={{ background: "var(--pf-bg-muted)", borderRadius: 10, padding: "8px 10px" }}>
            <div style={{ fontSize: ".66em", color: "var(--pf-text-faint)", fontWeight: 800 }}>{r.label} equivalente</div>
            <div className="pf-num" style={{ fontWeight: 900, color: "var(--pf-text)", fontSize: ".95em" }}>{formatRaceTime(r.now)}</div>
            {series.length > 1 && r.diff ? (
              <div className="pf-num" style={{ fontSize: ".68em", fontWeight: 800, color: r.diff < 0 ? "var(--pf-success)" : "var(--pf-danger)" }}>{formatSignedDuration(r.diff)}</div>
            ) : null}
          </div>
        ))}
      </div>
      {series.length > 1 && sum.paces.length ? (
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 10, fontSize: ".74em", color: "var(--pf-text-muted)" }}>
          {sum.paces.map((p) => (
            <span key={p.label} className="pf-num">
              {p.label}: {fmtPace(p.before)} → <strong style={{ color: "var(--pf-text)" }}>{fmtPace(p.now)}</strong> /km
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
