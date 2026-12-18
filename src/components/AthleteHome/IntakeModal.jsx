import React, { useState } from "react";
import Icon from "../shared/Icon";
import { supabase } from "../../lib/supabase";
import { CONSENT_TEXT, GOALS, intakeRow, validateIntake } from "../../lib/intake";

const field = { width: "100%", boxSizing: "border-box", borderRadius: 10, border: "1px solid #cbd5e1", padding: "10px 12px", fontFamily: "inherit", fontSize: ".9em" };
const label = { fontSize: ".78em", fontWeight: 800, color: "#475569", marginBottom: 4, display: "block" };
const err = { fontSize: ".74em", color: "#b91c1c", marginTop: 3 };

/** Ficha de ingreso: objetivo, disponibilidad, historial y consentimiento. */
export default function IntakeModal({ athleteId, initial = null, onClose, onSaved, notify }) {
  const [f, setF] = useState(() => ({
    goal: initial?.goal || "",
    target_race: initial?.target_race || "",
    target_date: initial?.target_date || "",
    days_per_week: initial?.days_per_week ? String(initial.days_per_week) : "",
    weekly_km: initial?.weekly_km != null ? String(initial.weekly_km) : "",
    recent_result: initial?.recent_result || "",
    injuries: initial?.injuries || "",
    health_notes: initial?.health_notes || "",
    consent: Boolean(initial?.consent_at),
  }));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  const save = async () => {
    const e = validateIntake(f);
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    const { error } = await supabase.from("athlete_intake").upsert(intakeRow(athleteId, f), { onConflict: "athlete_id" });
    setSaving(false);
    if (error) {
      notify?.(`No se pudo guardar: ${error.message}`);
      return;
    }
    notify?.("Ficha guardada. Tu coach ya la puede ver.");
    onSaved?.();
    onClose?.();
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.55)", zIndex: 10060, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}>
      <div role="dialog" aria-modal="true" aria-label="Ficha de ingreso" style={{ width: "min(96vw, 520px)", maxHeight: "94vh", background: "#fff", borderRadius: 18, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "14px 16px", borderBottom: "1px solid #e2e8f0" }}>
          <div>
            <div style={{ fontWeight: 900, color: "#0f172a" }}>Tu ficha de ingreso</div>
            <div style={{ fontSize: ".78em", color: "#64748b" }}>2 minutos. Le sirve a tu coach para armar tu plan.</div>
          </div>
          <button type="button" className="pf-btn" aria-label="Cerrar" onClick={onClose} style={{ width: 40, padding: 0 }}><Icon name="x" size={16} /></button>
        </div>
        <div style={{ padding: 16, overflowY: "auto", display: "grid", gap: 14 }}>
          <div>
            <span style={label}>¿Cuál es tu objetivo principal? *</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {GOALS.map((g) => (
                <button key={g} type="button" aria-pressed={f.goal === g} onClick={() => setF((p) => ({ ...p, goal: g }))}
                  style={{ padding: "8px 12px", borderRadius: 999, cursor: "pointer", fontFamily: "inherit", fontSize: ".82em", fontWeight: 700,
                    border: f.goal === g ? "2px solid #ea580c" : "1px solid #e2e8f0", background: f.goal === g ? "#fff7ed" : "#fff", color: "#0f172a" }}>
                  {g}
                </button>
              ))}
            </div>
            {errors.goal ? <div style={err}>{errors.goal}</div> : null}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <label><span style={label}>Carrera objetivo</span><input style={field} value={f.target_race} onChange={set("target_race")} placeholder="Ej: Media de Bogotá" /></label>
            <label><span style={label}>Fecha</span><input style={field} type="date" value={f.target_date} onChange={set("target_date")} />{errors.target_date ? <div style={err}>{errors.target_date}</div> : null}</label>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <label><span style={label}>Días por semana para entrenar *</span><input style={field} type="number" min="1" max="7" inputMode="numeric" value={f.days_per_week} onChange={set("days_per_week")} />{errors.days_per_week ? <div style={err}>{errors.days_per_week}</div> : null}</label>
            <label><span style={label}>Km por semana hoy</span><input style={field} type="number" min="0" max="300" inputMode="numeric" value={f.weekly_km} onChange={set("weekly_km")} />{errors.weekly_km ? <div style={err}>{errors.weekly_km}</div> : null}</label>
          </div>
          <label><span style={label}>Tu mejor marca reciente (distancia y tiempo)</span><input style={field} value={f.recent_result} onChange={set("recent_result")} placeholder="Ej: 10K en 52:30 (octubre)" /></label>
          <label><span style={label}>Lesiones de los últimos 2 años</span><textarea style={field} rows={2} value={f.injuries} onChange={set("injuries")} placeholder="Ej: fascitis plantar en 2025, ya recuperada" /></label>
          <label><span style={label}>Algo de salud que tu coach deba saber</span><textarea style={field} rows={2} value={f.health_notes} onChange={set("health_notes")} placeholder="Opcional: condiciones, medicamentos, restricciones" /></label>
          <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: ".8em", color: "#334155", lineHeight: 1.45, background: "#f8fafc", borderRadius: 10, padding: 10 }}>
            <input type="checkbox" checked={f.consent} onChange={set("consent")} style={{ marginTop: 3, width: 18, height: 18, flexShrink: 0 }} />
            <span>{CONSENT_TEXT}</span>
          </label>
          {errors.consent ? <div style={err}>{errors.consent}</div> : null}
        </div>
        <div style={{ padding: "12px 16px", borderTop: "1px solid #e2e8f0", display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="pf-btn" onClick={onClose}>Después</button>
          <button type="button" className="pf-btn-primary" disabled={saving} onClick={save}>{saving ? "Guardando…" : "Guardar ficha"}</button>
        </div>
      </div>
    </div>
  );
}
