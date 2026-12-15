import React from "react";
import { STEP_TONES } from "../../lib/workoutTotals";

/** Barras proporcionales al tiempo, alto según intensidad (computeWorkoutTotals().segments). */
export default function IntensityProfile({ segments, height = 48, dark = false }) {
  if (!segments?.length) return null;
  const total = segments.reduce((acc, s) => acc + s.secs, 0) || 1;
  return (
    <div
      role="img"
      aria-label="Perfil de intensidad de la sesión"
      style={{ display: "flex", alignItems: "flex-end", gap: 2, height, width: "100%" }}
    >
      {segments.map((s, i) => (
        <div
          key={i}
          style={{
            flex: `${s.secs / total} 1 0`,
            minWidth: 2,
            height: `${Math.round(s.height * 100)}%`,
            background: s.tone === "recovery" && dark ? "#64748b" : STEP_TONES[s.tone]?.bar || "#cbd5e1",
            borderRadius: "3px 3px 0 0",
          }}
        />
      ))}
    </div>
  );
}
