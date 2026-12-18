import { workoutPrecision, precisionText } from "../../lib/workoutPrecision";
import React, { useState, useEffect, useMemo } from "react";
import { classifyStepSection } from "../../lib/intervals";
import { isUnguidedComparison } from "../../lib/registroComparisonView";
import RegistroComparison from "./RegistroComparison";
import Icon from "../shared/Icon";
import ShareWorkoutModal from "../shared/ShareWorkoutModal";
import { registroHeroStats, formatRegistroDate } from "../../lib/registroHero";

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
  athleteName = "",
}) {
  const [stepFilter, setStepFilter] = useState("all");
  const [tab, setTab] = useState({ id: null, forWorkout: null });
  const [sharing, setSharing] = useState(false);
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
  const precision = useMemo(() => workoutPrecision(comparison), [comparison]);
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

  const hasComparison = Boolean(w.intervals_activity_id);
  const defaultTab = hasComparison ? "entreno" : "datos";
  const activeTab = tab.forWorkout === w.id && tab.id ? tab.id : defaultTab;
  const pickTab = (id) => setTab({ id, forWorkout: w.id });
  const hero = registroHeroStats(w);
  const hasComment = Boolean(String(w.coach_feedback || "").trim());
  const TABS = [
    { id: "entreno", label: "Entreno", icon: "chart" },
    { id: "datos", label: "Mapa y datos", icon: "run" },
    { id: "comentarios", label: canComment ? "Comentario" : "Coach", icon: "chat", dot: hasComment && !canComment },
  ];

  const commentPanel = canComment && onSaveFeedback ? (
    <div style={{ padding: 16, borderRadius: 14, background: "#fff7ed", border: "1px solid #fed7aa" }}>
      <label htmlFor="coach-feedback" style={{ display: "block", fontWeight: 800, fontSize: ".9em", color: "#9a3412", marginBottom: 8 }}>
        Tu comentario para {athleteName ? athleteName.split(" ")[0] : "el atleta"}
      </label>
      <textarea
        id="coach-feedback"
        value={feedbackDraft}
        onChange={(e) => setFeedbackDraft(e.target.value)}
        rows={4}
        maxLength={1000}
        placeholder="Ej.: Muy parejas las series. En la próxima, recuperación más suave."
        style={{ width: "100%", boxSizing: "border-box", borderRadius: 10, border: "1px solid #e2e8f0", padding: 12, fontFamily: "inherit", fontSize: ".92em", resize: "vertical", background: "#fff" }}
      />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
        {feedbackMsg ? <span role="status" style={{ fontSize: ".8em", fontWeight: 700, color: feedbackMsg.startsWith("✓") ? "#047857" : "#b91c1c" }}>{feedbackMsg}</span> : null}
        <button
          type="button"
          className="pf-btn-primary"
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
        >
          {feedbackSaving ? "Guardando…" : "Guardar y enviar"}
        </button>
      </div>
    </div>
  ) : hasComment ? (
    <div style={{ padding: 16, borderRadius: 14, background: "#fff7ed", border: "1px solid #fed7aa" }}>
      <div style={{ fontWeight: 800, fontSize: ".9em", color: "#9a3412", marginBottom: 6 }}>Comentario de tu coach</div>
      <div style={{ fontSize: "1em", color: "#1e293b", lineHeight: 1.55, whiteSpace: "pre-line" }}>{w.coach_feedback}</div>
    </div>
  ) : (
    <div style={{ color: "#64748b", fontSize: ".9em", padding: "18px 4px" }}>Tu coach aún no ha comentado este entreno.</div>
  );

  const comparisonPanel = !hasComparison ? (
    <div style={{ color: "#64748b", fontSize: ".9em", padding: "18px 4px", lineHeight: 1.5 }}>
      {w.actual_synced_at
        ? "Esta actividad no trae el detalle por bloques."
        : "⌚ Aún no llegan los datos del reloj. Si el atleta marcó «hecho» antes de que su reloj sincronizara, se completan solos cuando la actividad llegue a intervals.icu (o al tocar «Sincronizar reloj» en su app)."}
    </div>
  ) : registroLapsLoading ? (
    <div style={{ color: "#64748b", padding: "18px 4px" }}>Cargando bloques…</div>
  ) : (unguided || allBlocks.length ? (
    <>
      {precision ? (
        <div className={`pf-precision ${precision.pct >= 80 ? "is-good" : precision.pct >= 50 ? "is-mid" : "is-low"}`}>
          <b>Precisión {precision.pct} %</b>
          <span>{precisionText(precision)}</span>
        </div>
      ) : null}
      {!unguided ? (
        <div className="pf-seg" role="group" aria-label="Filtrar bloques" style={{ marginBottom: 12, maxWidth: "100%", overflowX: "auto" }}>
          {STEP_FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={stepFilter === f.id} onClick={() => setStepFilter(f.id)}>{f.label}</button>
          ))}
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
      <div style={{ fontSize: ".76em", color: "#94a3b8", marginTop: 10, lineHeight: 1.5 }}>
        Ritmo objetivo según el esfuerzo de cada bloque y el VDOT del atleta{athleteVdot ? ` (${athleteVdot})` : ""}: es una referencia para leer la ejecución.
      </div>
    </>
  ) : (
    <div style={{ color: "#94a3b8", padding: "18px 4px" }}>No hay datos por bloque para esta actividad</div>
  ));

  const row = (label, value) => (value ? (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 0", borderBottom: "1px solid #f1f5f9" }}>
      <span style={{ color: "#64748b" }}>{label}</span>
      <span style={{ color: "#0f172a", fontWeight: 700, textAlign: "right" }}>{value}</span>
    </div>
  ) : null);

  const dataPanel = (
    <div style={{ fontSize: ".92em" }}>
      {w.actual_synced_at ? (
        <React.Suspense fallback={<div style={{ marginBottom: 8, color: "#94a3b8", fontSize: ".85em" }}>Cargando mapa…</div>}>
          <WorkoutRouteMap workout={w} vdot={athleteVdot} athleteName={athleteName} />
        </React.Suspense>
      ) : null}
      <div style={{ marginTop: 6 }}>
        {row("Cómo se sintió", feelingText)}
        {row("Notas del atleta", notesText)}
        {!hasWatchData && hasManualNumbers ? (
          <>
            {row("Distancia (manual)", w.manual_distance_km != null ? `${w.manual_distance_km} km` : null)}
            {row("Duración (manual)", w.manual_duration_min != null ? `${w.manual_duration_min} min` : null)}
            {row("FC prom / máx (manual)", w.manual_avg_hr != null || w.manual_max_hr != null ? `${w.manual_avg_hr ?? "—"} / ${w.manual_max_hr ?? "—"} lpm` : null)}
            {row("Calorías (manual)", w.manual_calories != null ? String(w.manual_calories) : null)}
          </>
        ) : null}
        {row("Plan", [w.total_km != null ? `${w.total_km} km` : null, w.duration_min != null ? `${w.duration_min} min` : null].filter(Boolean).join(" · "))}
        {row("Desnivel", w.actual_elevation_m != null ? `${w.actual_elevation_m} m` : null)}
        {row("Hora de inicio", w.completed_at ? new Date(w.completed_at).toLocaleString("es-CO") : null)}
        {row("Sincronizado del reloj", w.actual_synced_at ? new Date(w.actual_synced_at).toLocaleString("es-CO") : null)}
      </div>
    </div>
  );

  return (
    <div className="pf-reg-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="pf-reg-sheet" role="dialog" aria-modal="true" aria-label={`Registro: ${w.title || "entreno"}`}>
        <div className="pf-reg-hero">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: ".72em", fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase", color: "#fdba74" }}>
                Registro{w.scheduled_date ? ` · ${formatRegistroDate(w.scheduled_date)}` : ""}
              </div>
              <div style={{ fontSize: "1.45em", fontWeight: 900, color: "#fff", marginTop: 4, lineHeight: 1.2, overflowWrap: "anywhere" }}>{w.title}</div>
              {athleteName ? <div style={{ color: "#cbd5e1", fontSize: ".86em", marginTop: 2 }}>{athleteName}</div> : null}
            </div>
            <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
              {w.done ? (
                <button type="button" onClick={() => setSharing(true)} className="pf-reg-hero-btn" aria-label="Compartir entreno">
                  <Icon name="upload" size={17} /><span className="pf-reg-hide-sm">Compartir</span>
                </button>
              ) : null}
              <button type="button" onClick={onClose} className="pf-reg-hero-btn" aria-label="Cerrar">
                <Icon name="x" size={18} />
              </button>
            </div>
          </div>
          {hero.length ? (
            <div className="pf-reg-stats">
              {hero.map((st) => (
                <div key={st.label} className="pf-reg-stat">
                  <div className="pf-reg-stat-label">{st.label}</div>
                  <div className="pf-reg-stat-value pf-num">{st.value}{st.unit ? <span className="pf-reg-stat-unit"> {st.unit}</span> : null}</div>
                  {st.sub ? <div className="pf-reg-stat-sub">{st.sub}</div> : null}
                </div>
              ))}
            </div>
          ) : null}
          {hasComment && !canComment && activeTab !== "comentarios" ? (
            <button type="button" onClick={() => pickTab("comentarios")} className="pf-reg-coach-note">
              <Icon name="chat" size={16} /> Tu coach comentó este entreno · Ver
            </button>
          ) : null}
        </div>
        <div className="pf-reg-tabs">
          <div className="pf-seg" role="group" aria-label="Secciones del registro" style={{ width: "100%", overflowX: "auto" }}>
            {TABS.map((t) => (
              <button key={t.id} type="button" aria-pressed={activeTab === t.id} onClick={() => pickTab(t.id)} style={{ flex: "1 1 0", whiteSpace: "nowrap" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <Icon name={t.icon} size={15} /> {t.label}
                  {t.dot ? <span aria-label="nuevo" style={{ width: 7, height: 7, borderRadius: 99, background: "#ea580c" }} /> : null}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="pf-reg-body">
          {activeTab === "entreno" ? comparisonPanel : activeTab === "datos" ? dataPanel : commentPanel}
        </div>
      </div>
      {sharing ? <ShareWorkoutModal workout={w} vdot={athleteVdot} athleteName={athleteName} onClose={() => setSharing(false)} /> : null}
    </div>
  );
}
