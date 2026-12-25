import { fetchReadiness } from "../lib/readinessClient";
import React, { lazy, Suspense, useState, useEffect, useMemo, useCallback } from "react";
import EmptyState from "./shared/EmptyState";
import { SkeletonList } from "./shared/Skeleton";
import { supabase } from "../lib/supabase";
import { useAppResumeRefresh } from "../hooks/useAppResumeRefresh";
import {
  styles,
  sumWeekKm,
  currentWeekRangeYmd,
  normalizeWorkoutRow,
  isAuthLockContentionError,
  withAuthLockRetry,
  fetchUnreadMessageCounts,
  fetchActiveDeviceConnections,
  formatLocalYMD,
} from "./shared/appShared";
import { buildCoachAlerts } from "../../lib/coachAlerts.js";
import CoachAttentionInbox from "./CoachAttentionInbox";
import GroupWeekView from "./GroupWeekView";
import TeamAdherenceCard from "./TeamAdherenceCard";
const CoachQuickWorkout = lazy(() => import("./CoachQuickWorkout"));
const UnplannedRunDetailModal = lazy(() => import("./shared/UnplannedRunDetailModal"));
import { pushToWatch } from "../lib/watchPushClient";
import { formatCoachSessionLines, formatRpeValue, formatYmdLongEs, weekRpeAverages, weekSessionBreakdown } from "../../lib/weekStats.js";
import CoachRequestsInbox from "./CoachRequestsInbox";
import { IOS_FEATURE_UNAVAILABLE, isIosApp } from "../lib/platform";
import { useCoachRequests } from "../hooks/useCoachRequests";

const MONTH_INDEX = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
  Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
};

/** Días restantes hasta la carrera. Usa la medianoche local del navegador a propósito. */
export const getRaceMeta = (nextRace) => {
  if (!nextRace || typeof nextRace !== "string") return { name: "—", daysLeft: null };
  const [raceNameRaw, datePartRaw] = nextRace.split(" - ");
  const raceName = (raceNameRaw || "Próxima carrera").trim();
  const datePart = (datePartRaw || "").trim();
  const [monthAbbr, dayRaw] = datePart.split(/\s+/);
  const month = MONTH_INDEX[monthAbbr];
  const day = Number(dayRaw);
  if (month === undefined || !Number.isFinite(day)) {
    return { name: raceName, daysLeft: null };
  }
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let raceDate = new Date(today.getFullYear(), month, day);
  if (raceDate < today) raceDate = new Date(today.getFullYear() + 1, month, day);
  const diffMs = raceDate.getTime() - today.getTime();
  const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return { name: raceName, daysLeft };
};

export const ProgressBar = ({ value, total, color = "#ff8a3d" }) => (
  <div style={{ background: "#f1f5f9", borderRadius: 4, height: 5, overflow: "hidden", marginTop: 6 }}>
    <div style={{ width: `${(value / total) * 100}%`, height: "100%", background: color, borderRadius: 4 }} />
  </div>
);

/**
 * Panel coach: métricas de la semana + detalle por atleta.
 * Los atletas vienen del shell (misma lista que Athletes); solo se consultan
 * workouts de la semana (incluye coach_id del staff del equipo).
 */
