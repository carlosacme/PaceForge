import React, { useState, useEffect, useMemo } from "react";
import { classifyStepSection } from "../../lib/intervals";
import { isUnguidedComparison } from "../../lib/registroComparisonView";
import RegistroComparison from "./RegistroComparison";

const STEP_FILTERS = [
  { id: "all", label: "Todos" },
  { id: "warmup", label: "Calentamiento" },
  { id: "race", label: "Carrera" },
  { id: "cooldown", label: "Enfriamiento" },
];

const WorkoutRouteMap = React.lazy(() => import("../WorkoutRouteMap"));

/**
 * Modal 📋 Registro. z-index 10010 (por encima del menú del calendario, 300).
 * “Cómo me sentí” se parte de athlete_notes para no duplicar el RPE en Notas.
 */
export default function WorkoutRegistroModal({
  workout,
  athleteVdot,
  registroLapsLoading,
  registroBlocks,
  registroComparison,
  onClose,
  canComment = false,
  onSaveFeedback = null,
}) {
  const [stepFilter, setStepFilter] = useState("all");
  // Borrador ligado al entreno abierto: al cambiar de entreno (o de comentario
  // guardado) se vuelve a partir de lo guardado, sin efectos que resetean estado.
  const feedbackKey = `${workout?.id ?? ""}|${workout?.coach_feedback ?? ""}`;
  const [draftState, setDraftState] = useState({ key: null, text: "", msg: "" });
  const draftFresh = draftState.key === feedbackKey;
  const feedbackDraft = draftFresh ? draftState.text : String(workout?.coach_feedback || "");
  const feedbackMsg = draftFresh ? draftState.msg : "";
  const setFeedbackDraft = (text) => setDraftState({ key: feedbackKey, text, msg: "" });
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  useEffect(() => {
    setStepFilter("all");
  }, [workout?.id]);

  const comparison = useMemo(() => {
    if (registroComparison && !Array.isArray(registroComparison)) return registroComparison;
    if (Array.isArray(registroBlocks) && registroBlocks.length) {
      return { mode: "matched", blocks: registroBlocks, extra: [], km_splits: [] };
    }
    return registroComparison || null;
  }, [registroComparison, registroBlocks]);

  const unguided = isUnguidedComparison(comparison);
  const allBlocks = comparison?.blocks || [];

  const filteredBlocks = useMemo(() => {
    if (unguided) return [];
    if (stepFilter === "all") return allBlocks;
    return allBlocks.filter((b) => classifyStepSection(b.step_name) === stepFilter);
  }, [allBlocks, stepFilter, unguided]);

  if (!workout) return null;
  const w = workout;
  const feelingMatch = String(w.athlete_notes || "").match(/^Cómo me sentí:\s*(.+)$/m);
  const feelingText = feelingMatch ? feelingMatch[1] : "";
  const notesText = String(w.athlete_notes || "")
    .replace(/^Cómo me sentí:\s*.+$/m, "")
    .trim();
  const hasManualNumbers =
    w.manual_distance_km != null || w.manual_duration_min != null ||
    w.manual_avg_hr != null || w.manual_max_hr != null ||
    w.manual_calories != null;
  // Si hay datos del reloj (actual_*), no mostramos los manual numericos:
  // saldrian en 0 y confunden. Los reales ya se ven en "⌚ Datos del reloj".
  const hasWatchData = !!w.actual_synced_at;

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.6)", zIndex: 10010, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "#fff", borderRadius: 16, padding: 24, maxWidth: 820, width: "100%", maxHeight: "80vh", overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,.3)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
          <div>
            <div style={{ fontSize: ".7em", fontWeight: 800, color: "#0369a1", textTransform: "uppercase", letterSpacing: ".1em" }}>📋 Registro</div>
            <div style={{ fontWeight: 800, color: "#0f172a", marginTop: 4 }}>{w.title}</div>
            {w.scheduled_date ? <div style={{ fontSize: ".82em", color: "#64748b", marginTop: 2 }}>{w.scheduled_date}</div> : null}
          </div>
          <button type="button" onClick={onClose} style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "6px 10px", background: "#fff", color: "#475569", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: ".85em" }}>✕</button>
        </div>
        {canComment && onSaveFeedback ? (
          <div style={{ marginBottom: 14, padding: 12, borderRadius: 12, background: "#fff7ed", border: "1px solid #fed7aa" }}>
            <label htmlFor="coach-feedback" style={{ display: "block", fontWeight: 800, fontSize: ".82em", color: "#9a3412", marginBottom: 6 }}>
              💬 Tu comentario para el atleta
            </label>
            <textarea
              id="coach-feedback"
              value={feedbackDraft}
              onChange={(e) => setFeedbackDraft(e.target.value)}
              rows={3}
              maxLength={1000}
              placeholder="Ej.: Muy parejas las series. En la próxima, recuperación más suave."
              style={{ width: "100%", boxSizing: "border-box", borderRadius: 10, border: "1px solid #e2e8f0", padding: 10, fontFamily: "inherit", fontSize: ".86em", resize: "vertical" }}
            />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10, marginTop: 6 }}>
              {feedbackMsg ? <span role="status" style={{ fontSize: ".78em", fontWeight: 700, color: feedbackMsg.startsWith("✓") ? "#047857" : "#b91c1c" }}>{feedbackMsg}</span> : null}
              <button
                type="button"
                disabled={feedbackSaving || feedbackDraft.trim() === String(w.coach_feedback || "").trim()}
                onClick={async () => {
                  setFeedbackSaving(true);
                  const r = await onSaveFeedback(w, feedbackDraft.trim());
                  setFeedbackSaving(false);
                  // Tras guardar cambia coach_feedback (y la clave): el aviso se
                  // fija con la clave nueva para que se vea.
                  const nextKey = `${w.id}|${r?.ok ? (feedbackDraft.trim() || "") : (w.coach_feedback ?? "")}`;
                  setDraftState({ key: r?.ok ? nextKey : feedbackKey, text: feedbackDraft.trim(), msg: r?.ok ? "✓ Guardado y enviado al atleta" : (r?.error || "No se pudo guardar") });
                }}
                style={{ minHeight: 40, padding: "0 14px", borderRadius: 10, border: "none", background: "#ea580c", color: "#fff", fontFamily: "inherit", fontWeight: 800, fontSize: ".8em", cursor: "pointer" }}
              >
                {feedbackSaving ? "Guardando…" : "Guardar comentario"}
              </button>
            </div>
          </div>
        ) : w.coach_feedback ? (
          <div style={{ marginBottom: 14, padding: 12, borderRadius: 12, background: "#fff7ed", border: "1px solid #fed7aa" }}>
            <div style={{ fontWeight: 800, fontSize: ".82em", color: "#9a3412", marginBottom: 4 }}>💬 Comentario de tu coach</div>
            <div style={{ fontSize: ".9em", color: "#1e293b", lineHeight: 1.5, whiteSpace: "pre-line" }}>{w.coach_feedback}</div>
          </div>
        ) : null}
        <div style={{ fontSize: ".92em", color: "#334155", lineHeight: 1.6, borderTop: "1px solid #f1f5f9", paddingTop: 14 }}>
          {!hasWatchData && hasManualNumbers && (
            <>
              <div><strong>Distancia:</strong> {w.manual_distance_km != null ? `${w.manual_distance_km} km` : "—"}</div>
              <div><strong>Duración:</strong> {w.manual_duration_min != null ? `${w.manual_duration_min} min` : "—"}</div>
              <div><strong>FC prom/máx:</strong> {w.manual_avg_hr != null ? w.manual_avg_hr : "—"} / {w.manual_max_hr != null ? w.manual_max_hr : "—"} lpm</div>
              <div><strong>Calorías:</strong> {w.manual_calories != null ? w.manual_calories : "—"}</div>
            </>
          )}
          {feelingText ? <div><strong>Cómo se sintió:</strong> {feelingText}</div> : null}
          {notesText ? <div><strong>Notas:</strong> {notesText}</div> : null}
          {w.completed_at ? <div><strong>Completado:</strong> {new Date(w.completed_at).toLocaleString("es-CO")}</div> : null}
          {w.actual_synced_at ? (
            <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid #e2e8f0" }}>
              <div style={{ fontWeight: 800, color: "#0f172a", marginBottom: 5 }}>⌚ Datos del reloj</div>
              <div><strong>Distancia:</strong> {w.total_km != null ? `${w.total_km} km plan` : "—"} → {w.actual_distance_km != null ? `${w.actual_distance_km} km real` : "—"}</div>
              <div><strong>Duración:</strong> {w.duration_min != null ? `${w.duration_min} min plan` : "—"} → {w.actual_duration_min != null ? `${w.actual_duration_min} min real` : "—"}</div>
              <div><strong>Ritmo medio real:</strong> {w.actual_avg_pace_s != null ? `${Math.floor(w.actual_avg_pace_s / 60)}:${String(w.actual_avg_pace_s % 60).padStart(2, "0")}/km` : "—"}</div>
              <div><strong>FC prom/máx real:</strong> {w.actual_avg_hr ?? "—"} / {w.actual_max_hr ?? "—"} lpm</div>
              <div><strong>Desnivel:</strong> {w.actual_elevation_m != null ? `${w.actual_elevation_m} m` : "—"}</div>
              <div style={{ color: "#94a3b8", marginTop: 4 }}>Sincronizado del reloj: {new Date(w.actual_synced_at).toLocaleString("es-CO")}</div>
              <React.Suspense fallback={<div style={{ marginTop: 8, color: "#94a3b8", fontSize: ".85em" }}>Cargando mapa…</div>}>
                <WorkoutRouteMap workout={w} />
              </React.Suspense>
              {w.intervals_activity_id ? (
                <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px dashed #e2e8f0" }}>
                  <div style={{ fontWeight: 800, color: "#0f172a", marginBottom: 6 }}>📊 Comparación por bloque</div>
                  <div style={{ fontSize: ".82em", color: "#64748b", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 10px", marginBottom: 8, lineHeight: 1.5 }}>
                    El ritmo planificado se deriva del esfuerzo objetivo de cada bloque y del VDOT actual del atleta{athleteVdot ? ` (VDOT ${athleteVdot})` : ""}. Es una referencia para interpretar la ejecución, no un objetivo exacto que se haya prescrito en tiempo.
                  </div>
                  {registroLapsLoading ? (
                    <div style={{ color: "#64748b" }}>Cargando bloques…</div>
                  ) : (unguided || allBlocks.length ? (
                    <>
                    {!unguided ? (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                      {STEP_FILTERS.map((f) => {
                        const selected = stepFilter === f.id;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setStepFilter(f.id)}
                            style={{
                              padding: "5px 11px",
                              borderRadius: 999,
                              border: selected ? "2px solid #0d9488" : "1px solid #e2e8f0",
                              background: selected ? "rgba(13,148,136,.1)" : "#f8fafc",
                              color: selected ? "#0d9488" : "#475569",
                              fontWeight: selected ? 800 : 600,
                              cursor: "pointer",
                              fontFamily: "inherit",
                              fontSize: ".74em",
                            }}
                          >
                            {f.label}
                          </button>
                        );
                      })}
                    </div>
                    ) : null}
                    {unguided || filteredBlocks.length ? (
                      <RegistroComparison
                        key={stepFilter}
                        comparison={comparison}
                        blocks={unguided ? [] : filteredBlocks}
                        chartBlocks={unguided ? [] : filteredBlocks}
                      />
                    ) : (
                      <div style={{ color: "#94a3b8" }}>No hay bloques de este tipo</div>
                    )}
                    </>
                  ) : (
                    <div style={{ color: "#94a3b8" }}>No hay datos por bloque para esta actividad</div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (w.done ? (
            <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid #e2e8f0", color: "#94a3b8" }}>
              ⌚ Aún no llegan los datos del reloj. Si el atleta marcó «hecho» antes de que su reloj sincronizara, se completan solos cuando la actividad llegue a intervals.icu (o al tocar «Sincronizar reloj» en su app).
            </div>
          ) : null)}
        </div>
      </div>
    </div>
  );
}
