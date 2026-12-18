/** Ficha de ingreso del atleta (puro): validación y texto del consentimiento. */
export const CONSENT_VERSION = "2026-12";
export const CONSENT_TEXT =
  "Declaro que estoy en condiciones de salud para entrenar. Informaré a mi coach cualquier lesión, dolor o malestar, " +
  "y si tengo dudas sobre mi salud consultaré a un médico antes de entrenar. Entiendo que el plan es una guía y que " +
  "entreno bajo mi propia responsabilidad.";

export const GOALS = [
  "Correr mi primera carrera",
  "Mejorar mi marca",
  "Preparar un maratón o media",
  "Salud y constancia",
  "Volver después de una pausa",
];

export function validateIntake(f) {
  const errors = {};
  if (!f.goal) errors.goal = "Elige tu objetivo";
  const d = Number(f.days_per_week);
  if (!Number.isInteger(d) || d < 1 || d > 7) errors.days_per_week = "Entre 1 y 7 días";
  if (f.weekly_km !== "" && f.weekly_km != null) {
    const k = Number(f.weekly_km);
    if (!Number.isFinite(k) || k < 0 || k > 300) errors.weekly_km = "Entre 0 y 300 km";
  }
  if (f.target_date && !/^\d{4}-\d{2}-\d{2}$/.test(f.target_date)) errors.target_date = "Fecha no válida";
  if (!f.consent) errors.consent = "Debes aceptar para continuar";
  return errors;
}

export function intakeRow(athleteId, f, now = new Date()) {
  const clean = (s) => (String(s || "").trim() ? String(s).trim().slice(0, 600) : null);
  return {
    athlete_id: athleteId,
    goal: clean(f.goal),
    target_race: clean(f.target_race),
    target_date: f.target_date || null,
    days_per_week: Number(f.days_per_week),
    weekly_km: f.weekly_km === "" || f.weekly_km == null ? null : Math.round(Number(f.weekly_km)),
    recent_result: clean(f.recent_result),
    injuries: clean(f.injuries),
    health_notes: clean(f.health_notes),
    consent_version: CONSENT_VERSION,
    consent_at: now.toISOString(),
    updated_at: now.toISOString(),
  };
}