function Dashboard({
  athletes = [],
  coachUserId,
  onSelect,
  onRequestAddAthlete,
  showAddAthleteForm,
  planLimitWarning,
  onGoToPlans,
  onDismissPlanLimitWarning,
  newAthlete,
  onChangeNewAthleteField,
  onSaveNewAthlete,
  onCancelAddAthlete,
  notify,
  onReloadAthletes,
}) {
  const S = styles;
  const { from: weekStart, to: weekEnd } = useMemo(() => currentWeekRangeYmd(new Date()), []);
  const weekRangeLabel = useMemo(
    () => `Semana del ${formatYmdLongEs(weekStart)} al ${formatYmdLongEs(weekEnd)}`,
    [weekStart, weekEnd],
  );

  const [weekWorkouts, setWeekWorkouts] = useState([]);
  const [historyWorkouts, setHistoryWorkouts] = useState(null);
  const [upcomingRaces, setUpcomingRaces] = useState(null);
  const [adjustRequests, setAdjustRequests] = useState([]);
  const [billingRows, setBillingRows] = useState({ billing: null, payments: null });
  const [unplannedRuns, setUnplannedRuns] = useState([]);
  const [unplannedOpen, setUnplannedOpen] = useState(null);
  // Bandeja "Requiere tu atención": próximos 7 días + chats sin leer.
  const [upcomingWorkouts, setUpcomingWorkouts] = useState(null);
  const [unreadByAthlete, setUnreadByAthlete] = useState({});
  const [watchConnectedIds, setWatchConnectedIds] = useState(null);
  const [readinessById, setReadinessById] = useState({});
  // Menú de un entreno abierto desde «Semana por atleta» (sin ir a Atletas).
  const [quickWorkout, setQuickWorkout] = useState(null);

  // Disposición del día (VFC/pulso/sueño) de los atletas con reloj conectado.
  useEffect(() => {
    if (!watchConnectedIds || !watchConnectedIds.size) return undefined;
    let cancelled = false;
    Promise.all([...watchConnectedIds].map(async (id) => [id, await fetchReadiness(id)]))
      .then((pairs) => { if (!cancelled) setReadinessById(Object.fromEntries(pairs.filter(([, r]) => r))); });
    return () => { cancelled = true; };
  }, [watchConnectedIds]);
  const [dashLoading, setDashLoading] = useState(true);

  const handleRequestAccepted = useCallback(async () => {
    if (typeof onReloadAthletes === "function") {
      await onReloadAthletes({ silent: true });
    }
  }, [onReloadAthletes]);

  const { pendingRequests, requestsBusyId, loadingRequests, updateCoachRequestStatus } = useCoachRequests({
    coachUserId,
    notify,
    onAccepted: handleRequestAccepted,
  });

  useEffect(() => {
    if (typeof sessionStorage === "undefined") return;
    if (sessionStorage.getItem("raf_scroll_coach_requests") !== "1") return;
    sessionStorage.removeItem("raf_scroll_coach_requests");
    const t = window.setTimeout(() => {
      document.getElementById("coach-pending-requests")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
    return () => window.clearTimeout(t);
  }, [pendingRequests.length]);

  const loadDashboardData = useCallback(async (silent) => {
    if (!coachUserId) {
      setWeekWorkouts([]);
      setDashLoading(false);
      return;
    }
    if (!silent) setDashLoading(true);
    const ws = weekStart;
    const we = weekEnd;
    try {
      await withAuthLockRetry(async () => {
        const { data: staffRows, error: staffErr } = await supabase
          .from("coach_staff")
          .select("staff_id")
          .eq("coach_id", coachUserId);
        if (isAuthLockContentionError(staffErr)) throw staffErr;
        const staffIds = (staffRows || []).map((s) => s.staff_id);
        // Workouts del coach y del staff (coach_id del autor del workout).
        const allCoachIds = [coachUserId, ...staffIds];

        const { data, error } = await supabase
          .from("workouts")
          .select("*")
          .in("coach_id", allCoachIds)
          .gte("scheduled_date", ws)
          .lte("scheduled_date", we);
        if (isAuthLockContentionError(error)) throw error;
        if (error) {
          console.error("Dashboard workouts:", error);
          setWeekWorkouts([]);
        } else {
          setWeekWorkouts((data || []).map(normalizeWorkoutRow));
        }

        // Extras de la bandeja de atención. Best effort: si fallan, el resto
        // del Panel sigue igual y "sin plan" simplemente no se evalúa.
        const today = new Date();
        const todayYmd = formatLocalYMD(today);
        const in7 = formatLocalYMD(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7));
        const { data: upData, error: upErr } = await supabase
          .from("workouts")
          .select("id, athlete_id, scheduled_date, title, structure, done, watch_pushed_at, watch_pushed_sig")
          .in("coach_id", allCoachIds)
          .gte("scheduled_date", todayYmd)
          .lte("scheduled_date", in7);
        if (isAuthLockContentionError(upErr)) throw upErr;
        setUpcomingWorkouts(upErr ? null : (upData || []));

        // Últimas 5 semanas: reloj sin sincronizar y carga (ACWR) en la bandeja.
        const from35 = formatLocalYMD(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 35));
        const { data: hData, error: hErr } = await supabase
          .from("workouts")
          .select("id, athlete_id, scheduled_date, title, type, done, total_km, actual_synced_at, intervals_activity_id, actual_distance_km, manual_distance_km")
          .in("coach_id", allCoachIds)
          .gte("scheduled_date", from35)
          .lte("scheduled_date", formatLocalYMD(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 21)));
        if (isAuthLockContentionError(hErr)) throw hErr;
        setHistoryWorkouts(hErr ? null : (hData || []));

        // Carreras A/B de los próximos 21 días: revisión de afinamiento.
        const { data: rData, error: rErr } = await supabase
          .from("races")
          .select("id, athlete_id, name, date, distance, priority")
          .in("coach_id", allCoachIds)
          .gte("date", formatLocalYMD(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 3)))
          .lte("date", formatLocalYMD(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 21)));
        if (isAuthLockContentionError(rErr)) throw rErr;
        setUpcomingRaces(rErr ? null : (rData || []));

        // Pedidos "no me siento al 100 %" pendientes (tabla nueva: best effort).
        // RLS ya limita a los atletas de este coach.
        const { data: aqData } = await supabase
          .from("athlete_adjust_requests")
          .select("id, athlete_id, reason, days, note, created_at")
          .eq("status", "pending");
        setAdjustRequests(aqData || []);

        // Carreras sin entreno programado (últimos 7 días). Tabla nueva: best effort.
        const from7 = formatLocalYMD(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7));
        const { data: uData, error: uErr } = await supabase
          .from("unplanned_activities")
          .select("id, athlete_id, activity_id, activity_date, name, sport, distance_km, duration_min, avg_pace_s, avg_hr, max_hr, elevation_m, started_at")
          .gte("activity_date", from7);
        setUnplannedRuns(uErr ? [] : (uData || []));

        // Cuotas (tablas nuevas: best effort; RLS limita a sus atletas).
        const { data: bData, error: bErr } = await supabase
          .from("athlete_billing")
          .select("athlete_id, amount, currency, due_day, remind_days, active, since_period")
          .eq("active", true);
        if (!bErr && bData?.length) {
          const since = new Date(Date.now() - 100 * 86400000).toISOString().slice(0, 10);
          const { data: pData } = await supabase
            .from("athlete_payments")
            .select("athlete_id, payment_date, status")
            .gte("payment_date", since);
          setBillingRows({ billing: bData, payments: pData || [] });
        } else {
          setBillingRows({ billing: null, payments: null });
        }
      });
    } catch (err) {
      console.error("Dashboard load:", err);
      setWeekWorkouts([]);
    } finally {
      if (!silent) setDashLoading(false);
    }
  }, [coachUserId, weekStart, weekEnd]);

  useEffect(() => {
    loadDashboardData(false);
  }, [loadDashboardData]);

  // Chats sin leer por atleta (misma consulta que la lista de Atletas).
  // Depende de la lista de ids: los atletas llegan del shell después del Panel.
  const athleteIdsKey = useMemo(() => (athletes || []).map((a) => a.id).join(","), [athletes]);
  const [unreadTick, setUnreadTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const ids = athleteIdsKey ? athleteIdsKey.split(",").map(Number) : [];
    fetchUnreadMessageCounts({ coachId: coachUserId, athleteIds: ids }).then(({ ok, byAthlete }) => {
      if (!cancelled && ok) setUnreadByAthlete(byAthlete);
    });
    // Quién tiene intervals.icu (vía al reloj). Si falla, no se evalúa el reloj.
    fetchActiveDeviceConnections(ids).then(({ ok, byAthlete }) => {
      if (cancelled) return;
      setWatchConnectedIds(ok
        ? new Set(Object.entries(byAthlete).filter(([, cs]) => cs.some((c) => c.provider === "intervals_icu")).map(([id]) => id))
        : null);
    });
    return () => { cancelled = true; };
  }, [athleteIdsKey, coachUserId, unreadTick]);

  // athletes/workouts NO estan en supabase_realtime (solo messages). Una
  // suscripcion aqui era ruido: el canal "ok" no traia eventos. El dashboard
  // se actualiza al volver a la app (resume) y al montar/cambiar de semana.
  useAppResumeRefresh(() => {
    loadDashboardData(true);
    setUnreadTick((n) => n + 1);
  }, Boolean(coachUserId));

  // Km de la semana a partir de los workouts que ya estan cargados (misma
  // consulta de siempre), no del weekly_km declarado en la ficha del atleta.
  const weekKm = useMemo(() => sumWeekKm(weekWorkouts), [weekWorkouts]);
  const weekSessions = useMemo(() => weekSessionBreakdown(weekWorkouts), [weekWorkouts]);

  const weekKmDonePct = weekKm.planned > 0 ? Math.round((weekKm.actual / weekKm.planned) * 100) : 0;

  const weekRpe = useMemo(() => weekRpeAverages(weekWorkouts), [weekWorkouts]);

  const globalAdherencePct = weekSessions.pct;

  const athleteRows = useMemo(() => {
    return (athletes || []).map((a) => {
      const forAthlete = weekWorkouts.filter((w) => String(w.athlete_id) === String(a.id));
      const sessions = weekSessionBreakdown(forAthlete);
      const { name: raceName, daysLeft } = getRaceMeta(a.next_race);
      return { athlete: a, sessions, adherencePct: sessions.pct, raceName, daysLeft, km: sumWeekKm(forAthlete) };
    });
  }, [athletes, weekWorkouts]);

  const coachAlerts = useMemo(() => buildCoachAlerts({
    athletes,
    weekWorkouts,
    history: historyWorkouts,
    races: upcomingRaces,
    adjustRequests,
    billing: billingRows.billing,
    payments: billingRows.payments,
    unplanned: unplannedRuns,
    readinessById,
    upcomingWorkouts: upcomingWorkouts || [],
    upcomingLoaded: upcomingWorkouts != null,
    unreadByAthlete,
    watchConnectedIds,
    todayYmd: formatLocalYMD(new Date()),
  }), [athletes, weekWorkouts, upcomingWorkouts, unreadByAthlete, watchConnectedIds, historyWorkouts, upcomingRaces, adjustRequests, readinessById, billingRows, unplannedRuns]);

  const maxWeeklyKm = useMemo(
    () => Math.max(1, ...athleteRows.map((r) => r.km.planned)),
    [athleteRows],
  );

  return (
    <div style={{ ...S.page, display: "flex", flexDirection: "column" }}>
      <div style={{ marginBottom: 28 }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16 }}>
          <div>
            <h1 style={S.pageTitle}>Panel</h1>
            <p style={{ color: "#475569", fontSize: ".82em", marginTop: 4 }}>{weekRangeLabel} · datos en vivo</p>
          </div>
          <button
            onClick={onRequestAddAthlete}
            style={{
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              borderRadius: 10,
              padding: "10px 14px",
              color: "#0f172a",
              cursor: "pointer",
              fontFamily: "inherit",
              fontSize: ".85em",
              fontWeight: 700,
              whiteSpace: "nowrap",
            }}
          >
            ＋ Nuevo Atleta
          </button>
        </div>
      </div>

      {athletes.length > 0 ? (
        <CoachAttentionInbox
          alerts={coachAlerts}
          loading={dashLoading}
          onOpenAthlete={(a) => a && onSelect(a)}
          onPushToWatch={async (a) => {
            const r = await pushToWatch({ athleteId: a?.id });
            if (r.ok) loadDashboardData(true);
            return r;
          }}
          cardStyle={S.card}
        />
      ) : null}
      {athletes.length > 1 ? (
        <GroupWeekView
          athletes={athletes}
          weekWorkouts={weekWorkouts}
          weekStartYmd={weekStart}
          todayYmd={formatLocalYMD(new Date())}
          onOpenAthlete={(a) => a && onSelect(a)}
          onOpenWorkout={(a, w, anchor) => a && w && setQuickWorkout({ athlete: a, workoutId: w.id, anchor })}
          unplanned={unplannedRuns}
          onOpenUnplanned={(a, u) => setUnplannedOpen({ athlete: a, run: u })}
        />
      ) : null}
      <TeamAdherenceCard
        athletes={athletes}
        history={historyWorkouts}
        todayYmd={formatLocalYMD(new Date())}
        onOpenAthlete={(a) => a && onSelect(a)}
      />
      {unplannedOpen ? (
        <Suspense fallback={null}>
          <UnplannedRunDetailModal
            run={unplannedOpen.run}
            athleteName={unplannedOpen.athlete?.name || ""}
            vdot={unplannedOpen.athlete?.vdot || null}
            onClose={() => setUnplannedOpen(null)}
          />
        </Suspense>
      ) : null}
      {quickWorkout ? (
        <Suspense fallback={null}>
          <CoachQuickWorkout
            key={`${quickWorkout.athlete.id}-${quickWorkout.workoutId}`}
            athlete={quickWorkout.athlete}
            workoutId={quickWorkout.workoutId}
            anchor={quickWorkout.anchor}
            watchConnected={watchConnectedIds ? watchConnectedIds.has(String(quickWorkout.athlete.id)) : null}
            notify={notify}
            onChanged={() => loadDashboardData(true)}
            onClose={() => setQuickWorkout(null)}
          />
        </Suspense>
      ) : null}

      <div style={{ ...S.card, marginBottom: 16, border: pendingRequests.length ? "1px solid rgba(255,138,61,.4)" : "1px solid #e2e8f0" }}>
        <CoachRequestsInbox
          pendingRequests={pendingRequests}
          requestsBusyId={requestsBusyId}
          loading={loadingRequests}
          onAccept={(r) => updateCoachRequestStatus(r, "accepted")}
          onReject={(r) => updateCoachRequestStatus(r, "rejected")}
          emptyText="Cuando un atleta pida entrenador, la solicitud aparece aquí para que no tengas que ir a Configuración."
        />
      </div>

      {planLimitWarning ? (
        <div style={{ ...S.card, marginBottom: 16, border: "1px solid rgba(255,138,61,.4)", background: "#fffbeb" }}>
          <div style={{ color: "#92400e", fontSize: ".86em", fontWeight: 700, marginBottom: 10 }}>
            {isIosApp() ? IOS_FEATURE_UNAVAILABLE : planLimitWarning}
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={onDismissPlanLimitWarning}
              style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 12px", color: "#64748b", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: ".8em" }}
            >
              Cerrar
            </button>
            {isIosApp() ? null : (
            <button
              type="button"
              onClick={onGoToPlans}
              style={{ background: "linear-gradient(135deg,#0d9488,#14b8a6)", border: "none", borderRadius: 8, padding: "8px 12px", color: "#fff", fontWeight: 800, cursor: "pointer", fontFamily: "inherit", fontSize: ".8em" }}
            >
              Ver Planes
            </button>
            )}
          </div>
        </div>
      ) : null}

      {!dashLoading && athletes.length === 0 && !showAddAthleteForm ? (
        <div style={{ marginBottom: 20, borderRadius: 14, background: "linear-gradient(135deg,rgba(13,148,136,.07),rgba(20,184,166,.04))", border: "1px solid rgba(13,148,136,.25)", padding: "20px 22px" }}>
          <div style={{ fontWeight: 900, color: "#0f172a", fontSize: "1.05em", marginBottom: 6 }}>Bienvenido a RunningApexFlow</div>
          <div style={{ color: "#475569", fontSize: ".84em", marginBottom: 18 }}>Sigue estos pasos para comenzar a entrenar a tus atletas:</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ width: 28, height: 28, borderRadius: 999, background: "#0d9488", color: "#fff", fontWeight: 900, fontSize: ".8em", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>1</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800, color: "#0f172a", fontSize: ".88em" }}>Cuenta creada</div>
                <div style={{ color: "#64748b", fontSize: ".78em" }}>Ya tienes acceso a todas las funciones durante 7 dias</div>
              </div>
              <span style={{ color: "#0d9488", fontWeight: 900 }}>Listo</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ width: 28, height: 28, borderRadius: 999, background: "#ff8a3d", color: "#fff", fontWeight: 900, fontSize: ".8em", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>2</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800, color: "#0f172a", fontSize: ".88em" }}>Agrega tu primer atleta</div>
                <div style={{ color: "#64748b", fontSize: ".78em" }}>Comparte tu codigo de coach o invitalo por email</div>
              </div>
              <button type="button" onClick={onRequestAddAthlete} style={{ padding: "6px 14px", borderRadius: 8, border: "none", background: "linear-gradient(135deg,#ff8a3d,#d97706)", color: "#fff", fontWeight: 800, cursor: "pointer", fontFamily: "inherit", fontSize: ".75em", whiteSpace: "nowrap" }}>Agregar</button>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, opacity: 0.5 }}>
              <div style={{ width: 28, height: 28, borderRadius: 999, background: "#94a3b8", color: "#fff", fontWeight: 900, fontSize: ".8em", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>3</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800, color: "#0f172a", fontSize: ".88em" }}>Crea el primer workout</div>
                <div style={{ color: "#64748b", fontSize: ".78em" }}>Ve a Entrenamientos y usa el Builder con IA</div>
              </div>
              <span style={{ color: "#94a3b8", fontSize: ".75em", fontWeight: 700 }}>Pendiente</span>
            </div>
          </div>
        </div>
      ) : null}

      {showAddAthleteForm && (
        <div style={{ marginBottom: 22, background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 18 }}>
          <div style={{ fontSize: ".75em", letterSpacing: ".13em", color: "#475569", textTransform: "uppercase", marginBottom: 14 }}>
            Nuevo Atleta
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 14 }}>
            <div>
              <div style={{ fontSize: ".72em", color: "#64748b", marginBottom: 6 }}>Nombre</div>
              <input
                value={newAthlete.name}
                onChange={e => onChangeNewAthleteField("name", e.target.value)}
                placeholder="Ej: Carlos Rojas"
                style={{ width: "100%", background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", color: "#0f172a", fontFamily: "inherit", fontSize: ".85em", outline: "none", boxSizing: "border-box" }}
              />
            </div>
            <div>
              <div style={{ fontSize: ".72em", color: "#64748b", marginBottom: 6 }}>Correo</div>
              <input
                type="email"
                value={newAthlete.email}
                onChange={e => onChangeNewAthleteField("email", e.target.value)}
                placeholder="atleta@correo.com"
                style={{ width: "100%", background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", color: "#0f172a", fontFamily: "inherit", fontSize: ".85em", outline: "none", boxSizing: "border-box" }}
              />
            </div>
            <div>
              <div style={{ fontSize: ".72em", color: "#64748b", marginBottom: 6 }}>Ritmo por km</div>
              <input
                value={newAthlete.pace}
                onChange={e => onChangeNewAthleteField("pace", e.target.value)}
                placeholder="Ej: 5:10/km"
                style={{ width: "100%", background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", color: "#0f172a", fontFamily: "inherit", fontSize: ".85em", outline: "none", boxSizing: "border-box" }}
              />
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <div style={{ fontSize: ".72em", color: "#64748b", marginBottom: 6 }}>Objetivo</div>
              <input
                value={newAthlete.goal}
                onChange={e => onChangeNewAthleteField("goal", e.target.value)}
                placeholder="Ej: Sub 3:45 Maratón"
                style={{ width: "100%", background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", color: "#0f172a", fontFamily: "inherit", fontSize: ".85em", outline: "none", boxSizing: "border-box" }}
              />
            </div>
            <div>
              <div style={{ fontSize: ".72em", color: "#64748b", marginBottom: 6 }}>Km semanales</div>
              <input
                type="number"
                value={newAthlete.weekly_km}
                onChange={e => onChangeNewAthleteField("weekly_km", e.target.value)}
                placeholder="Ej: 65"
                min="1"
                step="1"
                style={{ width: "100%", background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", color: "#0f172a", fontFamily: "inherit", fontSize: ".85em", outline: "none", boxSizing: "border-box" }}
              />
            </div>
            <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "flex-end" }}>
              <div style={{ fontSize: ".72em", color: "#64748b", paddingBottom: 2, textAlign: "right" }}>
                Se agrega con estado “En ruta” y calendario básico.
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <button
              onClick={onCancelAddAthlete}
              style={{
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
                borderRadius: 10,
                padding: "10px 14px",
                color: "#94a3b8",
                cursor: "pointer",
                fontFamily: "inherit",
                fontWeight: 700,
                fontSize: ".85em",
              }}
            >
              Cancelar
            </button>
            <button
              onClick={onSaveNewAthlete}
              style={{
                background: "linear-gradient(135deg,#e86f28,#ff8a3d)",
                border: "none",
                borderRadius: 10,
                padding: "10px 14px",
                color: "white",
                cursor: "pointer",
                fontFamily: "inherit",
                fontWeight: 800,
                fontSize: ".85em",
              }}
            >
              Guardar
            </button>
          </div>
        </div>
      )}

      {dashLoading ? (
        <SkeletonList count={3} label="Cargando métricas…" />
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(150px, 42vw), 1fr))", gap: 10, marginBottom: 24 }}>
            {[
              { label: "Atletas activos", value: athletes.length, sub: "Registrados bajo tu cuenta", icon: "🏃", color: "#ff8a3d" },
              { label: "Plan (todos los workouts)", value: `${weekKm.planned} km`, sub: "Suma del km planeado de todos los workouts de esta semana", icon: "📍", color: "#3b82f6" },
              {
                label: "Corrido (carreras hechas)",
                value: `${weekKm.actual} km`,
                sub: [
                  weekKm.planned > 0
                    ? `${weekKmDonePct}% del plan · solo carreras hechas`
                    : "Sin kilómetros planeados esta semana",
                  weekSessions.missingDistance > 0
                    ? `${weekSessions.missingDistance} sin distancia real`
                    : "",
                ].filter(Boolean).join(" · "),
                icon: "🏁",
                color: weekKm.planned > 0 && weekKm.actual >= weekKm.planned ? "#16a34a" : "#d97706",
              },
              {
                label: "Adherencia global",
                value: weekSessions.total ? `${globalAdherencePct}%` : "—",
                sub: weekSessions.total
                  ? formatCoachSessionLines(weekSessions).join(" · ")
                  : "Sin entrenamientos programados esta semana",
                icon: "✅",
                color: "#22c55e",
              },
              {
                label: "RPE carrera (promedio)",
                value: weekRpe.runAvg != null ? formatRpeValue(weekRpe.runAvg) : "—",
                sub: (
                  <>
                    <div>
                      {weekRpe.runAvg != null
                        ? `Promedio de RPE en carreras hechas (${weekRpe.runCount} sesiones)`
                        : "Ninguna carrera hecha con RPE esta semana"}
                    </div>
                    {weekRpe.strengthCount > 0 ? (
                      <div>{`RPE fuerza: ${formatRpeValue(weekRpe.strengthAvg)}`}</div>
                    ) : null}
                  </>
                ),
                icon: "📊",
                color: "#a855f7",
              },
            ].map((s, i) => (
              <div key={i} style={{ ...S.card, padding: 16, display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: ".78em", color: "#475569", fontWeight: 700 }}>
                  <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 999, background: s.color, flexShrink: 0 }} />
                  {s.label}
                </div>
                <div style={{ fontSize: "1.7em", fontWeight: 800, color: "#0f172a", fontVariantNumeric: "tabular-nums", lineHeight: 1.15 }}>{s.value}</div>
                <div style={{ fontSize: ".72em", color: "#475569", lineHeight: 1.4 }}>{s.sub}</div>
              </div>
            ))}
          </div>

          <h2 style={{ fontSize: "1em", fontWeight: 800, color: "#0f172a", margin: "0 0 12px" }}>Detalle por atleta</h2>
          <div style={{ ...S.card, padding: 0, overflow: "hidden", marginBottom: 24 }}>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: ".82em" }}>
                <thead>
                  <tr style={{ background: "#f1f5f9", textAlign: "left", color: "#94a3b8" }}>
                    <th style={{ padding: "12px 14px", fontWeight: 700 }}>Atleta</th>
                    <th style={{ padding: "12px 14px", fontWeight: 700 }}>Km sem · plan / corrido</th>
                    <th style={{ padding: "12px 14px", fontWeight: 700, minWidth: 160 }}>Adherencia (semana)</th>
                    <th style={{ padding: "12px 14px", fontWeight: 700 }}>Próxima carrera</th>
                    <th style={{ padding: "12px 14px", fontWeight: 700 }}>Días restantes</th>
                  </tr>
                </thead>
                <tbody>
                  {athleteRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: 14 }}>
                        <EmptyState compact icon="users" title="Aún no hay atletas" text="Usa «Nuevo Atleta» o invita con tu código para comenzar." />
                      </td>
                    </tr>
                  ) : (
                    athleteRows.map(({ athlete: a, sessions, adherencePct, raceName, daysLeft, km }) => (
                      <tr
                        key={a.id}
                        onClick={() => onSelect(a)}
                        style={{ borderTop: "1px solid #e2e8f0", cursor: "pointer" }}
                      >
                        <td style={{ padding: "12px 14px", color: "#0f172a", fontWeight: 600 }}>{a.name}</td>
                        <td style={{ padding: "12px 14px", color: "#64748b", fontVariantNumeric: "tabular-nums" }}>
                          {km.planned > 0 || km.actual > 0 ? (
                            <>
                              Plan {km.planned} ·{" "}
                              <span style={{ color: km.actual >= km.planned ? "#16a34a" : "#d97706", fontWeight: 700 }}>Corrido {km.actual}</span> km
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td style={{ padding: "12px 14px" }}>
                          <div style={{ fontSize: ".72em", color: "#64748b", marginBottom: 4 }}>
                            {sessions.total ? `${formatCoachSessionLines(sessions).join(" · ")} · ${adherencePct}%` : "Sin workouts esta semana"}
                          </div>
                          <ProgressBar value={sessions.done} total={sessions.total || 1} color={adherencePct >= 70 ? "#22c55e" : adherencePct >= 40 ? "#ff8a3d" : "#ef4444"} />
                        </td>
                        <td style={{ padding: "12px 14px", color: "#94a3b8", maxWidth: 200 }}>{raceName}</td>
                        <td style={{ padding: "12px 14px", color: "#cbd5e1", fontVariantNumeric: "tabular-nums" }}>
                          {daysLeft == null ? "—" : `${daysLeft} ${daysLeft === 1 ? "día" : "días"}`}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <h2 style={{ fontSize: "1em", fontWeight: 800, color: "#0f172a", margin: "0 0 12px" }}>Km programados esta semana, por atleta</h2>
          <div style={{ ...S.card, padding: "18px 16px 22px" }}>
            {athletes.length === 0 ? (
              <div style={{ color: "#64748b", fontSize: ".85em" }}>Sin datos para graficar.</div>
            ) : (
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-end",
                  justifyContent: "flex-start",
                  gap: 10,
                  minHeight: 140,
                  paddingTop: 8,
                }}
              >
                {athleteRows.map(({ athlete: a, km: weekKmForAthlete }) => {
                  const km = weekKmForAthlete.planned;
                  const hPct = Math.max(6, (km / maxWeeklyKm) * 100);
                  return (
                    <div
                      key={a.id}
                      style={{
                        flex: "1 1 0",
                        minWidth: 36,
                        maxWidth: 72,
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 8,
                      }}
                      title={`${a.name}: plan ${km} km · corrido ${weekKmForAthlete.actual} km`}
                    >
                      <div
                        style={{
                          width: "100%",
                          height: 110,
                          display: "flex",
                          alignItems: "flex-end",
                          justifyContent: "center",
                          background: "#f8fafc",
                          borderRadius: 8,
                          padding: "0 6px",
                          boxSizing: "border-box",
                        }}
                      >
                        <div
                          style={{
                            width: "72%",
                            height: `${hPct}%`,
                            maxHeight: "100%",
                            background: "linear-gradient(180deg,#fbbf24,#b45309)",
                            borderRadius: "6px 6px 2px 2px",
                            boxShadow: "0 0 12px rgba(255,138,61,.25)",
                          }}
                        />
                      </div>
                      <div style={{ fontSize: ".62em", color: "#94a3b8", textAlign: "center", lineHeight: 1.2, wordBreak: "break-word" }}>
                        {(a.name || "").split(/\s+/)[0]}
                      </div>
                      <div style={{ fontSize: ".65em", color: "#64748b", fontVariantNumeric: "tabular-nums" }}>{km} plan</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default Dashboard;
