import React, { lazy, Suspense, useState, useEffect, useMemo, useCallback, useRef } from "react";
import EmptyState from "../shared/EmptyState";
import { supabase } from "../../lib/supabase";
import { isIosApp } from "../../lib/platform";
import { exportAthletePlanToPdf } from "../../lib/exportAthletePlanPdf";
import WeatherWidget from "../WeatherWidget";
import PushToWatchButton from "../PushToWatchButton";
import PlanGeneratorModal from "./PlanGeneratorModal";
import WatchHealthBanner from "../shared/WatchHealthBanner";
import VdotSuggestionCard from "./VdotSuggestionCard";
import LightenWeekModal from "./LightenWeekModal";
const ExerciseLibraryModal = lazy(() => import("../exercises/ExerciseLibraryModal"));
const RunningFormHistory = lazy(() => import("../exercises/RunningFormHistory"));
import AdjustPlanModal from "./AdjustPlanModal";
import ReadinessCard from "../shared/ReadinessCard";
import IntensityDistribution from "../shared/IntensityDistribution";
import IntakeSummary from "./IntakeSummary";
import CoachPrivateNotes from "./CoachPrivateNotes";
import BillingCard from "./BillingCard";
import UnplannedRunsList from "./UnplannedRunsList";
import useUnplannedRuns from "../../hooks/useUnplannedRuns";
const UnplannedRunDetailModal = lazy(() => import("../shared/UnplannedRunDetailModal"));
import RecoveryModal from "./RecoveryModal";
import { racesNeedingRecovery } from "../../lib/postRaceRecovery";
import { fetchReadiness } from "../../lib/readinessClient";
import { requestSummary } from "../../lib/adjustPlan";
import YearRecapModal from "../shared/YearRecapModal";
import { recapYearFor } from "../../lib/yearRecap";
import { loadFindings, loadAlert } from "../../../lib/coachHealthAlerts.js";
import { useVdotSuggestion } from "./useVdotSuggestion";
import { watchConnectionHealth } from "../../lib/watchHealth";
import CopyWeekModal from "./CopyWeekModal";
import Icon from "../shared/Icon";
import StatusBadge from "./StatusBadge";
import FormaFatigaPanel from "./FormaFatigaPanel";
import { AthleteListAvatar, DeviceConnectionBadges, UnreadMessagesBadge, WeeklyLoadLine } from "./listBadges";
import { useAthletePayments } from "./useAthletePayments";
import { useAthleteChat } from "./useAthleteChat";
import AthletePaymentsPanel, { AthletePaymentModal } from "./AthletePaymentsPanel";
import AthleteChatDock from "./AthleteChatDock";
import { consumeChatOpen, subscribeChatOpen } from "../../lib/chatOpenRequest";
import { useAthleteRaces } from "./useAthleteRaces";
import AthleteRaceOverlays from "./AthleteRaceOverlays";
import { useWorkoutRegistro } from "./useWorkoutRegistro";
import WorkoutRegistroModal from "./WorkoutRegistroModal";
import { useAthleteCalendar } from "./useAthleteCalendar";
import AthleteCalendarSection from "./AthleteCalendarSection";
import { useWorkoutAnalysis } from "./useWorkoutAnalysis";
import WorkoutAnalysisOverlays from "./WorkoutAnalysisOverlays";
import { setResumeUiBusy } from "../../lib/resumeGuard";
import { sendChatPushNotification } from "../../lib/fcmClient";
import {
  computeHrZones,
  RESTING_HR_MIN,
  RESTING_HR_MAX,
  MIN_HR_RESERVE,
  fetchActiveDeviceConnections,
  fetchUnreadMessageCounts,
  fetchWeeklyKmByAthlete,
  formatLocalYMD,
  normalizeWorkoutRow,
  styles,
} from "../shared/appShared";

const NO_WORKOUTS = [];

