import React, { useMemo, useState } from "react";
import EmptyState from "../shared/EmptyState";
import { SkeletonCard } from "../shared/Skeleton";
import WorkoutDetailSheet from "../shared/WorkoutDetailSheet";
import IntensityProfile from "../shared/IntensityProfile";
import WatchStatusBadge from "../shared/WatchStatusBadge";
import { addDaysYmd, pickNextWorkout } from "../../lib/calendarDates";
import { doneActions } from "../../lib/doneActions";
import { getWorkoutDetailGroups } from "../../lib/intervals";
import { stripTestTimeGoalsFromStructure } from "../../lib/enrichPace";
import { computeWorkoutTotals, formatDurationShort, formatKmShort } from "../../lib/workoutTotals";
import { formatLocalYMD, WORKOUT_TYPES } from "../shared/appShared";
import { guidedStepsFromWorkout } from "../../lib/exercises/routines";

const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

function whenLabel(d, todayYmd) {
  if (d === todayYmd) return "Hoy";
  if (d === addDaysYmd(todayYmd, 1)) return "Mañana";
  const [y, m, dd] = d.split("-").map(Number);
  return WEEKDAYS[new Date(y, m - 1, dd).getDay()];
}

/**
 * Tarjeta principal del home del atleta: qué toca hoy (o lo próximo).
 * Totales y perfil salen de los pasos (computeWorkoutTotals), igual que
 * el detalle, para que ambos digan lo mismo.
 */
export default function AthleteNextWorkoutCard({ workouts, vdot = 42.5, onOpenBriefing, onToggleDone, watchConnected = null, loading = false, hideEmpty = false, onSyncWatch = null, syncingWatch = false, onStartGuided = null }) {
  const [detailOpen, setDetailOpen] = useState(false);
  const todayYmd = formatLocalYMD(new Date());
  const next = useMemo(() => pickNextWorkout(workouts, todayYmd), [workouts, todayYmd]);

  const totals = useMemo(() => {
    if (!next) return null;
    const structure = stripTestTimeGoalsFromStructure(next.w.title, next.w.structure ?? next.w.workout_structure);
    const { groups } = getWorkoutDetailGroups({ ...next.w, structure }, vdot);
    return computeWorkoutTotals(groups);
  }, [next, vdot]);

  if (!next) {
    if (hideEmpty) return null;
    if (loading) return <SkeletonCard lines={2} style={{ marginBottom: 14 }} />;
    return (
      <EmptyState
        compact
        icon="calendar"
        title="No tienes entrenos programados"
        text="Cuando tu coach te asigne el plan lo verás aquí, y la noche anterior te llegará el aviso del entreno."
        style={{ marginBottom: 14 }}
      />
    );
  }
  const { w, d } = next;
  const acts = doneActions({ watchConnected, workout: w, todayYmd });
  const isToday = d === todayYmd;
  const guided = guidedStepsFromWorkout(w);
  const typeLabel = WORKOUT_TYPES.find((t) => t.id === w.type)?.label || "";
  const km = totals?.totalKm ? formatKmShort(totals.totalKm) : (Number(w.total_km) > 0 ? `${w.total_km} km` : "");
  const dur = totals?.totalSecs ? formatDurationShort(totals.totalSecs) : (Number(w.duration_min) > 0 ? formatDurationShort(w.duration_min * 60) : "");
  const meta = [km, dur ? `≈ ${dur}` : ""].filter(Boolean).join(" · ");

  const btn = {
    flex: "1 1 0",
    minHeight: 46,
    borderRadius: 12,
    border: "none",
    fontFamily: "inherit",
    fontWeight: 800,
    fontSize: ".85em",
    cursor: "pointer",
  };

  return (
    <>
      <section
        aria-label={`Entreno de ${whenLabel(d, todayYmd).toLowerCase()}`}
        style={{ background: "#0d1f38", color: "#fff", borderRadius: 18, padding: 16, marginBottom: 14, display: "flex", flexDirection: "column", gap: 12 }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <span style={{ fontSize: ".7em", fontWeight: 800, letterSpacing: ".1em", textTransform: "uppercase", color: "#fdba74" }}>
            {whenLabel(d, todayYmd)}
          </span>
          {typeLabel ? (
            <span style={{ fontSize: ".66em", fontWeight: 800, letterSpacing: ".06em", padding: "3px 9px", borderRadius: 999, background: "rgba(255,255,255,.12)", color: "#e2e8f0", textTransform: "uppercase" }}>
              {typeLabel}
            </span>
          ) : null}
        </div>
        <div>
          <div style={{ fontSize: "1.2em", fontWeight: 800, lineHeight: 1.25, wordBreak: "break-word" }}>{w.title || "Entrenamiento"}</div>
          {meta ? <div style={{ fontSize: ".82em", color: "#cbd5e1", marginTop: 4 }}>{meta}</div> : null}
        </div>
        {!guided && totals?.segments?.length > 1 ? <IntensityProfile segments={totals.segments} height={34} dark /> : null}
        {onStartGuided && !w.done && guided ? (
          <button type="button" onClick={() => onStartGuided(w)} style={{ ...btn, flex: "none", width: "100%", background: "#16a34a", color: "#fff" }}>
            ▶ Empezar rutina guiada
          </button>
        ) : null}
        {watchConnected === true && !guided ? (
          <div><WatchStatusBadge workout={w} connected={watchConnected} size="sm" /></div>
        ) : null}
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" onClick={() => setDetailOpen(true)} style={{ ...btn, background: "#ea580c", color: "#fff" }}>
            Ver pasos
          </button>
          {onOpenBriefing ? (
            <button type="button" onClick={() => onOpenBriefing(w)} style={{ ...btn, background: "rgba(255,255,255,.12)", color: "#fff" }}>
              Briefing
            </button>
          ) : null}
          {isToday && acts.markDone && onToggleDone ? (
            <button type="button" onClick={() => void onToggleDone(w)} style={{ ...btn, background: "#fff", color: "#0f172a" }}>
              Hecho
            </button>
          ) : null}
          {isToday && acts.sync && onSyncWatch ? (
            <button type="button" onClick={() => void onSyncWatch()} disabled={syncingWatch} style={{ ...btn, background: "#fff", color: "#0f172a", opacity: syncingWatch ? 0.6 : 1 }}>
              {syncingWatch ? "Sincronizando…" : "Sincronizar"}
            </button>
          ) : null}
        </div>
        {isToday && acts.sync ? (
          <div style={{ fontSize: ".74em", color: "#cbd5e1", lineHeight: 1.45 }}>
            Se marca como hecho solo cuando tu reloj sincroniza con intervals.icu. Si ya terminaste, abre la app de tu reloj y toca «Sincronizar».
          </div>
        ) : null}
      </section>
      {detailOpen ? (
        <WorkoutDetailSheet workout={w} vdot={vdot} onClose={() => setDetailOpen(false)} stripDescriptionPaces watchConnected={watchConnected} />
      ) : null}
    </>
  );
}
