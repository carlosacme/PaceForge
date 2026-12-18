/**
 * Precisión de un entreno de calidad (puro): % de bloques de trabajo con
 * objetivo de ritmo que quedaron en su zona. Tolerancia: ±2 % del ritmo
 * planeado o ±5 s/km (lo mayor). Bloques incompletos no cuentan.
 */
export function workoutPrecision(comparison) {
  if (!comparison || comparison.mode !== "matched") return null;
  let total = 0;
  let inZone = 0;
  let faster = 0;
  let slower = 0;
  for (const b of comparison.blocks || []) {
    if (b.kind !== "work" || !b.has_objective || b.incomplete || b.no_data) continue;
    if (b.delta_s == null || !(b.planned_pace_s > 0)) continue;
    total += 1;
    const tol = Math.max(5, b.planned_pace_s * 0.02);
    if (Math.abs(b.delta_s) <= tol) inZone += 1;
    else if (b.delta_s < 0) faster += 1;
    else slower += 1;
  }
  if (!total) return null;
  return { pct: Math.round((inZone / total) * 100), inZone, total, faster, slower };
}

export function precisionText(p) {
  if (!p) return "";
  const extra = [p.faster ? `${p.faster} más rápido${p.faster === 1 ? "" : "s"}` : null, p.slower ? `${p.slower} más lento${p.slower === 1 ? "" : "s"}` : null].filter(Boolean).join(", ");
  return `${p.inZone} de ${p.total} bloques en zona${extra ? ` · ${extra}` : ""}`;
}
