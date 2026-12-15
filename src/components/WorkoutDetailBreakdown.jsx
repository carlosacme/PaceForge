import React, { useMemo } from "react";
import { getWorkoutDetailGroups, formatDetailStepAmount } from "../lib/intervals";
import { athleteVisibleWorkoutDescription, stripTestTimeGoalFromDescription, stripTestTimeGoalsFromStructure } from "../lib/enrichPace";
import { kindBadge } from "../lib/registroComparisonView";
import {
  computeWorkoutTotals,
  stepAmounts,
  stepTone,
  formatDurationShort,
  formatKmShort,
  STEP_TONES as TONES,
} from "../lib/workoutTotals";
import IntensityProfile from "./shared/IntensityProfile";

/**
 * Desglose del entreno: resumen (distancia / duración / trabajo calculados
 * desde los pasos), perfil de intensidad y PASOS con repeticiones agrupadas
 * vía groupRepeats. Vive dentro de WorkoutDetailSheet (atleta y coach).
 *
 * stripDescriptionPaces: solo el calendario del atleta. El coach comparte
 * esta hoja y debe ver workouts.description cruda (con /km de biblioteca).
 */


/** "6:06-5:33" -> "5:33–6:06" (rango ascendente, guion largo). */
function prettyPace(pace) {
  const s = String(pace || "").replace(/\/km/i, "").trim();
  const parts = s.split(/\s*[-–]\s*/).filter(Boolean);
  if (parts.length !== 2) return s;
  const toS = (p) => { const [m, x] = p.split(":").map(Number); return m * 60 + (x || 0); };
  const [a, b] = parts;
  return toS(a) <= toS(b) ? `${a}–${b}` : `${b}–${a}`;
}

/** Cantidad principal + estimación secundaria ("15 min · ≈ 2.6 km"). */
function amountLine(step) {
  const main = formatDetailStepAmount(step);
  const a = stepAmounts(step);
  const hasDist = step?.distKm != null && Number(step.distKm) > 0;
  const extra = a.estimated
    ? (hasDist ? (a.secs ? `≈ ${formatDurationShort(a.secs)}` : "") : (a.km ? `≈ ${formatKmShort(a.km)}` : ""))
    : "";
  return [main, extra].filter(Boolean).join(" · ");
}

function Stat({ label, value }) {
  return (
    <div style={{ background: "#f6f7f9", borderRadius: 12, padding: "9px 11px", minWidth: 0 }}>
      <div style={{ fontSize: ".7em", color: "#475569", fontWeight: 600 }}>{label}</div>
      <div style={{ fontSize: "1.05em", fontWeight: 800, color: "#0f172a", whiteSpace: "nowrap" }}>{value || "—"}</div>
    </div>
  );
}

