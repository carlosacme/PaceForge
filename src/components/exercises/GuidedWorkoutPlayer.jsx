import React, { useMemo } from "react";
import RoutinePlayer from "./RoutinePlayer";
import { guidedStepsFromWorkout } from "../../lib/exercises/routines";

/** Rutina asignada por el coach (entreno de fuerza) en modo guiado. */
export default function GuidedWorkoutPlayer({ workout, onClose, onComplete }) {
  const guided = useMemo(() => guidedStepsFromWorkout(workout), [workout]);
  if (!guided) return null;
  return (
    <RoutinePlayer
      title={workout.title || "Rutina de fuerza"}
      items={guided.items}
      warmupMin={Math.min(guided.warmupMin || 0, 5)}
      onClose={onClose}
      onComplete={workout.done ? null : onComplete}
    />
  );
}
