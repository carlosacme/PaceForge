import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/supabase", () => ({ supabase: {} }));
import { render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import { normalizeWorkoutRow } from "../shared/appShared";
import { ROUTINES, routineWorkoutRow, guidedStepsFromWorkout } from "../../lib/exercises/routines";
import { isRunWorkout } from "../../lib/intervals";
import RoutinePlayer from "./RoutinePlayer";

describe("ejercicios en casa", () => {
  it("la rutina asignada sobrevive a normalizeWorkoutRow y no cuenta como carrera", () => {
    for (const r of ROUTINES) {
      const w = normalizeWorkoutRow({ ...routineWorkoutRow({ routine: r, athleteId: 1, coachId: "c", date: "2026-12-20" }), id: 9 });
      const g = guidedStepsFromWorkout(w);
      expect(g?.items.length).toBe(r.items.length);
      expect(isRunWorkout(w)).toBe(false);
    }
  });

  it("el modo guiado avanza y termina", () => {
    const done = [];
    render(<RoutinePlayer title="Prueba" items={[{ id: "squat", sets: 1, amount: 10, rest: 20 }]} onClose={() => {}} onComplete={() => done.push(1)} />);
    expect(screen.getByText("Sentadilla", { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByText("Listo ✓"));
    expect(screen.getByText("¡Rutina completada!")).toBeTruthy();
    fireEvent.click(screen.getByText("Marcar como hecha"));
    expect(done.length).toBe(1);
  });
});