export default function WorkoutDetailBreakdown({ workout, vdot = 42.5, stripDescriptionPaces = false }) {
  const { hasStructure, groups } = useMemo(
    () => {
      const structure = stripTestTimeGoalsFromStructure(
        workout?.title,
        workout?.structure ?? workout?.workout_structure,
      );
      return getWorkoutDetailGroups({ ...workout, structure }, vdot);
    },
    [workout, vdot],
  );
  const totals = useMemo(() => computeWorkoutTotals(groups), [groups]);

  const generalDescription = (
    stripDescriptionPaces
      ? athleteVisibleWorkoutDescription(workout?.title, workout?.description || "")
      : stripTestTimeGoalFromDescription(workout?.title, workout?.description || "")
  ).trim();
  const title = String(workout?.title || "Entrenamiento").trim();

  // Preferir lo calculado desde los pasos; la fila solo como respaldo.
  const storedKm = Number(workout?.total_km) > 0 ? Number(workout.total_km) : null;
  const storedMin = Number(workout?.duration_min) > 0 ? Number(workout.duration_min) : null;
  const kmText = totals.totalKm ? formatKmShort(totals.totalKm) : (storedKm ? `${storedKm} km` : "");
  const durText = totals.totalSecs ? formatDurationShort(totals.totalSecs) : (storedMin ? formatDurationShort(storedMin * 60) : "");
  const workText = totals.workKm > 0.05 ? formatKmShort(totals.workKm) : "";

  let stepNumber = 0;

  const renderStepRow = (step, { inRepeat = false } = {}) => {
    const n = inRepeat ? null : ++stepNumber;
    const tone = TONES[stepTone(step)] || TONES.easy;
    const pace = step?.pace ? prettyPace(step.pace) : "";
    const badge = kindBadge({
      kind: step?.kind,
      target_zone: step?.zone || step?.target_zone,
      step_name: step?.label,
      target_effort: step?.pace,
      description: step?.description,
    });
    const label = step?.description || step?.label || "Paso";
    const hideIntervaloRojo = /intervalo/i.test(String(step?.label || "")) && badge.key !== "fast";
    const heading = hideIntervaloRojo ? label : (step?.label || label);
    const showBadge = step?.kind && step.kind !== "warmup" && step.kind !== "cooldown";
    const sub = [amountLine(step), step?.targetHr].filter(Boolean).join(" · ");
    // La descripción solo se muestra si aporta algo: se omite cuando repite la
    // distancia ("1km"), el código WU/CD o el ritmo ya visible a la derecha.
    const d = String(step?.description || "").trim();
    const redundant = !d || d === heading || /^(WU|CD)$/i.test(d)
      || /^\d+(?:\.\d+)?\s*(?:km|m)$/i.test(d)
      || /^rec\b[\s\d:\-–/km]*$/i.test(d);
    const extraDesc = redundant ? "" : d;
    return (
      <div
        key={`${n ?? "r"}-${step?.label}-${sub}`}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: inRepeat ? "10px 0" : 12,
          background: inRepeat ? "transparent" : "#fff",
          border: inRepeat ? "none" : "1px solid #e5e7eb",
          borderRadius: inRepeat ? 0 : 14,
          minWidth: 0,
        }}
      >
        {n != null ? (
          <div style={{ width: 34, height: 34, borderRadius: 10, background: tone.bg, color: tone.fg, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, flexShrink: 0 }}>
            {n}
          </div>
        ) : null}
        <div style={{ flex: "1 1 auto", minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: ".86em", color: "#0f172a", lineHeight: 1.3, wordBreak: "break-word" }}>
            {showBadge ? (
              <span style={{ display: "inline-block", marginRight: 6, fontSize: ".72em", fontWeight: 800, letterSpacing: ".05em", padding: "2px 7px", borderRadius: 999, background: badge.bg, color: badge.fg, verticalAlign: "middle" }}>
                {badge.text}
              </span>
            ) : null}
            {heading}
          </div>
          {sub ? <div style={{ marginTop: 2, fontSize: ".76em", color: "#475569" }}>{sub}</div> : null}
          {extraDesc ? <div style={{ marginTop: 2, fontSize: ".72em", color: "#64748b", wordBreak: "break-word" }}>{extraDesc}</div> : null}
        </div>
        {pace ? (
          <div style={{ textAlign: "right", flexShrink: 0 }}>
            <div style={{ fontWeight: 800, fontSize: ".88em", color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>{pace}</div>
            <div style={{ fontSize: ".68em", color: "#475569" }}>min/km</div>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div style={{ minWidth: 0, maxWidth: "100%" }}>
      <div style={{ fontWeight: 800, fontSize: "1.15em", color: "#0f172a", lineHeight: 1.2, marginBottom: 10 }}>
        {title}
      </div>

      {(kmText || durText) ? (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${workText ? 3 : 2}, minmax(0, 1fr))`, gap: 8, marginBottom: 12 }}>
          <Stat label="Distancia" value={kmText ? `${totals.totalKm && !totals.complete ? "≈ " : ""}${kmText}` : ""} />
          <Stat label="Duración est." value={durText} />
          {workText ? <Stat label="Trabajo" value={workText} /> : null}
        </div>
      ) : null}

      {hasStructure && totals.segments.length > 1 ? (
        <div style={{ marginBottom: 14 }}>
          <IntensityProfile segments={totals.segments} />
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 6, fontSize: ".68em", color: "#475569", fontWeight: 600 }}>
            {Object.entries(TONES)
              .filter(([k]) => totals.segments.some((s) => s.tone === k))
              .map(([k, t]) => (
                <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <i style={{ width: 9, height: 9, borderRadius: 3, background: t.bar, display: "inline-block" }} />
                  {t.label}
                </span>
              ))}
          </div>
        </div>
      ) : null}

      {generalDescription ? (
        <div style={{ fontSize: ".8em", color: "#334155", lineHeight: 1.5, marginBottom: 12, padding: "10px 12px", borderRadius: 10, background: "#f6f7f9", whiteSpace: "pre-line", wordBreak: "break-word" }}>
          {generalDescription}
        </div>
      ) : null}

      {!hasStructure ? (
        <div style={{ fontSize: ".8em", color: "#64748b", lineHeight: 1.45 }}>
          {kmText || durText
            ? "Sesión simple sin desglose de pasos."
            : "Este entrenamiento no tiene estructura detallada."}
        </div>
      ) : (
        <>
          <div style={{ fontSize: ".68em", letterSpacing: ".12em", textTransform: "uppercase", fontWeight: 800, color: "#0f766e", marginBottom: 8 }}>
            Pasos
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {groups.map((g, gi) => {
              if (g.type === "repeat") {
                const headerNum = ++stepNumber;
                const rt = totals.repeatTotals.get(gi) || {};
                const sum = [rt.km ? formatKmShort(rt.km) : "", rt.secs ? `≈ ${formatDurationShort(rt.secs)} en total` : ""].filter(Boolean).join(" · ");
                return (
                  <div key={`rep-${gi}`} style={{ background: "#fff", border: "1.5px solid #fdba74", borderRadius: 14, overflow: "hidden" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", background: "#fff7ed" }}>
                      <div style={{ width: 34, height: 34, borderRadius: 10, background: "#ea580c", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, flexShrink: 0 }}>
                        {headerNum}
                      </div>
                      <div style={{ flex: "1 1 auto", minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: ".86em", color: "#9a3412" }}>Repetir {g.reps} veces</div>
                        {sum ? <div style={{ fontSize: ".74em", color: "#7c2d12" }}>{sum}</div> : null}
                      </div>
                      <div style={{ fontWeight: 800, fontSize: "1.2em", color: "#9a3412" }}>{g.reps}×</div>
                    </div>
                    <div style={{ padding: "0 12px 2px" }}>
                      {(g.steps || []).map((s, si) => (
                        <div key={si} style={{ borderTop: si ? "1px dashed #e5e7eb" : "none" }}>
                          {renderStepRow(s, { inRepeat: true })}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              }
              return renderStepRow(g.step);
            })}
          </div>
        </>
      )}
    </div>
  );
}
