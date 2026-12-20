import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { normalizeWorkoutRow } from "./shared/appShared";
import { sendChatPushNotification } from "../lib/fcmClient";
import { useAthleteCalendar } from "./Athletes/useAthleteCalendar";
import AthleteCalendarSection from "./Athletes/AthleteCalendarSection";
import { useWorkoutRegistro } from "./Athletes/useWorkoutRegistro";
import WorkoutRegistroModal from "./Athletes/WorkoutRegistroModal";
import { useWorkoutAnalysis } from "./Athletes/useWorkoutAnalysis";
import WorkoutAnalysisOverlays from "./Athletes/WorkoutAnalysisOverlays";

/**
 * El mismo menú del entreno que en Atletas → atleta (marcar hecho, ver
 * detalle, registro, IA, editar, mover, eliminar), abierto directamente desde
 * el panel de inicio. Reutiliza los hooks y overlays del calendario del atleta.
 */
export default function CoachQuickWorkout({ athlete, workoutId, anchor, watchConnected = null, notify, onClose, onChanged }) {
  const [workouts, setWorkouts] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [evals, setEvals] = useState([]);
  const opened = useRef(false);

  const reload = useCallback(async () => {
    const { data } = await supabase.from("workouts").select("*").eq("athlete_id", athlete.id).order("scheduled_date", { ascending: true });
    setWorkouts((data || []).map(normalizeWorkoutRow));
    setLoaded(true);
  }, [athlete.id]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      supabase.from("workouts").select("*").eq("athlete_id", athlete.id).order("scheduled_date", { ascending: true }),
      supabase.from("athlete_evaluations").select("vdot, created_at").eq("athlete_id", athlete.id).order("created_at", { ascending: true }),
    ]).then(([w, e]) => {
      if (!alive) return;
      setWorkouts((w.data || []).map(normalizeWorkoutRow));
      setEvals(e.data || []);
      setLoaded(true);
    }, () => { if (alive) setLoaded(true); });
    return () => { alive = false; };
  }, [athlete.id]);

  const athleteVdot = useMemo(() => {
    if (!evals.length) return null;
    const latest = [...evals].sort((a, b) => new Date(b.test_date || b.created_at) - new Date(a.test_date || a.created_at))[0];
    const v = Number(latest?.vdot);
    return Number.isFinite(v) && v > 0 ? v : null;
  }, [evals]);

  const deviceConnections = useMemo(
    () => ({ [String(athlete.id)]: watchConnected ? [{ provider: "intervals_icu", status: "active" }] : [] }),
    [athlete.id, watchConnected],
  );

  const calendar = useAthleteCalendar({
    workouts,
    setWorkouts,
    athlete,
    notify,
    deviceConnections,
    deviceConnectionsReady: watchConnected != null,
    onAthleteWorkoutsDoneSync: () => onChanged?.(),
    races: [],
  });
  const registro = useWorkoutRegistro({ athleteVdot });
  const analysis = useWorkoutAnalysis({
    workouts,
    setWorkouts,
    athlete,
    notify,
    registroModal: registro.registroModal,
    registroLaps: registro.registroLaps,
  });

  // Abre el menú sobre el entreno en cuanto están los datos.
  const { setCalendarCtxMenu } = calendar;
  useEffect(() => {
    if (!loaded || opened.current) return;
    opened.current = true;
    if (!workouts.some((w) => String(w.id) === String(workoutId))) {
      notify?.("No se encontró ese entreno.");
      onClose?.();
      return;
    }
    const pad = 8; const mw = 280; const mh = 340;
    const x = Math.max(pad, Math.min(anchor?.x ?? 40, window.innerWidth - mw - pad));
    const y = Math.max(pad, Math.min(anchor?.y ?? 80, window.innerHeight - mh - pad));
    setCalendarCtxMenu({ x, y, workoutId, view: "actions" });
  }, [loaded, workouts, workoutId, anchor, setCalendarCtxMenu, notify, onClose]);

  // Cuando no queda nada abierto (menú, detalle, edición, registro, análisis), se cierra.
  const anyOpen = Boolean(
    calendar.calendarCtxMenu || calendar.detailSheetWorkout || calendar.workoutPanel || calendar.rangeDeleteOpen
    || registro.registroModal || analysis.coachAnalysisModal || analysis.adjustProposalModal,
  );
  const wasOpen = useRef(false);
  useEffect(() => {
    if (anyOpen) { wasOpen.current = true; return; }
    if (wasOpen.current) {
      wasOpen.current = false;
      onChanged?.();
      onClose?.();
    }
  }, [anyOpen, onChanged, onClose]);

  const saveCoachFeedback = async (w, text) => {
    if (!w?.id) return { ok: false, error: "Sin entreno" };
    const patch = { coach_feedback: text || null, coach_feedback_at: new Date().toISOString() };
    const { data, error } = await supabase.from("workouts").update(patch).eq("id", w.id).select("id");
    if (error) return { ok: false, error: error.message };
    if (!(data || []).length) return { ok: false, error: "Sin permiso sobre este entreno" };
    setWorkouts((rows) => rows.map((x) => (String(x.id) === String(w.id) ? { ...x, ...patch } : x)));
    registro.setRegistroModal((cur) => (cur && String(cur.id) === String(w.id) ? { ...cur, ...patch } : cur));
    if (text && athlete?.user_id) {
      await sendChatPushNotification({
        toUserId: athlete.user_id,
        title: "💬 Tu coach comentó tu entreno",
        body: `${w.title || "Entreno"}: ${text.slice(0, 120)}`,
        data: { type: "athlete_calendar" },
        logLabel: "coach feedback",
      });
    }
    return { ok: true };
  };

  if (!loaded) return null;
  return (
    <>
      <AthleteCalendarSection
        part="overlays"
        {...calendar}
        loadingWorkouts={false}
        watchConnected={watchConnected}
        racesByDate={{}}
        onOpenRaceModal={() => {}}
        onOpenRaceMenu={() => {}}
        onOpenRegistro={registro.setRegistroModal}
        athleteName={athlete?.name}
        athleteVdot={athleteVdot}
        coachWorkoutAnalysis={analysis.coachWorkoutAnalysis}
        coachWorkoutAnalysisLoading={analysis.coachWorkoutAnalysisLoading}
        onAnalyze={(w, name) => analysis.analyzeWorkoutAsCoach(w, name, { force: false })}
        onOpenAnalysis={analysis.openCoachAnalysis}
      />
      <WorkoutAnalysisOverlays
        adjustProposalModal={analysis.adjustProposalModal}
        setAdjustProposalModal={analysis.setAdjustProposalModal}
        applyAdjustment={analysis.applyAdjustment}
        notify={notify}
        coachAnalysisModal={analysis.coachAnalysisModal}
        setCoachAnalysisModal={analysis.setCoachAnalysisModal}
        adjustLoading={analysis.adjustLoading}
        adjustPlanWithAI={analysis.adjustPlanWithAI}
      />
      <WorkoutRegistroModal
        workout={registro.registroModal}
        athleteVdot={athleteVdot}
        registroLapsLoading={registro.registroLapsLoading}
        registroBlocks={registro.registroBlocks}
        registroComparison={registro.registroComparison}
        onClose={() => { registro.setRegistroModal(null); void reload(); }}
        athleteName={athlete?.name || ""}
        canComment
        onSaveFeedback={saveCoachFeedback}
      />
    </>
  );
}
