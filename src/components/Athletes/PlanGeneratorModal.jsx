import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { generatePlan, PLAN_DISTANCES, raceTimeForVdot, formatRaceTime } from "../../lib/planGenerator";
import { paceRangeForZone } from "../../lib/vdot";
import { insertAssignedWorkouts, sendWorkoutAssignmentPushToAthlete, formatLocalYMD } from "../shared/appShared";
import WorkoutDetailSheet from "../shared/WorkoutDetailSheet";

const DEFAULT_TIMES = { "5k": "25:00", "10k": "52:00", "21k": "1:55:00", "42k": "4:00:00" };

function nextMonday() {
  const d = new Date();
  const add = ((8 - d.getDay()) % 7) || 7;
  d.setDate(d.getDate() + add);
  return formatLocalYMD(d);
}

const field = {
  minHeight: 42, borderRadius: 10, border: "1px solid #e2e8f0", padding: "0 10px",
  fontFamily: "inherit", fontSize: ".86em", background: "#fff", color: "#0f172a", width: "100%", boxSizing: "border-box",
};
const label = { display: "flex", flexDirection: "column", gap: 4, fontSize: ".74em", fontWeight: 700, color: "#475569", minWidth: 0 };

/**
 * Generador de planes por objetivo para un atleta: distancia + tiempo meta +
 * semanas + días -> vista previa por semana -> asignar con fechas.
 * La lógica vive en src/lib/planGenerator.js.
 */
/** Sugerencia: su nivel actual + ~2 puntos de VDOT, redondeado a 5 s. */
function suggestedTime(distance, currentVdot) {
  if (!(Number(currentVdot) > 0)) return DEFAULT_TIMES[distance];
  const secs = raceTimeForVdot(PLAN_DISTANCES[distance].km * 1000, Number(currentVdot) + 2);
  return formatRaceTime(Math.round(secs / 5) * 5);
}