function Athletes({ athletes, selected, onSelect, workoutsRefresh, openRegistroWorkoutId, onRegistroOpened, onAthleteWorkoutsDoneSync, onAthleteFcSync, coachDisplayName, onDeleteAthlete, notify, onOpenInviteModal }) {
  const S = styles;
  const iosApp = isIosApp();
  const athlete = (selected ? athletes.find(a => String(a.id) === String(selected.id)) : athletes[0]) || null;
  const [searchQuery, setSearchQuery] = useState("");
  // Los entrenos pertenecen a un atleta (`owner`): mientras cargan los del
  // siguiente no se pintan (ni se analizan) los del anterior.
  const athleteKey = athlete?.id != null ? String(athlete.id) : null;
  const [workoutStore, setWorkoutStore] = useState({ owner: null, rows: NO_WORKOUTS });
  const workoutsReady = athleteKey != null && workoutStore.owner === athleteKey;
  const workouts = workoutsReady ? workoutStore.rows : NO_WORKOUTS;
  const loadingWorkouts = athleteKey != null && !workoutsReady;
  const setWorkouts = useCallback((next) => {
    setWorkoutStore((s) => (s.owner !== athleteKey ? s : { ...s, rows: typeof next === "function" ? next(s.rows) : next }));
  }, [athleteKey]);
  // Entrenos ya vistos: volver a un atleta es inmediato y se refresca detrás.
  const workoutsCacheRef = useRef(new Map());
  useEffect(() => {
    if (workoutStore.owner != null) workoutsCacheRef.current.set(workoutStore.owner, workoutStore.rows);
  }, [workoutStore]);
  // El calendario va primero. El resto de la ficha espera a que esté pintado, y
  // lo pesado (intervals.icu) un poco más: si el coach pasa rápido entre
  // atletas, eso ni siquiera se pide.
  const [settled, setSettled] = useState({ detail: null, heavy: null });
  useEffect(() => {
    if (!workoutsReady) return undefined;
    const t1 = setTimeout(() => setSettled((s) => ({ ...s, detail: athleteKey })), 150);
    const t2 = setTimeout(() => setSettled((s) => ({ ...s, heavy: athleteKey })), 1200);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [workoutsReady, athleteKey]);
  const detailReady = workoutsReady && settled.detail === athleteKey;
  const heavyReady = workoutsReady && settled.heavy === athleteKey;
  const detailAthleteId = detailReady ? athlete.id : null;
  // Carreras sin entreno programado: calendario, lista y detalle.
  const unplannedRuns = useUnplannedRuns(detailAthleteId);
  const unplannedByDate = useMemo(() => {
    const m = {};
    for (const u of unplannedRuns) (m[String(u.activity_date).slice(0, 10)] ||= []).push(u);
    return m;
  }, [unplannedRuns]);
  const [unplannedOpen, setUnplannedOpen] = useState(null);
  const [fcMaxInput, setFcMaxInput] = useState("");
  const [fcReposoInput, setFcReposoInput] = useState("");
  const [fcSaving, setFcSaving] = useState(false);
  const [coachId, setCoachId] = useState(null);
  const [planGenOpen, setPlanGenOpen] = useState(false);
  const [copyWeekOpen, setCopyWeekOpen] = useState(false);
  const [lightenOpen, setLightenOpen] = useState(false);
  const [exercisesOpen, setExercisesOpen] = useState(false);
  const [recapOpen, setRecapOpen] = useState(false);
  const [adjustReq, setAdjustReq] = useState(null); // pedido pendiente del atleta
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [recoveryRace, setRecoveryRace] = useState(null);

  // "No me siento al 100 %": pedido pendiente del atleta abierto.
  useEffect(() => {
    let cancelled = false;
    setAdjustReq(null);
    if (!detailAthleteId) return undefined;
    supabase
      .from("athlete_adjust_requests")
      .select("id, reason, days, note, created_at")
      .eq("athlete_id", detailAthleteId)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .then(({ data }) => { if (!cancelled) setAdjustReq(data?.[0] || null); }, () => {});
    return () => { cancelled = true; };
  }, [detailAthleteId]);
  const dismissAdjust = async () => {
    if (!adjustReq) return;
    await supabase.from("athlete_adjust_requests").update({ status: "dismissed", resolved_at: new Date().toISOString() }).eq("id", adjustReq.id);
    setAdjustReq(null);
  };
  const [coachAthleteEvaluations, setCoachAthleteEvaluations] = useState([]);
  const athletePaymentsApi = useAthletePayments({
    athleteId: athlete?.id ?? null,
    enabled: detailReady,
    athleteEmail: athlete?.email,
    athleteName: athlete?.name,
    coachId,
    notify,
  });
  const normalized = searchQuery.trim().toLowerCase();
  const filteredAthletes = normalized
    ? athletes.filter(a => (a.name || "").toLowerCase().includes(normalized) || (a.goal || "").toLowerCase().includes(normalized))
    : athletes;

  // Conexiones de dispositivo de TODA la lista en una sola consulta. La clave
  // en las dependencias es la lista de ids, no el array: asi no se repite la
  // consulta cada vez que el padre reconstruye el array de atletas.
  const [deviceConnections, setDeviceConnections] = useState({});
  const [deviceConnectionsReady, setDeviceConnectionsReady] = useState(false);
  const [readiness, setReadiness] = useState(null);
  const watchOn = Boolean(deviceConnectionsReady && athlete
    && (deviceConnections[String(athlete.id)] || []).some((c) => c.provider === "intervals_icu"));
  useEffect(() => {
    let cancelled = false;
    setReadiness(null);
    if (!athlete?.id || !watchOn || !heavyReady) return undefined;
    fetchReadiness(athlete.id).then((r) => { if (!cancelled) setReadiness(r); });
    return () => { cancelled = true; };
  }, [athlete?.id, watchOn, heavyReady]);
  const athleteIdsKey = athletes
    .map((a) => Number(a.id))
    .filter((n) => Number.isFinite(n))
    .sort((x, y) => x - y)
    .join(",");

  useEffect(() => {
    let cancelled = false;
    const ids = athleteIdsKey ? athleteIdsKey.split(",").map(Number) : [];
    if (!ids.length) {
      setDeviceConnections({});
      setDeviceConnectionsReady(true);
      return undefined;
    }
    setDeviceConnectionsReady(false);
    fetchActiveDeviceConnections(ids).then(({ ok, byAthlete }) => {
      if (cancelled) return;
      setDeviceConnections(byAthlete);
      // Si la consulta falla no se pinta nada: decir "sin conectar" cuando en
      // realidad no pudimos leerlo seria mentir en la ficha del atleta.
      setDeviceConnectionsReady(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [athleteIdsKey, workoutsRefresh]);

  // Carga de la semana (programado vs corrido) de toda la lista, en una sola
  // consulta. Se recalcula al cambiar la lista y cuando se tocan los workouts.
  const [weekLoadByAthlete, setWeekLoadByAthlete] = useState({});
  const [weekLoadReady, setWeekLoadReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const ids = athleteIdsKey ? athleteIdsKey.split(",").map(Number) : [];
    if (!ids.length) {
      setWeekLoadByAthlete({});
      setWeekLoadReady(true);
      return undefined;
    }
    setWeekLoadReady(false);
    fetchWeeklyKmByAthlete(ids).then(({ ok, byAthlete }) => {
      if (cancelled) return;
      setWeekLoadByAthlete(byAthlete);
      setWeekLoadReady(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [athleteIdsKey, workoutsRefresh]);

  // Mensajes sin leer de toda la lista, tambien en una sola consulta. El
  // contador se refresca al marcar leido y al llegar un mensaje por realtime.
  const [unreadByAthlete, setUnreadByAthlete] = useState({});
  const [unreadRefresh, setUnreadRefresh] = useState(0);

  const onChatMarkedRead = useCallback((athleteId) => {
    setUnreadByAthlete((prev) => ({ ...prev, [String(athleteId)]: 0 }));
    setUnreadRefresh((n) => n + 1);
  }, []);

  const [chatOpen, setChatOpen] = useState(false);
  const openChatAthleteRef = useRef(null);
  useEffect(() => {
    openChatAthleteRef.current = chatOpen ? athleteKey : null;
  }, [chatOpen, athleteKey]);
  // "Responder" en la bandeja del panel o tocar la notificación abren el chat.
  useEffect(() => {
    const check = () => { if (consumeChatOpen(athleteKey)) setChatOpen(true); };
    check();
    return subscribeChatOpen(check);
  }, [athleteKey]);

  const athleteChat = useAthleteChat({
    athleteId: athlete?.id ?? null,
    athleteName: athlete?.name,
    athleteUserId: athlete?.user_id,
    coachId,
    open: chatOpen,
    notify,
    onMarkedRead: onChatMarkedRead,
  });
  const athleteRaces = useAthleteRaces({
    athleteId: athlete?.id ?? null,
    coachId,
    notify,
    workoutsRefresh,
  });
  const athleteCalendar = useAthleteCalendar({
    workouts,
    setWorkouts,
    athlete,
    notify,
    deviceConnections,
    deviceConnectionsReady,
    onAthleteWorkoutsDoneSync,
    races: athleteRaces.races,
  });

  useEffect(() => {
    let cancelled = false;
    const ids = athleteIdsKey ? athleteIdsKey.split(",").map(Number) : [];
    if (!coachId || !ids.length) {
      setUnreadByAthlete({});
      return undefined;
    }
    fetchUnreadMessageCounts({ coachId, athleteIds: ids }).then(({ ok, byAthlete }) => {
      if (cancelled || !ok) return;
      setUnreadByAthlete(byAthlete);
    });
    return () => {
      cancelled = true;
    };
  }, [athleteIdsKey, coachId, unreadRefresh]);

  // Un mensaje nuevo del atleta enciende el punto sin recargar la lista. Si el
  // coach tiene ese chat abierto no se cuenta: lo esta leyendo ahora mismo.
  useEffect(() => {
    if (!coachId) return undefined;
    const channel = supabase
      .channel(`unread-coach-${coachId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `coach_id=eq.${coachId}` },
        (payload) => {
          const row = payload?.new;
          if (!row || row.sender_role !== "athlete" || row.read) return;
          const key = String(row.athlete_id ?? "");
          if (!key || key === openChatAthleteRef.current) return;
          setUnreadByAthlete((prev) => ({ ...prev, [key]: (Number(prev[key]) || 0) + 1 }));
        },
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [coachId]);

  // Con que atleta se esta pintando el calendario ahora mismo. Lo consulta
  // refreshWorkouts al recibir la respuesta: si el coach cambio de atleta
  // mientras llegaba, pintar esos workouts seria mostrarle el plan de otro.
  const shownAthleteIdRef = useRef(null);
  useEffect(() => {
    shownAthleteIdRef.current = athlete?.id ?? null;
  }, [athlete?.id]);

  /**
   * Carga los workouts del atleta seleccionado.
   *
   * En modo `silent` no vacia la lista si falla: se usa cuando ya hay un
   * calendario en pantalla y borrarlo por un fallo de red seria peor que
   * dejarlo como estaba.
   */
  const refreshWorkouts = useCallback(async (athleteId, { silent = false, signal = null } = {}) => {
    if (!athleteId) return false;
    let query = supabase
      .from("workouts")
      .select("*")
      .eq("athlete_id", athleteId)
      .order("scheduled_date", { ascending: true });
    if (signal) query = query.abortSignal(signal);
    const { data, error } = await query;
    if (signal?.aborted) return false;
    if (String(shownAthleteIdRef.current ?? "") !== String(athleteId)) return false;
    if (error) {
      console.error("Error cargando workouts:", error);
      if (!silent) setWorkoutStore({ owner: String(athleteId), rows: NO_WORKOUTS });
      return false;
    }
    setWorkoutStore({ owner: String(athleteId), rows: (data || []).map(normalizeWorkoutRow) });
    return true;
  }, []);

  useEffect(() => {
    if (!athlete?.id) return undefined;
    // Ya visto: se pinta al instante lo guardado y se refresca en silencio.
    const owner = String(athlete.id);
    const cached = workoutsCacheRef.current.get(owner);
    if (cached) setWorkoutStore((s) => (s.owner === owner ? s : { owner, rows: cached }));
    // Al cambiar de atleta se cancela lo que siga en camino del anterior.
    const ctrl = new AbortController();
    refreshWorkouts(athlete.id, { silent: Boolean(cached), signal: ctrl.signal });
    return () => ctrl.abort();
  }, [athlete?.id, workoutsRefresh, refreshWorkouts]);

  useEffect(() => {
    setResumeUiBusy(athleteChat.hasAnyDraft || Boolean(athleteCalendar.workoutPanel));
    return () => setResumeUiBusy(false);
  }, [athleteChat.hasAnyDraft, athleteCalendar.workoutPanel]);

  useEffect(() => {
    if (!athlete?.id) {
      setCoachAthleteEvaluations([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("athlete_evaluations")
        .select("vdot, created_at")
        .eq("athlete_id", athlete.id)
        .order("created_at", { ascending: true });
      if (cancelled) return;
      if (error) console.warn("athlete_evaluations (coach):", error);
      setCoachAthleteEvaluations(data || []);
    })();
    return () => {
      cancelled = true;
    };
  }, [athlete?.id]);

  // VDOT del atleta desde la evaluacion mas reciente (normalizeAthlete no lo
  // arrastra, por eso athlete.vdot es undefined). coachAthleteEvaluations solo
  // trae { vdot, created_at }, asi que ordenamos por test_date||created_at.
  const athleteVdot = useMemo(() => {
    const evals = coachAthleteEvaluations || [];
    if (!evals.length) return null;
    const latest = [...evals].sort(
      (a, b) => new Date(b.test_date || b.created_at) - new Date(a.test_date || a.created_at)
    )[0];
    const v = Number(latest?.vdot);
    return Number.isFinite(v) && v > 0 ? v : null;
  }, [coachAthleteEvaluations]);

  // Carga alta (ACWR): ofrece aliviar la semana directamente.
  const loadCard = useMemo(() => {
    if (!athlete?.id || loadingWorkouts) return null;
    const f = loadFindings({ history: workouts, athletes: [athlete], todayYmd: formatLocalYMD(new Date()) })[0];
    if (!f || f.ratio <= 1) return null;
    return { f, title: loadAlert(f).title };
  }, [athlete, workouts, loadingWorkouts]);

  const vdotSuggest = useVdotSuggestion({
    athlete,
    workouts,
    athleteVdot,
    enabled: heavyReady,
    coachUserId: coachId,
    notify,
    onApplied: (row) => {
      setCoachAthleteEvaluations((prev) => [...(prev || []), row]);
      if (athlete?.id) refreshWorkouts(athlete.id, { silent: true });
    },
  });

  const {
    registroModal,
    setRegistroModal,
    registroLaps,
    registroLapsLoading,
    registroBlocks,
    registroComparison,
  } = useWorkoutRegistro({ athleteVdot });

  // Deep link coach_workout_completed: abrir "Ver registro" de ese workout.
  useEffect(() => {
    if (!openRegistroWorkoutId || !workouts.length) return;
    const w = workouts.find((x) => String(x.id) === String(openRegistroWorkoutId));
    if (!w) return;
    setRegistroModal(w);
    onRegistroOpened?.();
  }, [openRegistroWorkoutId, workouts, onRegistroOpened, setRegistroModal]);
  const workoutAnalysis = useWorkoutAnalysis({
    workouts,
    setWorkouts,
    athlete,
    notify,
    registroModal,
    registroLaps,
  });

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getUser().then(({ data }) => {
      if (!cancelled) setCoachId(data?.user?.id ?? null);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!athlete?.id) {
      setFcMaxInput("");
      setFcReposoInput("");
      return;
    }
    setFcMaxInput(athlete.fc_max != null && athlete.fc_max > 0 ? String(athlete.fc_max) : "");
    setFcReposoInput(athlete.fc_reposo != null && athlete.fc_reposo > 0 ? String(athlete.fc_reposo) : "");
  }, [athlete?.id, athlete?.fc_max, athlete?.fc_reposo]);

  const saveAthleteFc = async () => {
    if (!athlete?.id) return;
    const fcmax = fcMaxInput.trim() === "" ? null : Math.round(Number(fcMaxInput));
    const fcr = fcReposoInput.trim() === "" ? null : Math.round(Number(fcReposoInput));
    if (fcmax != null && (!Number.isFinite(fcmax) || fcmax < 30 || fcmax > 250)) {
      alert("FC máxima: indica un valor entre 30 y 250 lpm, o déjalo vacío.");
      return;
    }
    if (fcr != null && (!Number.isFinite(fcr) || fcr < RESTING_HR_MIN || fcr > RESTING_HR_MAX)) {
      alert(`FC reposo: indica un valor entre ${RESTING_HR_MIN} y ${RESTING_HR_MAX} lpm, o déjalo vacío. Por encima de ${RESTING_HR_MAX} lpm suele ser la FC media de esfuerzo, no la de reposo.`);
      return;
    }
    if (fcr != null && fcmax != null && fcmax - fcr < MIN_HR_RESERVE) {
      alert(`La diferencia entre la FC máxima (${fcmax}) y la FC en reposo (${fcr}) es muy pequeña. Revisa ambos datos.`);
      return;
    }
    setFcSaving(true);
    try {
      const { error } = await supabase.from("athletes").update({ fc_max: fcmax, fc_reposo: fcr }).eq("id", athlete.id);
      if (error) {
        console.error(error);
        alert(`Error al guardar FC: ${error.message}`);
        return;
      }
      onAthleteFcSync?.(athlete.id, fcmax, fcr);
    } finally {
      setFcSaving(false);
    }
  };

  /**
   * Comentario del coach sobre un entreno ejecutado: se guarda en
   * workouts.coach_feedback y se avisa al atleta. Devuelve { ok, error }.
   */
  const saveCoachFeedback = async (w, text) => {
    if (!w?.id) return { ok: false, error: "Sin entreno" };
    const patch = { coach_feedback: text || null, coach_feedback_at: new Date().toISOString() };
    const { data, error } = await supabase.from("workouts").update(patch).eq("id", w.id).select("id");
    if (error) return { ok: false, error: /coach_feedback/.test(error.message || "") ? "Falta aplicar la migración de comentarios" : error.message };
    if (!(data || []).length) return { ok: false, error: "Sin permiso sobre este entreno" };
    setWorkouts((rows) => rows.map((x) => (String(x.id) === String(w.id) ? { ...x, ...patch } : x)));
    setRegistroModal((cur) => (cur && String(cur.id) === String(w.id) ? { ...cur, ...patch } : cur));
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

  const calendarSectionProps = {
    ...athleteCalendar,
    unplannedByDate,
    onOpenUnplanned: setUnplannedOpen,
    loadingWorkouts,
    // true/false solo cuando el mapa de conexiones cargó; null = no se sabe.
    watchConnected: deviceConnectionsReady && athlete
      ? (deviceConnections[String(athlete.id)] || []).some((c) => c.provider === "intervals_icu")
      : null,
    racesByDate: athleteRaces.racesByDate,
    onOpenRaceModal: athleteRaces.openRaceModal,
    onOpenRaceMenu: athleteRaces.openRaceCalendarMenu,
    onOpenRegistro: setRegistroModal,
    athleteName: athlete?.name,
    athleteVdot,
    coachWorkoutAnalysis: workoutAnalysis.coachWorkoutAnalysis,
    coachWorkoutAnalysisLoading: workoutAnalysis.coachWorkoutAnalysisLoading,
    onAnalyze: (w, name) => workoutAnalysis.analyzeWorkoutAsCoach(w, name, { force: false }),
    onOpenAnalysis: workoutAnalysis.openCoachAnalysis,
  };

  if (!athlete) {
    return (
      <div style={S.page}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 20 }}>
          <h1 style={{ ...S.pageTitle, marginBottom: 0 }}>Atletas</h1>
          <button
            type="button"
            onClick={onOpenInviteModal}
            style={{ background: "linear-gradient(135deg,#0d9488,#14b8a6)", border: "none", borderRadius: 8, padding: "8px 12px", color: "#fff", fontSize: ".8em", fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}
          >
            📧 Invitar Atleta
          </button>
        </div>
        <div style={{ color: "#64748b", fontSize: ".9em" }}>No se encontraron atletas</div>
      </div>
    );
  }
  return (
    <div style={{ ...S.page, paddingBottom: 96 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 20 }}>
        <h1 style={{ ...S.pageTitle, marginBottom: 0 }}>Atletas</h1>
        <button
          type="button"
          onClick={onOpenInviteModal}
          className="pf-btn-primary"
          style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
        >
          <Icon name="plus" size={16} /> Invitar atleta
        </button>
      </div>
      <div className="pf-stack-mobile" style={{ display: "grid", gridTemplateColumns: "minmax(250px, 290px) minmax(0, 1fr)", gap: 20, alignItems: "start" }}>
        <div>
          <div style={{ marginBottom: 10 }}>
            <div style={{ fontSize: ".72em", color: "#475569", marginBottom: 6 }}>Buscar</div>
            <input
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Nombre o objetivo"
              style={{ width: "100%", background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", color: "#0f172a", fontFamily: "inherit", fontSize: ".85em", outline: "none", boxSizing: "border-box" }}
            />
          </div>

          {filteredAthletes.length === 0 ? (
            athletes.length === 0 ? (
              <EmptyState
                compact
                icon="users"
                title="Aún no tienes atletas"
                text="Invita a tus atletas con tu código o enlace; cuando se unan los verás aquí."
                action={onOpenInviteModal ? { label: "Invitar atletas", icon: "plus", onClick: onOpenInviteModal } : null}
              />
            ) : (
              <EmptyState compact icon="search" title="Sin coincidencias" text="Revisa el nombre que buscas." />
            )
          ) : (
            filteredAthletes.map(a => (
              <div
                key={a.id}
                onClick={() => onSelect(a)}
                style={{
                  display: "flex",
                  gap: 10,
                  alignItems: "center",
                  padding: "10px 12px",
                  borderRadius: 10,
                  cursor: "pointer",
                  border: `1px solid ${athlete.id === a.id ? "rgba(255,138,61,.45)" : "#e2e8f0"}`,
                  background: athlete.id === a.id ? "rgba(255,138,61,.1)" : "#ffffff",
                  marginBottom: 8,
                  boxShadow: athlete.id === a.id ? "0 1px 3px rgba(0,0,0,0.08)" : "0 1px 2px rgba(0,0,0,0.04)",
                }}
              >
                <AthleteListAvatar url={a.avatar_url} fallback={a.avatar} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                    <div style={{ flex: 1, minWidth: 0, fontSize: ".86em", fontWeight: 800, color: "#0f172a", lineHeight: 1.25, overflowWrap: "anywhere" }}>{a.name}</div>
                    <UnreadMessagesBadge count={unreadByAthlete[String(a.id)]} />
                  </div>
                  <div style={{ fontSize: ".7em", color: "#64748b" }}>
                    {a.pace}
                    {weekLoadReady ? <> · <WeeklyLoadLine load={weekLoadByAthlete[String(a.id)]} /></> : null}
                  </div>
                  {deviceConnectionsReady ? <DeviceConnectionBadges connections={deviceConnections[String(a.id)]} /> : null}
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteAthlete?.(a);
                  }}
                  aria-label={`Eliminar a ${a.name}`}
                  title="Eliminar atleta"
                  className="pf-icon-danger"
                  style={{
                    flexShrink: 0,
                    alignSelf: "flex-start",
                    width: 32,
                    height: 32,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 8,
                    padding: 0,
                    cursor: "pointer",
                  }}
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
            ))
          )}
        </div>
        <div style={{ ...S.card, display: "flex", flexDirection: "column", gap: 0, minWidth: 0 }}>
          <div style={{ order: 1 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center", marginBottom: 20 }}>
            <div style={{ ...S.avatar, width: 52, height: 52, fontSize: "1.8em" }}>{athlete.avatar}</div>
            <div style={{ flex: "1 1 180px", minWidth: 0 }}>
              <div style={{ fontSize: "1.3em", fontWeight: 700, color: "#0f172a" }}>{athlete.name}</div>
              <div style={{ color: "#64748b", fontSize: ".85em" }}>{athlete.goal}</div>
              {athleteRaces.nextRaceCountdown ? (
                <div style={{ marginTop: 8, fontSize: ".88em", fontWeight: 700, color: "#b45309", lineHeight: 1.35 }}>
                  🏁 {athleteRaces.nextRaceCountdown.race.name}
                  {" · "}
                  {athleteRaces.nextRaceCountdown.days === 0
                    ? "¡Hoy es la carrera!"
                    : athleteRaces.nextRaceCountdown.days === 1
                      ? "falta 1 día"
                      : `faltan ${athleteRaces.nextRaceCountdown.days} días`}
                </div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await exportAthletePlanToPdf({
                    athlete,
                    workouts,
                    coachDisplayName,
                  });
                } catch (e) {
                  console.error(e);
                  alert(`No se pudo generar el PDF: ${e?.message || e}`);
                }
              }}
              className="pf-btn"
            >
              <Icon name="file" size={16} /> Exportar PDF
            </button>
            <button
              type="button"
              onClick={() => setPlanGenOpen(true)}
              className="pf-btn-soft"
            >
              <Icon name="target" size={16} /> Generar plan
            </button>
            {athletes.length > 1 ? (
              <button type="button" onClick={() => setCopyWeekOpen(true)} className="pf-btn">
                <Icon name="copy" size={16} /> Copiar semana
              </button>
            ) : null}
            <button type="button" onClick={() => setLightenOpen(true)} className="pf-btn">
              <Icon name="refresh" size={16} /> Aliviar semana
            </button>
            <button type="button" onClick={() => setExercisesOpen(true)} className="pf-btn">
              🏋️ Rutina de fuerza
            </button>
            {exercisesOpen ? (
              <Suspense fallback={null}>
                <ExerciseLibraryModal
                  mode="coach"
                  athletes={athletes}
                  preselectedAthleteId={athlete.id}
                  coachId={coachId}
                  notify={notify}
                  onClose={() => setExercisesOpen(false)}
                  onAssigned={() => { setExercisesOpen(false); refreshWorkouts(athlete.id, { silent: true }); }}
                />
              </Suspense>
            ) : null}
            {recapYearFor() ? (
              <button type="button" onClick={() => setRecapOpen(true)} className="pf-btn">
                <Icon name="sparkle" size={16} /> Resumen {recapYearFor()}
              </button>
            ) : null}
            {recapOpen ? (
              <YearRecapModal athleteId={athlete.id} athleteName={athlete.name} year={recapYearFor()} onClose={() => setRecapOpen(false)} />
            ) : null}
            {lightenOpen ? (
              <LightenWeekModal
                athlete={athlete}
                workouts={workouts}
                vdot={athleteVdot}
                watchConnected={calendarSectionProps.watchConnected === true}
                notify={notify}
                onClose={() => setLightenOpen(false)}
                onApplied={() => refreshWorkouts(athlete.id, { silent: true })}
              />
            ) : null}
            {copyWeekOpen ? (
              <CopyWeekModal
                athlete={athlete}
                athletes={athletes}
                coachId={coachId}
                sourceVdot={athleteVdot}
                notify={notify}
                onClose={() => setCopyWeekOpen(false)}
              />
            ) : null}
            <PushToWatchButton athleteId={athlete?.id} athleteName={athlete?.name} />
            {planGenOpen ? (
              <PlanGeneratorModal
                athlete={athlete}
                coachId={coachId}
                currentVdot={athleteVdot}
                notify={notify}
                onClose={() => setPlanGenOpen(false)}
                onAssigned={() => refreshWorkouts(athlete.id, { silent: true })}
              />
            ) : null}
            <StatusBadge status={athlete.status} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12, marginBottom: 24 }}>
            {[{ label: "Ritmo", value: athlete.pace || "—", icon: "⚡" }, { label: "Km/Semana", value: `${athlete.weekly_km}km`, icon: "📍" }, { label: "Adherencia", value: Number(athlete.workouts_total) > 0 ? `${Math.round((Number(athlete.workouts_done) || 0) / Number(athlete.workouts_total) * 100)}%` : "—", icon: "✅" }].map((m,i) => (
              <div key={i} style={{ background: "#f6f7f9", borderRadius: 12, padding: "12px 14px" }}>
                <div style={{ fontSize: ".72em", color: "#475569", fontWeight: 600 }}>{m.label}</div>
                <div style={{ fontSize: "1.25em", fontWeight: 800, color: "#0f172a", fontVariantNumeric: "tabular-nums" }}>{m.value}</div>
              </div>
            ))}
          </div>
          </div>
<div style={{ order: 2, marginBottom: 14 }}>
  <WeatherWidget compact athleteId={detailAthleteId} athleteName={athlete?.name || ""} />
</div>
          <div style={{ order: 5, marginBottom: 24, paddingBottom: 20, borderBottom: "1px solid #e2e8f0" }}>
            <div style={{ fontSize: ".65em", letterSpacing: ".15em", color: "#334155", textTransform: "uppercase", marginBottom: 12 }}>
              ZONAS FC
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end", marginBottom: 14 }}>
              <div style={{ flex: "1 1 120px", minWidth: 100 }}>
                <div style={{ fontSize: ".72em", color: "#64748b", marginBottom: 6 }}>FC máx (lpm)</div>
                <input
                  type="number"
                  min={30}
                  max={250}
                  placeholder="Ej: 185"
                  value={fcMaxInput}
                  onChange={(e) => setFcMaxInput(e.target.value)}
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 10px", color: "#0f172a", fontFamily: "inherit", fontSize: ".85em", outline: "none", boxSizing: "border-box" }}
                />
              </div>
              <div style={{ flex: "1 1 120px", minWidth: 100 }}>
                <div style={{ fontSize: ".72em", color: "#64748b", marginBottom: 6 }}>FC reposo (lpm)</div>
                <input
                  type="number"
                  min={RESTING_HR_MIN}
                  max={RESTING_HR_MAX}
                  placeholder="Ej: 48"
                  value={fcReposoInput}
                  onChange={(e) => setFcReposoInput(e.target.value)}
                  style={{ width: "100%", background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 10px", color: "#0f172a", fontFamily: "inherit", fontSize: ".85em", outline: "none", boxSizing: "border-box" }}
                />
              </div>
              <button
                type="button"
                onClick={saveAthleteFc}
                disabled={fcSaving}
                style={{
                  background: fcSaving ? "#e2e8f0" : "linear-gradient(135deg,#e86f28,#ff8a3d)",
                  border: "none",
                  borderRadius: 8,
                  padding: "10px 16px",
                  color: fcSaving ? "#64748b" : "white",
                  fontWeight: 800,
                  cursor: fcSaving ? "not-allowed" : "pointer",
                  fontFamily: "inherit",
                  fontSize: ".82em",
                }}
              >
                {fcSaving ? "Guardando…" : "Guardar FC"}
              </button>
            </div>
            {(() => {
              const { zones, warning } = computeHrZones(athlete.fc_max, athlete.fc_reposo);
              return zones.length ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {warning ? (
                  <div style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #fde68a", background: "#fffbeb", color: "#92400e", fontSize: ".72em", lineHeight: 1.45 }}>
                    {warning}
                  </div>
                ) : null}
                {zones.map((z) => (
                  <div key={z.zone}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4, fontSize: ".78em" }}>
                      <span style={{ color: "#0f172a", fontWeight: 600 }}>
                        Zona {z.zone}: {z.low}–{z.high} lpm
                      </span>
                      <span style={{ color: "#64748b", fontSize: ".72em" }}>{z.pctLabel}</span>
                    </div>
                    <div style={{ fontSize: ".72em", color: "#94a3b8", marginBottom: 4 }}>{z.label}</div>
                    <div style={{ height: 10, borderRadius: 5, background: "#e2e8f0", overflow: "hidden" }}>
                      <div style={{ height: "100%", width: "100%", background: z.color, borderRadius: 5, opacity: 0.95 }} />
                    </div>
                  </div>
                ))}
              </div>
              ) : (
              <div style={{ color: "#64748b", fontSize: ".82em" }}>
                Indica una FC máx válida y pulsa Guardar FC para ver las 5 zonas.
              </div>
              );
            })()}
          </div>

          {iosApp ? null : (
          <AthletePaymentsPanel
            athletePayments={athletePaymentsApi.athletePayments}
            loadingPayments={athletePaymentsApi.loadingPayments}
            paymentActionBusyId={athletePaymentsApi.paymentActionBusyId}
            openPaymentModal={athletePaymentsApi.openPaymentModal}
            updatePaymentStatus={athletePaymentsApi.updatePaymentStatus}
          />
          )}

          <FormaFatigaPanel workouts={workouts} loadingWorkouts={loadingWorkouts} />

          {/* Avisos: arriba del calendario. */}
          <div style={{ order: 2 }}>
          <ReadinessCard
            readiness={readiness}
            hasQualityToday={workouts.some((w) => String(w.scheduled_date).slice(0, 10) === formatLocalYMD(new Date()) && !w.done && ["interval", "tempo", "long", "race"].includes(w.type))}
          />
          {(() => {
            const pending = racesNeedingRecovery({ races: athleteRaces.races || [], workouts, todayYmd: formatLocalYMD(new Date()) })[0];
            if (!pending) return null;
            return (
              <div className="pf-adjust-req" style={{ background: "#f0fdf4", borderColor: "#86efac" }}>
                <div style={{ flex: "1 1 240px", minWidth: 0 }}>
                  <div style={{ fontWeight: 900, fontSize: ".95em", color: "#0f172a" }}>🏁 Terminó {pending.name}</div>
                  <div style={{ fontSize: ".82em", color: "#475569" }}>¿Cargar su recuperación post-carrera? Días de descanso y rodajes suaves que crecen.</div>
                </div>
                <button type="button" className="pf-btn-primary" onClick={() => setRecoveryRace(pending)}>Ver propuesta</button>
              </div>
            );
          })()}
          {recoveryRace ? (
            <RecoveryModal
              athlete={athlete}
              race={recoveryRace}
              workouts={workouts}
              vdot={athleteVdot}
              coachId={coachId}
              watchConnected={calendarSectionProps.watchConnected === true}
              notify={notify}
              onClose={() => setRecoveryRace(null)}
              onApplied={() => refreshWorkouts(athlete.id, { silent: true })}
            />
          ) : null}
          {adjustReq ? (
            <div className="pf-adjust-req">
              <div style={{ flex: "1 1 240px", minWidth: 0 }}>
                <div style={{ fontWeight: 900, fontSize: ".95em", color: "#0f172a" }}>{athlete?.name?.split(" ")[0]} no se siente al 100 %</div>
                <div style={{ fontSize: ".82em", color: "#475569", lineHeight: 1.45 }}>{requestSummary(adjustReq)}</div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="pf-btn-primary" onClick={() => setAdjustOpen(true)}>Ver propuesta</button>
                <button type="button" className="pf-btn" onClick={dismissAdjust}>Descartar</button>
              </div>
            </div>
          ) : null}
          {adjustOpen ? (
            <AdjustPlanModal
              athlete={athlete}
              workouts={workouts}
              vdot={athleteVdot}
              request={adjustReq}
              coachId={coachId}
              watchConnected={calendarSectionProps.watchConnected === true}
              notify={notify}
              onClose={() => setAdjustOpen(false)}
              onApplied={() => { setAdjustReq(null); refreshWorkouts(athlete.id, { silent: true }); }}
            />
          ) : null}
          {loadCard ? (
            <div className="pf-load-card" style={{ padding: "12px 16px", borderRadius: 12, marginBottom: 12, background: "#fef2f2", border: "1px solid #fca5a5", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 240px", minWidth: 0 }}>
                <div style={{ fontWeight: 900, fontSize: ".95em", color: "#0f172a" }}>{loadCard.title}</div>
                <div style={{ fontSize: ".82em", color: "#475569", lineHeight: 1.45 }}>{Math.round(loadCard.f.acuteKm)} km en 7 días vs {Math.round(loadCard.f.chronicKm)} km/sem de promedio. Riesgo de lesión.</div>
              </div>
              <button type="button" className="pf-btn-primary" onClick={() => setLightenOpen(true)}>Aliviar semana</button>
            </div>
          ) : null}
          <VdotSuggestionCard
            suggestion={vdotSuggest.suggestion}
            onApply={vdotSuggest.apply}
            onDismiss={vdotSuggest.dismiss}
            applying={vdotSuggest.applying}
          />
          {calendarSectionProps.watchConnected === true && !loadingWorkouts ? (
            <WatchHealthBanner health={watchConnectionHealth(workouts, formatLocalYMD(new Date()))} audience="coach" />
          ) : null}
          </div>
          <AthleteCalendarSection part="grid" {...calendarSectionProps} />
          {/* Contexto del atleta: debajo, para que al llegar no empuje el calendario. */}
          <div style={{ order: 4, marginBottom: 24 }}>
          <IntakeSummary athleteId={detailAthleteId} />
          <CoachPrivateNotes athleteId={detailAthleteId} coachId={coachId} />
          <BillingCard athleteId={detailAthleteId} notify={notify} payments={athletePaymentsApi.athletePayments} onRegisterPayment={athletePaymentsApi.openPaymentModal} />
          <Suspense fallback={null}><RunningFormHistory athleteId={detailAthleteId} compact /></Suspense>
          <UnplannedRunsList rows={unplannedRuns} onOpen={setUnplannedOpen} />
          <IntensityDistribution athleteId={athlete?.id} enabled={watchOn && heavyReady} />
          </div>

        </div>
      </div>

      <AthleteCalendarSection part="overlays" {...calendarSectionProps} />
      {unplannedOpen ? (
        <Suspense fallback={null}>
          <UnplannedRunDetailModal run={unplannedOpen} athleteName={athlete?.name || ""} vdot={athlete?.vdot || null} onClose={() => setUnplannedOpen(null)} />
        </Suspense>
      ) : null}

      <AthleteChatDock
        athlete={athlete}
        coachId={coachId}
        open={chatOpen}
        onOpen={() => setChatOpen(true)}
        onClose={() => setChatOpen(false)}
        unread={Number(unreadByAthlete[athleteKey]) || 0}
        chat={athleteChat}
      />

      <AthleteRaceOverlays
        raceCtxMenu={athleteRaces.raceCtxMenu}
        raceCtxMenuRef={athleteRaces.raceCtxMenuRef}
        ctxMenuRace={athleteRaces.ctxMenuRace}
        openRaceEditPanel={athleteRaces.openRaceEditPanel}
        openRaceMovePanel={athleteRaces.openRaceMovePanel}
        deleteRaceFromCalendar={athleteRaces.deleteRaceFromCalendar}
        racePanel={athleteRaces.racePanel}
        panelRace={athleteRaces.panelRace}
        raceEditForm={athleteRaces.raceEditForm}
        setRaceEditForm={athleteRaces.setRaceEditForm}
        raceMoveDate={athleteRaces.raceMoveDate}
        setRaceMoveDate={athleteRaces.setRaceMoveDate}
        raceActionBusy={athleteRaces.raceActionBusy}
        closeRacePanel={athleteRaces.closeRacePanel}
        saveRaceEdits={athleteRaces.saveRaceEdits}
        applyRaceMoveDate={athleteRaces.applyRaceMoveDate}
        raceModalOpen={athleteRaces.raceModalOpen}
        raceSaving={athleteRaces.raceSaving}
        raceForm={athleteRaces.raceForm}
        setRaceForm={athleteRaces.setRaceForm}
        closeRaceModal={athleteRaces.closeRaceModal}
        saveRace={athleteRaces.saveRace}
      />

      <WorkoutAnalysisOverlays
        adjustProposalModal={workoutAnalysis.adjustProposalModal}
        setAdjustProposalModal={workoutAnalysis.setAdjustProposalModal}
        applyAdjustment={workoutAnalysis.applyAdjustment}
        notify={notify}
        coachAnalysisModal={workoutAnalysis.coachAnalysisModal}
        setCoachAnalysisModal={workoutAnalysis.setCoachAnalysisModal}
        adjustLoading={workoutAnalysis.adjustLoading}
        adjustPlanWithAI={workoutAnalysis.adjustPlanWithAI}
      />

      <WorkoutRegistroModal
        workout={registroModal}
        athleteVdot={athleteVdot}
        registroLapsLoading={registroLapsLoading}
        registroBlocks={registroBlocks}
        registroComparison={registroComparison}
        onClose={() => setRegistroModal(null)}
        athleteName={athlete?.name || ""}
        canComment
        onSaveFeedback={saveCoachFeedback}
      />
      {iosApp ? null : (
      <AthletePaymentModal
        paymentModalOpen={athletePaymentsApi.paymentModalOpen}
        paymentForm={athletePaymentsApi.paymentForm}
        setPaymentForm={athletePaymentsApi.setPaymentForm}
        paymentSaving={athletePaymentsApi.paymentSaving}
        closePaymentModal={athletePaymentsApi.closePaymentModal}
        registerPayment={athletePaymentsApi.registerPayment}
      />
      )}

    </div>
  );
}

export default Athletes;
