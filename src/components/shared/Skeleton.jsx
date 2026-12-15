import React from "react";

/**
 * Esqueletos de carga. Reemplazan los "Cargando…" sueltos: el usuario ve la
 * forma de lo que viene y la pantalla no salta cuando llegan los datos.
 */
export function SkeletonBlock({ width = "100%", height = 14, radius = 8, style }) {
  return <span className="pf-skel" aria-hidden="true" style={{ width, height, borderRadius: radius, ...style }} />;
}

export function SkeletonCard({ lines = 3, style }) {
  return (
    <div
      aria-hidden="true"
      style={{ background: "#fff", border: "1px solid var(--pf-border)", borderRadius: 16, padding: 18, display: "grid", gap: 10, ...style }}
    >
      <SkeletonBlock width="45%" height={16} />
      {Array.from({ length: lines }, (_, i) => (
        <SkeletonBlock key={i} width={i === lines - 1 ? "70%" : "100%"} height={12} />
      ))}
    </div>
  );
}

/** Lista de tarjetas con texto accesible para lectores de pantalla. */
export function SkeletonList({ count = 3, lines = 2, label = "Cargando…", style }) {
  return (
    <div role="status" aria-live="polite" style={{ display: "grid", gap: 12, ...style }}>
      <span className="pf-sr-only">{label}</span>
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} lines={lines} />
      ))}
    </div>
  );
}

/** Pantalla completa mientras se descarga una vista o se lee la sesión. */
export function SkeletonScreen({ label = "Cargando…" }) {
  return (
    <div role="status" aria-live="polite" style={{ width: "100%", maxWidth: 720, margin: "0 auto", padding: "24px 16px", display: "grid", gap: 14 }}>
      <span className="pf-sr-only">{label}</span>
      <SkeletonBlock width="40%" height={26} radius={10} />
      <SkeletonBlock width="65%" height={13} />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 6 }}>
        <SkeletonCard lines={1} />
        <SkeletonCard lines={1} />
      </div>
      <SkeletonCard lines={3} />
      <SkeletonCard lines={2} />
    </div>
  );
}