export default function PlanGeneratorModal({ athlete, coachId, currentVdot, onClose, onAssigned, notify }) {
  const [distance, setDistance] = useState("10k");
  const [targetTime, setTargetTime] = useState(() => suggestedTime("10k", currentVdot));
  const [weeks, setWeeks] = useState(8);
  const [days, setDays] = useState(4);
  const [startDate, setStartDate] = useState(nextMonday);
  const [progress, setProgress] = useState(true);
  const [existing, setExisting] = useState(null);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(null);

  const plan = useMemo(
    () => generatePlan({
      distance, targetTime, weeks, daysPerWeek: days, startDate,
      currentVdot: progress ? currentVdot : null,
    }),
    [distance, targetTime, weeks, days, startDate, progress, currentVdot],
  );

  const byWeek = useMemo(() => {
    if (!plan.ok) return [];
    const m = new Map();
    for (const w of plan.workouts) {
      if (!m.has(w.week)) m.set(w.week, []);
      m.get(w.week).push(w);
    }
    return [...m.entries()].map(([week, list]) => ({
      week, list,
      km: Math.round(list.reduce((a, w) => a + w.total_km, 0) * 10) / 10,
      phase: list[0].phase, deload: list[0].deload,
    }));
  }, [plan]);

  const firstDate = plan.ok ? plan.workouts[0].scheduled_date : null;
  const lastDate = plan.ok ? plan.raceDate : null;

  // Entrenos que ya tiene en esas fechas: se avisa, no se borra nada.
  useEffect(() => {
    let cancelled = false;
    if (!athlete?.id || !firstDate || !lastDate) return undefined;
    supabase
      .from("workouts")
      .select("id", { count: "exact", head: true })
      .eq("athlete_id", athlete.id)
      .gte("scheduled_date", firstDate)
      .lte("scheduled_date", lastDate)
      .then(({ count, error }) => { if (!cancelled) setExisting(error ? null : count ?? 0); });
    return () => { cancelled = true; };
  }, [athlete?.id, firstDate, lastDate]);

  const assign = async () => {
    if (!plan.ok || !athlete?.id || !coachId) return;
    setSaving(true);
    const rows = plan.workouts.map((w) => ({
      athlete_id: athlete.id,
      coach_id: coachId,
      title: w.title,
      type: w.type,
      total_km: w.total_km,
      duration_min: w.duration_min,
      description: w.description,
      structure: w.structure,
      generated_with_vdot: w.generated_with_vdot,
      done: false,
      scheduled_date: w.scheduled_date,
    }));
    const { error } = await insertAssignedWorkouts(rows);
    setSaving(false);
    if (error) {
      notify?.(`No se pudo asignar el plan: ${error.message}`);
      return;
    }
    await sendWorkoutAssignmentPushToAthlete({
      athleteUserId: athlete.user_id,
      workoutTitle: "",
      scheduledDate: firstDate,
      body: `Tu plan de ${PLAN_DISTANCES[distance].label} en ${targetTime} ya está en tu calendario (${rows.length} entrenos, empieza el ${firstDate}).`,
    });
    notify?.(`Plan asignado: ${rows.length} entrenos`);
    onAssigned?.();
    onClose?.();
  };

  const phaseLabel = { base: "Base", build: "Construcción", peak: "Pico", taper: "Afinamiento" };
  const paces = plan.ok
    ? ["E", "T", "I"].map((z) => `${z} ${paceRangeForZone(z, plan.targetVdot)}`)
    : [];
  const raceWorkout = plan.ok ? plan.workouts[plan.workouts.length - 1] : null;
  const racePace = raceWorkout?.structure.find((b) => b.distance_km && Number(b.distance_km) >= 5)?.target_pace;

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.45)", zIndex: 10005, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div role="dialog" aria-modal="true" aria-label="Generar plan" style={{ width: "min(96vw, 760px)", maxHeight: "92vh", background: "#fff", borderRadius: 16, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "14px 18px", borderBottom: "1px solid #e2e8f0" }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: "1.02em", color: "#0f172a" }}>Generar plan · {athlete?.name}</div>
            <div style={{ fontSize: ".76em", color: "#475569" }}>Ritmos VDOT, progresión semanal y carrera al final.</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" style={{ width: 40, height: 40, borderRadius: 10, border: "1px solid #e2e8f0", background: "#fff", cursor: "pointer" }}>✕</button>
        </div>

        <div style={{ padding: "14px 18px", overflowY: "auto", flex: "1 1 auto", display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10 }}>
            <label style={label}>Distancia
              <select value={distance} onChange={(e) => { setDistance(e.target.value); setTargetTime(suggestedTime(e.target.value, currentVdot)); }} style={field}>
                {Object.entries(PLAN_DISTANCES).map(([k, d]) => <option key={k} value={k}>{d.label}</option>)}
              </select>
            </label>
            <label style={label}>Tiempo objetivo
              <input value={targetTime} onChange={(e) => setTargetTime(e.target.value)} placeholder="mm:ss o h:mm:ss" style={field} inputMode="numeric" />
            </label>
            <label style={label}>Semanas
              <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} style={field}>
                {Array.from({ length: 17 }, (_, i) => i + 4).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label style={label}>Días por semana
              <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={field}>
                {[3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label style={label}>Empieza la semana del
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} style={field} />
            </label>
          </div>

          {currentVdot ? (
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: ".8em", color: "#334155", minHeight: 32 }}>
              <input type="checkbox" checked={progress} onChange={(e) => setProgress(e.target.checked)} />
              Progresar desde su VDOT actual ({currentVdot}) hasta el objetivo
            </label>
          ) : (
            <div style={{ fontSize: ".76em", color: "#b45309" }}>Sin evaluación VDOT: el plan usa los ritmos del objetivo desde la semana 1.</div>
          )}

          {!plan.ok ? (
            <div style={{ padding: "12px 14px", borderRadius: 10, background: "#fef2f2", color: "#991b1b", fontSize: ".84em", fontWeight: 700 }}>{plan.error}</div>
          ) : (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 8 }}>
                <div style={{ background: "#f6f7f9", borderRadius: 12, padding: "10px 12px" }}>
                  <div style={{ fontSize: ".7em", color: "#475569", fontWeight: 600 }}>VDOT</div>
                  <div style={{ fontWeight: 800 }}>{plan.startVdot !== plan.targetVdot ? `${plan.startVdot} → ${plan.targetVdot}` : plan.targetVdot}</div>
                </div>
                <div style={{ background: "#f6f7f9", borderRadius: 12, padding: "10px 12px" }}>
                  <div style={{ fontSize: ".7em", color: "#475569", fontWeight: 600 }}>Ritmo de carrera</div>
                  <div style={{ fontWeight: 800 }}>{racePace ? `${racePace.split("-").reverse().join("–")} /km` : "—"}</div>
                </div>
                <div style={{ background: "#f6f7f9", borderRadius: 12, padding: "10px 12px" }}>
                  <div style={{ fontSize: ".7em", color: "#475569", fontWeight: 600 }}>Carrera / test</div>
                  <div style={{ fontWeight: 800 }}>{plan.raceDate}</div>
                </div>
                <div style={{ background: "#f6f7f9", borderRadius: 12, padding: "10px 12px" }}>
                  <div style={{ fontSize: ".7em", color: "#475569", fontWeight: 600 }}>Entrenos</div>
                  <div style={{ fontWeight: 800 }}>{plan.workouts.length}</div>
                </div>
              </div>
              <div style={{ fontSize: ".74em", color: "#475569" }}>Ritmos objetivo: {paces.join(" · ")} min/km</div>
              {currentVdot && plan.targetVdot < currentVdot ? (
                <div style={{ padding: "10px 12px", borderRadius: 10, background: "#fffbeb", color: "#92400e", fontSize: ".8em", fontWeight: 600 }}>
                  Ese objetivo (VDOT {plan.targetVdot}) es más lento que su nivel actual (VDOT {currentVdot}). Los ritmos serán más suaves de lo que puede correr hoy.
                </div>
              ) : null}
              {existing ? (
                <div style={{ padding: "10px 12px", borderRadius: 10, background: "#fffbeb", color: "#92400e", fontSize: ".8em", fontWeight: 600 }}>
                  {athlete?.name} ya tiene {existing} entreno{existing === 1 ? "" : "s"} entre {firstDate} y {lastDate}. El plan se agrega sin borrar nada.
                </div>
              ) : null}

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {byWeek.map((wk) => (
                  <details key={wk.week} open={wk.week === 1} style={{ border: "1px solid #e5e7eb", borderRadius: 12, padding: "0 12px" }}>
                    <summary style={{ minHeight: 44, display: "flex", alignItems: "center", gap: 10, cursor: "pointer", fontSize: ".84em" }}>
                      <b>Semana {wk.week}</b>
                      <span style={{ color: "#475569" }}>{phaseLabel[wk.phase]}{wk.deload ? " · descarga" : ""}</span>
                      <span style={{ marginLeft: "auto", fontWeight: 800 }}>{wk.km} km</span>
                    </summary>
                    <div style={{ paddingBottom: 8 }}>
                      {wk.list.map((w) => (
                        <button
                          key={w.scheduled_date + w.title}
                          type="button"
                          onClick={() => setPreview(w)}
                          style={{ display: "flex", width: "100%", gap: 10, alignItems: "center", padding: "8px 0", border: "none", borderTop: "1px solid #f1f5f9", background: "none", fontFamily: "inherit", textAlign: "left", cursor: "pointer" }}
                        >
                          <span style={{ width: 82, flexShrink: 0, fontSize: ".76em", color: "#475569" }}>{w.scheduled_date}</span>
                          <span style={{ flex: "1 1 auto", minWidth: 0, fontSize: ".82em", fontWeight: 700, color: w.type === "race" ? "#c2410c" : "#0f172a" }}>{w.title.replace(/^S\d+ \w+ - /, "")}</span>
                          <span style={{ fontSize: ".76em", color: "#475569", whiteSpace: "nowrap" }}>{w.total_km} km · {w.duration_min} min</span>
                        </button>
                      ))}
                    </div>
                  </details>
                ))}
              </div>
            </>
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "10px 18px 14px", borderTop: "1px solid #e2e8f0" }}>
          <button type="button" onClick={onClose} style={{ minHeight: 44, padding: "0 16px", borderRadius: 12, border: "1px solid #e2e8f0", background: "#fff", fontFamily: "inherit", fontWeight: 700, cursor: "pointer" }}>Cancelar</button>
          <button
            type="button"
            onClick={assign}
            disabled={!plan.ok || saving || !coachId}
            style={{ minHeight: 44, padding: "0 18px", borderRadius: 12, border: "none", background: plan.ok ? "#ea580c" : "#cbd5e1", color: "#fff", fontFamily: "inherit", fontWeight: 800, cursor: plan.ok && !saving ? "pointer" : "not-allowed" }}
          >
            {saving ? "Asignando…" : plan.ok ? `Asignar ${plan.workouts.length} entrenos` : "Asignar"}
          </button>
        </div>
      </div>
      {preview ? (
        <WorkoutDetailSheet workout={preview} vdot={preview.generated_with_vdot} onClose={() => setPreview(null)} />
      ) : null}
    </div>
  );
}
