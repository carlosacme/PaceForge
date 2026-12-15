import React, { useMemo, useState } from "react";
import FormaFatigaLineChart from "../shared/FormaFatigaLineChart";
import CargaSemanaHero from "../shared/CargaSemanaHero";
import KmSemanaBars from "../shared/KmSemanaBars";
import {
  computeFormaFatigaWeeklyPoints,
  computeGarminLoadMetricsFromWorkouts,
  formatDurationMinutesTotal,
  formaFatigaStatusFromPoint,
  styles,
} from "../shared/appShared";

/**
 * Panel FORMA Y FATIGA de la ficha del coach.
 * 0 estados propios: solo lee `workouts` / `loadingWorkouts`.
 * Cálculos en appShared; el chart ya está extraído.
 */
export default function FormaFatigaPanel({ workouts, loadingWorkouts }) {
  const S = styles;
  const formaFatigaPoints = useMemo(() => computeFormaFatigaWeeklyPoints(workouts), [workouts]);
  const formaFatigaChronological = useMemo(() => [...formaFatigaPoints].reverse(), [formaFatigaPoints]);
  const formaFatigaStatus = useMemo(() => formaFatigaStatusFromPoint(formaFatigaPoints[0]), [formaFatigaPoints]);
  const formaFatigaTableRows = useMemo(() => formaFatigaPoints.slice(0, 4), [formaFatigaPoints]);
  const coachGarminLoadMetrics = useMemo(() => computeGarminLoadMetricsFromWorkouts(workouts), [workouts]);
  const [showNumbers, setShowNumbers] = useState(false);

  return (
    <div style={{ order: 6, marginBottom: 24, paddingBottom: 20, borderBottom: "1px solid #e2e8f0" }}>
      <div style={{ fontSize: ".65em", letterSpacing: ".15em", color: "#334155", textTransform: "uppercase", marginBottom: 10 }}>
        FORMA Y FATIGA
      </div>
      {!loadingWorkouts ? (
        <div style={{ ...S.card, marginBottom: 16 }}>
          <CargaSemanaHero
            title="¿Cómo va esta semana?"
            secondPerson={false}
            metrics={coachGarminLoadMetrics}
            formaFatigaStatus={formaFatigaStatus}
          />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(168px, 1fr))", gap: 12, marginTop: 12 }}>
            <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: "14px 12px", background: "#fafafa", gridColumn: "1 / -1", minWidth: 0 }}>
              <div style={{ fontSize: ".72em", color: "#64748b", fontWeight: 700, marginBottom: 6 }}>Ratio carga aguda / crónica (ACWR)</div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                <span style={{ fontSize: "1.35em", fontWeight: 900, fontVariantNumeric: "tabular-nums", color: coachGarminLoadMetrics.ratioIndicatorColor }}>
                  {coachGarminLoadMetrics.hasRatio ? coachGarminLoadMetrics.ratio.toFixed(2) : "—"}
                </span>
                <span style={{ fontSize: ".72em", color: "#64748b" }}>verde = seguro · amarillo = precaución · rojo = sobrecarga</span>
              </div>
              <div style={{ position: "relative", marginTop: 10, height: 14, borderRadius: 7, background: "linear-gradient(90deg, #f59e0b 0%, #f59e0b 40%, #16a34a 40%, #16a34a 65%, #eab308 65%, #eab308 75%, #dc2626 75%, #dc2626 100%)" }}>
                {coachGarminLoadMetrics.hasRatio ? (
                  <div
                    style={{
                      position: "absolute",
                      top: -2,
                      width: 4,
                      height: 18,
                      marginLeft: -2,
                      left: `${coachGarminLoadMetrics.ratioGaugePercent ?? Math.min(100, Math.max(0, (coachGarminLoadMetrics.ratio / 2) * 100))}%`,
                      background: "#0f172a",
                      borderRadius: 2,
                      boxShadow: "0 0 0 2px #fff",
                    }}
                  />
                ) : null}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: ".65em", color: "#94a3b8", marginTop: 4 }}>
                <span>0</span>
                <span>0.8</span>
                <span>1.3</span>
                <span>1.5</span>
                <span>2+</span>
              </div>
            </div>
            <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: "14px 12px", background: "#fafafa" }}>
              <div style={{ fontSize: ".72em", color: "#64748b", fontWeight: 700, marginBottom: 6 }}>Sesiones / semana (prom.)</div>
              <div style={{ fontSize: "1.35em", fontWeight: 900, color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>{coachGarminLoadMetrics.avgSessionsPerWeek.toFixed(1)}</div>
            </div>
            <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: "14px 12px", background: "#fafafa" }}>
              <div style={{ fontSize: ".72em", color: "#64748b", fontWeight: 700, marginBottom: 6 }}>Tiempo total (4 sem)</div>
              <div style={{ fontSize: "1.15em", fontWeight: 900, color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>{formatDurationMinutesTotal(coachGarminLoadMetrics.totalMin4w)}</div>
            </div>
            <div style={{ gridColumn: "1 / -1", border: "1px solid #e2e8f0", borderRadius: 12, padding: "14px 12px", background: "#fafafa" }}>
              <KmSemanaBars metrics={coachGarminLoadMetrics} />
            </div>
          </div>
        </div>
      ) : null}
      {loadingWorkouts ? (
        <div style={{ color: "#64748b", fontSize: ".85em", padding: "12px 0" }}>Cargando datos…</div>
      ) : (
        <>
          <FormaFatigaLineChart chronological={formaFatigaChronological} />
          <button
            type="button"
            onClick={() => setShowNumbers((v) => !v)}
            style={{
              marginTop: 16,
              border: "1px solid #e2e8f0",
              borderRadius: 8,
              padding: "8px 12px",
              background: "#fff",
              color: "#475569",
              fontWeight: 700,
              fontSize: ".78em",
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            {showNumbers ? "Ocultar números" : "Ver números"}
          </button>
          {showNumbers ? (
            <>
              <div style={{ fontSize: ".72em", letterSpacing: ".12em", color: "#475569", textTransform: "uppercase", marginTop: 14, marginBottom: 8 }}>
                Resumen últimas 4 semanas
              </div>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ".8em" }}>
                  <thead>
                    <tr style={{ textAlign: "left", color: "#94a3b8", borderBottom: "1px solid #e2e8f0" }}>
                      <th style={{ padding: "8px 10px", fontWeight: 700 }}>Semana (corte)</th>
                      <th style={{ padding: "8px 10px", fontWeight: 700, color: "#ef4444" }}>Aguda</th>
                      <th style={{ padding: "8px 10px", fontWeight: 700, color: "#3b82f6" }}>Crónica</th>
                      <th style={{ padding: "8px 10px", fontWeight: 700, color: "#22c55e" }}>Forma</th>
                    </tr>
                  </thead>
                  <tbody>
                    {formaFatigaTableRows.map((row) => (
                      <tr key={row.i} style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <td style={{ padding: "8px 10px", color: "#0f172a" }}>
                          {row.label} <span style={{ color: "#64748b", fontSize: ".85em" }}>({row.endYmd})</span>
                        </td>
                        <td style={{ padding: "8px 10px", color: "#fecaca", fontVariantNumeric: "tabular-nums" }}>
                          {row.acute != null ? row.acute.toFixed(1) : "—"}
                        </td>
                        <td style={{ padding: "8px 10px", color: "#bfdbfe", fontVariantNumeric: "tabular-nums" }}>
                          {row.chronic != null ? row.chronic.toFixed(1) : "—"}
                        </td>
                        <td style={{ padding: "8px 10px", color: "#bbf7d0", fontVariantNumeric: "tabular-nums" }}>
                          {row.forma != null ? row.forma.toFixed(1) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
