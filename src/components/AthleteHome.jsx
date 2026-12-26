import React, { lazy, Suspense, useState, useEffect, useMemo, useCallback, useRef } from "react";
import { SkeletonList } from "./shared/Skeleton";
import { supabase } from "../lib/supabase";
import { IOS_FEATURE_UNAVAILABLE, isIosApp, soloAthleteIosLocked } from "../lib/platform";
import IosNoAccessScreen from "./IosNoAccessScreen";
import WeatherWidget, { useWeather } from "./WeatherWidget";
import { shareAthleteWeatherZone } from "../lib/weatherZone";
import InstallAppButton from "./InstallAppButton";
import CoachLinkActions from "./AthleteHome/CoachLinkActions";
import AchievementsGrid from "./AthleteHome/AchievementsGrid";
import AthleteFormaFatigaPanel from "./AthleteHome/AthleteFormaFatigaPanel";
import { AthleteHomeProgress, AthleteWeeklyStrip, AthleteMonthSummary } from "./AthleteHome/AthleteProgressPanel";
import WelcomeTour from "./shared/WelcomeTour";
import BrandMark from "./shared/BrandMark";
import AthleteNextWorkoutCard from "./AthleteHome/AthleteNextWorkoutCard";
import HeatPaceCard from "./AthleteHome/HeatPaceCard";
import NotFeelingModal from "./AthleteHome/NotFeelingModal";
import AthleteBillingBanner from "./AthleteHome/AthleteBillingBanner";
import AthleteWeeklySummaryCard from "./AthleteHome/AthleteWeeklySummaryCard";
import IntakeModal from "./AthleteHome/IntakeModal";
import ReadinessCard from "./shared/ReadinessCard";
import IntensityDistribution from "./shared/IntensityDistribution";
import { fetchReadiness } from "../lib/readinessClient";
import AthleteBottomNav from "./AthleteHome/AthleteBottomNav";
import Icon from "./shared/Icon";
import { useWatchConnected } from "../hooks/useWatchConnected";
import WatchHealthBanner from "./shared/WatchHealthBanner";
import { watchConnectionHealth } from "../lib/watchHealth";
import { claimRecentPersonalBest, personalBestText } from "../lib/personalBests";
import { recapYearFor } from "../lib/yearRecap";
import YearRecapModal from "./shared/YearRecapModal";
import { celebrate } from "../lib/celebrate";
import AthletePaymentsView from "./AthleteHome/AthletePaymentsView";
import { useAthleteSideChat } from "./AthleteHome/useAthleteSideChat";
import AthleteChatSheet from "./AthleteHome/AthleteChatSheet";
import AthleteSettingsPanel, { useCoachDirectory, AthleteProfileSessionFooter, signOutAthleteSession } from "./AthleteHome/AthleteSettingsPanel";
import { useAthleteWorkoutOverlays } from "./AthleteHome/useAthleteWorkoutOverlays";
import AthleteWorkoutOverlays from "./AthleteHome/AthleteWorkoutOverlays";
import AthleteOwnCalendar from "./AthleteHome/AthleteOwnCalendar";
import { useAthleteWorkoutRpe } from "./AthleteHome/useAthleteWorkoutRpe";
import AthleteRpeModal from "./AthleteHome/AthleteRpeModal";
import CelebrationHost from "./shared/CelebrationHost";
import {
  formatLocalYMD,
  normalizeAthlete,
  getRaceCountdownText,
  computeAchievementProgress,
  loadAthleteAchievementSnapshot,
  evaluateAndAwardAthleteAchievements,
  normalizeWorkoutRow,
  resolveCoachUserIdFromPublicCode,
  resolveDefaultCoachUserId,
  sendChatPushNotification,
  registerFcmToken,
} from "./shared/appShared";

/** Campos reales de public.workouts que AthleteHome / normalizeWorkoutRow leen.
 *  No incluir distance_km: esa columna no existe (PostgREST 400 y se vacía la lista). */
const ATHLETE_HOME_WORKOUT_COLUMNS = [
  "id",
  "athlete_id",
  "coach_id",
  "created_at",
  "scheduled_date",
  "type",
  "title",
  "total_km",
  "duration_min",
  "description",
  "structure",
  "done",
  "rpe",
  "manual_distance_km",
  "manual_duration_min",
  "manual_avg_hr",
  "manual_max_hr",
  "manual_calories",
  "athlete_notes",
  "completed_at",
  "actual_distance_km",
  "actual_duration_min",
  "actual_avg_pace_s",
  "actual_avg_hr",
  "actual_max_hr",
  "actual_elevation_m",
  "actual_synced_at",
  "intervals_activity_id",
  // Estado de envío al reloj (WatchStatusBadge). Sin estas columnas el atleta
  // veía siempre "Por enviar".
  "watch_pushed_at",
  "watch_pushed_sig",
  // Comentario del coach en el registro (requiere migración coach_feedback).
  "coach_feedback",
].join(",");

import { refreshFcmTokenIfGranted } from "../firebase.js";
import { Capacitor } from "@capacitor/core";
import { registerNativePush, consumePendingDeepLink, subscribeDeepLink } from "../lib/nativePush";
import { useAppResumeRefresh } from "../hooks/useAppResumeRefresh";
import { setResumeUiBusy } from "../lib/resumeGuard";

const ChallengesHub = lazy(() => import("./ChallengesHub"));
const MarketplaceHub = lazy(() => import("./MarketplaceHub"));
const EvaluationView = lazy(() => import("./EvaluationView"));
const ExerciseLibraryModal = lazy(() => import("./exercises/ExerciseLibraryModal"));
const GuidedWorkoutPlayer = lazy(() => import("./exercises/GuidedWorkoutPlayer"));
const RunningFormAnalysis = lazy(() => import("./exercises/RunningFormAnalysis"));

const RAF_ATHLETE_NAV_TAB_KEY = "raf_athlete_tab";
const RAF_ATHLETE_EVAL_OPEN_KEY = "raf_athlete_eval_open";
const ATHLETE_NAV_TAB_IDS = ["home", "marketplace", "challenges", "eval", "profile"];

function readStoredAthleteNavTab() {
  if (typeof localStorage === "undefined") return "home";
  const raw = localStorage.getItem(RAF_ATHLETE_NAV_TAB_KEY);
  if (raw && ATHLETE_NAV_TAB_IDS.includes(raw)) return raw;
  return "home";
}

const RAF_ATHLETE_PROFILE_TAB_KEY = "raf_athlete_profile_tab";
const ATHLETE_PROFILE_TAB_IDS = ["logros", "forma", "mes", "config", "pagos"];
function readStoredAthleteProfileTab() {
  if (typeof localStorage === "undefined") return "logros";
  const raw = localStorage.getItem(RAF_ATHLETE_PROFILE_TAB_KEY);
  if (raw && ATHLETE_PROFILE_TAB_IDS.includes(raw)) return raw;
  return "logros";
}

const styles = {
  // maxWidth 100% + overflowX hidden: el coach contiene el overflow en <main overflowY:auto>;
  // el atleta no tiene ese main, y sin esto el grid 7-col (chips nowrap) ensancha el documento y desplaza Lun fuera de vista.
  page: { padding: "28px 32px", maxWidth: 1120, width: "100%", margin: "0 auto", boxSizing: "border-box", overflowX: "hidden", minWidth: 0 },
  pageTitle: { fontSize: "1.65em", fontWeight: 800, color: "#0f172a", margin: 0, letterSpacing: "-0.02em" },
  card: {
    background: "#ffffff",
    border: "1px solid #f1f5f9",
    borderRadius: 12,
    padding: 22,
    boxShadow: "0 1px 3px rgba(0,0,0,0.1)",
  },
};

export default function AthleteHome({ profile }) {
  const S = styles;
  const EMPTY_ARRAY = useMemo(() => [], []);
  const notifyCallback = useCallback((msg) => setMessage(msg), []);
  // Aviso pasajero para las push que llegan con la app abierta: se borra solo,
  // y solo si sigue siendo el mismo texto (no pisa un mensaje posterior).
  const notifyPush = useCallback((msg) => {
    setMessage(msg);
    setTimeout(() => setMessage((cur) => (cur === msg ? "" : cur)), 4200);
  }, []);
  const normalizeWorkoutRowStable = useCallback(normalizeWorkoutRow, []);
  const [athleteInfo, setAthleteInfo] = useState(null);
  const [authFullName, setAuthFullName] = useState("");
  const [coachName, setCoachName] = useState(null);
  const [coachAvatarUrl, setCoachAvatarUrl] = useState("");
  // Se guarda la URL que fallo, no un booleano, para que una foto nueva vuelva
  // a intentarse en vez de quedarse con el emoji.
  const [coachAvatarFailedUrl, setCoachAvatarFailedUrl] = useState("");
  const [coachCodeInput, setCoachCodeInput] = useState("");
  const [coachCodeSaving, setCoachCodeSaving] = useState(false);
  const [coachCodeMsg, setCoachCodeMsg] = useState("");
  const [workouts, setWorkouts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [iosSigningOut, setIosSigningOut] = useState(false);
  const [athleteNotRegistered, setAthleteNotRegistered] = useState(false);
  const [showEvaluation, setShowEvaluation] = useState(false);
  const [athleteActiveTab, setAthleteActiveTab] = useState(() => readStoredAthleteNavTab());
  const [athleteProfileTab, setAthleteProfileTab] = useState(() => readStoredAthleteProfileTab());
  const [athleteChatOpen, setAthleteChatOpen] = useState(false);
  const [athleteTabRestored, setAthleteTabRestored] = useState(false);
  const [achievementsCatalog, setAchievementsCatalog] = useState([]);
  const [earnedAchievements, setEarnedAchievements] = useState([]);
  const [achProgress, setAchProgress] = useState(null);
  const [athleteEvaluations, setAthleteEvaluations] = useState([]);
  const [pushInviteDismissed, setPushInviteDismissed] = useState(() =>
    typeof localStorage !== "undefined" && localStorage.getItem("raf_push_invite_dismissed") === "1",
  );
  const { weather, geo: weatherGeo, getWorkoutWeatherNote } = useWeather();
  // Su coach ve el clima de la zona del atleta (redondeada a ~11 km).
  useEffect(() => { shareAthleteWeatherZone(weather, weatherGeo); }, [weather, weatherGeo]);
  const [intervalsConnected, setIntervalsConnected] = useState(false);
  const [intervalsRefreshNonce, setIntervalsRefreshNonce] = useState(0);
  const [findCoachCodeInput, setFindCoachCodeInput] = useState("");
  const [findCoachCodeBusy, setFindCoachCodeBusy] = useState(false);
  const [coachRequestBusy, setCoachRequestBusy] = useState(false);
  const [coachRequestPending, setCoachRequestPending] = useState(false);
  const [coachRequestMsg, setCoachRequestMsg] = useState("");

  const profileUserId = profile?.user_id ?? null;

  useEffect(() => {
    if (typeof localStorage === "undefined") {
      setAthleteTabRestored(true);
      return;
    }
    let evalOpen = localStorage.getItem(RAF_ATHLETE_EVAL_OPEN_KEY);
    if (evalOpen == null) {
      const legacy = localStorage.getItem(RAF_ATHLETE_NAV_TAB_KEY);
      if (legacy === "evaluation" || legacy === "home") {
        localStorage.setItem(RAF_ATHLETE_EVAL_OPEN_KEY, legacy);
        evalOpen = legacy;
        if (legacy === "evaluation") {
          localStorage.setItem(RAF_ATHLETE_NAV_TAB_KEY, "home");
        }
      }
    }
    if (evalOpen === "evaluation") setShowEvaluation(true);
    if (evalOpen === "home") setShowEvaluation(false);
    setAthleteTabRestored(true);
  }, []);

  useEffect(() => {
    if (!athleteTabRestored || typeof localStorage === "undefined") return;
    localStorage.setItem(RAF_ATHLETE_EVAL_OPEN_KEY, showEvaluation ? "evaluation" : "home");
  }, [showEvaluation, athleteTabRestored]);

  useEffect(() => {
    if (!athleteTabRestored) return undefined;
    if (typeof document === "undefined" || typeof localStorage === "undefined") return undefined;
    const onVisibilityChange = () => {
      if (document.visibilityState !== "hidden") return;
      localStorage.setItem(RAF_ATHLETE_EVAL_OPEN_KEY, showEvaluation ? "evaluation" : "home");
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => { document.removeEventListener("visibilitychange", onVisibilityChange); };
  }, [showEvaluation, athleteTabRestored]);

  useEffect(() => {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(RAF_ATHLETE_PROFILE_TAB_KEY, athleteProfileTab);
  }, [athleteProfileTab]);

  // Tras OAuth de intervals.icu el callback vuelve con ?tab=profile&profile_tab=config
  // (y ?intervals=...) para mostrar IntervalsConnect y el aviso del reloj.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (tab !== "profile") return;
    setAthleteActiveTab("profile");
    const profileTab = params.get("profile_tab");
    if (profileTab && ATHLETE_PROFILE_TAB_IDS.includes(profileTab)) {
      setAthleteProfileTab(profileTab);
    }
    params.delete("tab");
    params.delete("profile_tab");
    // Dejar ?intervals=... para que IntervalsConnect muestre el banner.
    const qs = params.toString();
    window.history.replaceState({}, "", window.location.pathname + (qs ? `?${qs}` : ""));
  }, []);

  const prevProfileUserIdRef = useRef(null);

  /**
   * Trae y normaliza los workouts del atleta.
   *
   * SILENCIOSA a proposito: no toca setLoading ni la pestaña abierta, porque
   * tambien corre al volver a la app y taparle la pantalla al atleta cada vez
   * que sale y entra seria peor que no refrescar.
   *
   * Si la consulta falla NO vacia la lista: quedarse con lo ultimo bueno es
   * mejor que dejar el calendario en blanco por un fallo de red.
   *
   * @returns {Promise<{ok: boolean, rows: Array|null}>}
   */
  const refreshWorkouts = useCallback(async (athleteId) => {
    if (!athleteId) return { ok: false, rows: null };
    const { data, error } = await supabase
      .from("workouts")
      .select(ATHLETE_HOME_WORKOUT_COLUMNS)
      .eq("athlete_id", athleteId)
      .order("scheduled_date", { ascending: true });
    if (error) {
      console.error("Error cargando workouts atleta:", error);
      return { ok: false, rows: null };
    }
    const rows = (data || []).map(normalizeWorkoutRow);
    setWorkouts(rows);
    return { ok: true, rows };
  }, []);

  useEffect(() => {
    if (profileUserId == null) {
      prevProfileUserIdRef.current = null;
      setAthleteInfo(null);
      setWorkouts([]);
      setAthleteEvaluations([]);
      setLoading(false);
      return;
    }
    if (prevProfileUserIdRef.current === profileUserId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const markInitialLoadFinished = () => { if (!cancelled) prevProfileUserIdRef.current = profileUserId; };
    const load = async () => {
      setLoading(true);
      setMessage("");
      setAthleteNotRegistered(false);
      const { data: authData, error: authErr } = await supabase.auth.getUser();
      if (cancelled) return;
      const metaName =
        (typeof authData?.user?.user_metadata?.full_name === "string" &&
          authData.user.user_metadata.full_name.trim()) ||
        "";
      if (!cancelled) setAuthFullName(metaName);
      const userEmail = authData?.user?.email?.trim();
      if (authErr || !userEmail) {
        console.error("Error obteniendo sesión:", authErr);
        setAthleteInfo(null); setWorkouts([]); setAthleteEvaluations([]); setLoading(false);
        if (!userEmail) setMessage("No se pudo obtener el email de tu cuenta.");
        return;
      }
      const { data: athleteRows, error: athleteErr } = await supabase.from("athletes").select("*").ilike("email", userEmail).limit(1);
      if (cancelled) return;
      if (athleteErr) {
        console.error("Error cargando atleta:", athleteErr);
        setAthleteInfo(null); setWorkouts([]); setAthleteEvaluations([]); setLoading(false);
        return;
      }
      const athleteRow = athleteRows?.[0];
      if (!athleteRow) {
        setAthleteInfo(null); setWorkouts([]); setAthleteEvaluations([]);
        setAthleteNotRegistered(true); setLoading(false);
        markInitialLoadFinished();
        return;
      }
      setAthleteInfo(athleteRow);
      if (authData?.user?.id) {
        const { error: linkErr } = await supabase.from("athletes").update({ user_id: authData.user.id }).eq("id", athleteRow.id);
        if (linkErr) console.warn("[AthleteHome] link user_id:", linkErr);
      }
      const [wOut, eRes] = await Promise.all([
        refreshWorkouts(athleteRow.id),
        supabase.from("athlete_evaluations").select("vdot, created_at").eq("athlete_id", athleteRow.id).order("created_at", { ascending: true }),
      ]);
      if (cancelled) return;
      const evalRows = eRes.data;
      if (eRes.error) console.warn("[AthleteHome] athlete_evaluations:", eRes.error);
      if (!wOut.ok) {
        // En la carga inicial no hay nada que preservar, y dejar la lista vacia
        // es lo que hace que se pinte el estado "sin entrenos" en vez de nada.
        setWorkouts([]); setAthleteEvaluations(evalRows || []);
      } else {
        const normalizedWorkouts = wOut.rows;
        setAthleteEvaluations(evalRows || []);
        if ((normalizedWorkouts || []).some((w) => w.done)) {
          setTimeout(() => {
            if (cancelled) return;
            (async () => {
              try {
                const { snapshot, progress } = await evaluateAndAwardAthleteAchievements(athleteRow.id);
                if (cancelled) return;
                setAchievementsCatalog(snapshot.achievements || []);
                setEarnedAchievements(snapshot.earned || []);
                setAchProgress(progress || computeAchievementProgress(normalizedWorkouts.filter((w) => w.done)));
              } catch (e) { console.warn("[AthleteHome] evaluateAndAwardAthleteAchievements (fondo):", e); }
            })();
          }, 0);
        }
      }
      setLoading(false);
      markInitialLoadFinished();
      // Push en segundo plano: registrar el token no debe retrasar el calendario.
      if (authData?.user?.id) {
        void (async () => {
          if (isIosApp()) return;
          try {
            if (Capacitor.isNativePlatform()) {
              await registerNativePush({ notify: notifyPush });
            } else {
              const tok = await refreshFcmTokenIfGranted();
              if (tok) await registerFcmToken(tok);
            }
          } catch (e) {
            console.warn("[AthleteHome] push token:", e);
          }
        })();
      }
    };
    load();
    return () => { cancelled = true; };
  }, [profileUserId, notifyPush, refreshWorkouts]);

  const workoutsAchSyncKey = useMemo(() => (workouts || []).map((w) => `${w.id}:${w.done ? 1 : 0}:${w.rpe ?? ""}`).join("|"), [workouts]);

  const hasPremiumAccess = useMemo(() => {
    const isAthleteOfAdminCoach = athleteInfo?.coach_id === "b5c9e44a-6695-4800-99bd-f19b05d2f66f";
    return isAthleteOfAdminCoach || String(athleteInfo?.athlete_plan).toLowerCase() === "premium";
  }, [athleteInfo?.coach_id, athleteInfo?.athlete_plan]);

  useEffect(() => {
    if (!athleteTabRestored || !athleteInfo?.id) return;
    // Opcion C: 1 evaluacion gratis, despues requiere premium
    if (!hasPremiumAccess && athleteEvaluations.length >= 1) setShowEvaluation(false);
  }, [athleteInfo?.id, athleteInfo?.athlete_plan, athleteInfo?.coach_id, athleteTabRestored, hasPremiumAccess]);

  // Nombre y foto del coach asignado, en la misma consulta a coach_public.
  useEffect(() => {
    if (!profile?.coach_id) {
      setCoachName(null);
      setCoachAvatarUrl("");
      return;
    }
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("coach_public")
        .select("name, avatar_url")
        .eq("user_id", profile.coach_id)
        .maybeSingle();
      if (cancelled) return;
      if (data?.name) setCoachName(data.name);
      setCoachAvatarUrl(data?.avatar_url || "");
    })();
    return () => { cancelled = true; };
  }, [profile?.coach_id]);

  const athleteName = useMemo(() => {
    const looksLikeEmail = (s) => /@/.test(String(s || ""));
    const pick = (s) => {
      const t = String(s || "").trim();
      if (!t || looksLikeEmail(t)) return "";
      return t;
    };
    return (
      pick(profile?.name) ||
      pick(athleteInfo?.name) ||
      pick(authFullName) ||
      "Atleta"
    );
  }, [profile?.name, athleteInfo?.name, authFullName]);
  const handleAthleteNavTabChange = useCallback((tabId) => {
    setAthleteChatOpen(false);
    setAthleteActiveTab(tabId);
    if (typeof localStorage !== "undefined") localStorage.setItem(RAF_ATHLETE_NAV_TAB_KEY, tabId);
  }, []);

  const iosApp = isIosApp();
  useEffect(() => {
    if (!iosApp) return;
    if (athleteActiveTab === "marketplace") handleAthleteNavTabChange("home");
  }, [iosApp, athleteActiveTab, handleAthleteNavTabChange]);
  useEffect(() => {
    if (!iosApp) return;
    if (athleteProfileTab === "pagos") setAthleteProfileTab("logros");
  }, [iosApp, athleteProfileTab]);

  /**
   * Salta al destino de un aviso push. La web lo recibe en la URL y la APK en
   * el `data` de la notificacion, pero la navegacion es la misma. Usa
   * handleAthleteNavTabChange para que el tab persista igual que un cambio
   * manual.
   */
  const applyAthleteDeepLink = useCallback((type) => {
    if (type === "weekly_summary") {
      handleAthleteNavTabChange("home");
      // Baja hasta la tarjeta del resumen (puede tardar en montarse).
      let tries = 0;
      const go = () => {
        const el = document.getElementById("athlete-weekly-summary");
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        else if ((tries += 1) < 12) window.setTimeout(go, 300);
      };
      window.setTimeout(go, 250);
    } else if (type === "athlete_calendar" || type === "streak_risk") {
      handleAthleteNavTabChange("home");
    } else if (type === "athlete_chat") {
      handleAthleteNavTabChange("home");
      setAthleteChatOpen(true);
    }
  }, [handleAthleteNavTabChange]);

  const [nativeDeepLinkTick, setNativeDeepLinkTick] = useState(0);

  // Un tap con la app ya montada no vuelve a ejecutar el efecto de abajo por si
  // solo (en la APK no hay recarga ni cambio de URL): el plugin avisa y este
  // contador lo despierta.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    return subscribeDeepLink(() => setNativeDeepLinkTick((n) => n + 1));
  }, []);

  // Deep link desde notificaciones push (tipos athlete_*). El destino se
  // consume una sola vez para no reprocesarlo al recargar ni al re-renderizar.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const open = params.get("open");
    if (open && open.startsWith("athlete_")) {
      applyAthleteDeepLink(open);
      params.delete("open"); params.delete("athlete_id"); params.delete("workout_id");
      const qs = params.toString();
      window.history.replaceState({}, "", window.location.pathname + (qs ? `?${qs}` : ""));
      return;
    }
    // En la APK la URL nunca cambia al tocar la notificacion: el destino lo
    // dejo el listener nativo.
    const pending = consumePendingDeepLink("athlete_");
    if (pending) applyAthleteDeepLink(String(pending.type));
  }, [nativeDeepLinkTick, applyAthleteDeepLink]);
  const nextRaceText = athleteInfo?.next_race ? `🏁 ${getRaceCountdownText(athleteInfo.next_race)}` : "🏁 Próxima carrera · fecha pendiente";
  const coachIdForChat = athleteInfo?.coach_id || null;
  const athleteChat = useAthleteSideChat({
    athleteId: athleteInfo?.id ?? null,
    coachId: coachIdForChat,
    athleteName,
    panelOpen: athleteChatOpen,
    notify: notifyCallback,
  });

  const loadIntervalsConnected = useCallback(async () => {
    if (!athleteInfo?.id) { setIntervalsConnected(false); return; }
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) { setIntervalsConnected(false); return; }
      const res = await fetch("/api/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ action: "status", athlete_id: athleteInfo.id }),
      });
      const d = await res.json().catch(() => ({}));
      setIntervalsConnected(Boolean(res.ok && d?.connected));
    } catch { setIntervalsConnected(false); }
  }, [athleteInfo?.id]);

  // "Sincronizar reloj": trae de intervals.icu las actividades de los últimos
  // 3 días y completa los entrenos pendientes (mismo flujo que el webhook).
  const [syncingWatch, setSyncingWatch] = useState(false);
  const syncWatchNow = useCallback(async () => {
    const athleteId = athleteInfo?.id;
    if (!athleteId || syncingWatch) return;
    setSyncingWatch(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) { setMessage("❌ Sesión expirada. Vuelve a entrar."); return; }
      const res = await fetch("/api/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ action: "sync-now", athlete_id: athleteId }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setMessage(`❌ ${d?.error || "No se pudo sincronizar"}`); return; }
      await refreshWorkouts(athleteId);
      setMessage(d.marked
        ? `✅ Sincronizado: ${d.marked} entreno${d.marked === 1 ? "" : "s"} completado${d.marked === 1 ? "" : "s"} con tu reloj`
        : d.activities
          ? "✅ Sincronizado: tus actividades ya estaban registradas"
          : "✅ Sincronizado: intervals.icu aún no tiene actividades de estos días. Si acabas de correr, abre intervals.icu y vuelve a intentarlo.");
    } catch (e) {
      setMessage(`❌ ${e?.message || "No se pudo sincronizar"}`);
    } finally {
      setSyncingWatch(false);
    }
  }, [athleteInfo?.id, syncingWatch, refreshWorkouts]);

  const workoutRpe = useAthleteWorkoutRpe({
    workouts,
    setWorkouts,
    athleteInfo,
    intervalsConnected,
    loadIntervalsConnected,
    setMessage,
    setAchievementsCatalog,
    setEarnedAchievements,
    setAchProgress,
  });

  // Al volver: workouts + ficha (nombre/avatar/coach/plan) + intervals.
  // El perfil (profiles) lo refresca App.jsx en el mismo resume.
  useAppResumeRefresh(() => {
    if (prevProfileUserIdRef.current !== profileUserId) return;
    const athleteId = athleteInfo?.id;
    if (!athleteId) return;
    void (async () => {
      await Promise.all([
        refreshWorkouts(athleteId),
        loadIntervalsConnected(),
        (async () => {
          const { data, error } = await supabase
            .from("athletes")
            .select("*")
            .eq("id", athleteId)
            .maybeSingle();
          if (error) {
            console.warn("[AthleteHome] resume athlete:", error);
            return;
          }
          if (data) setAthleteInfo(data);
        })(),
      ]);
      setIntervalsRefreshNonce((n) => n + 1);
    })();
  }, Boolean(athleteInfo?.id));

  useEffect(() => {
    setResumeUiBusy(Boolean(athleteChatOpen) || Boolean(String(athleteChat.chatDraft || "").trim()));
    return () => setResumeUiBusy(false);
  }, [athleteChatOpen, athleteChat.chatDraft]);

  useEffect(() => { loadIntervalsConnected(); }, [loadIntervalsConnected]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!athleteInfo?.id) { setAchievementsCatalog([]); setEarnedAchievements([]); setAchProgress(null); return; }
      const snapshot = await loadAthleteAchievementSnapshot(athleteInfo.id);
      if (cancelled) return;
      setAchievementsCatalog(snapshot.achievements || []);
      setEarnedAchievements(snapshot.earned || []);
      setAchProgress(computeAchievementProgress((workouts || []).filter((w) => w.done)));
    };
    load();
    return () => { cancelled = true; };
  }, [athleteInfo?.id, workoutsAchSyncKey]);


  // Solicitud de entrenador: la tabla coach_requests y el panel del coach ya
  // existian, faltaba que el atleta pudiera crear la fila.
  const requestCoach = useCallback(async () => {
    if (!athleteInfo?.id || !profile?.user_id) {
      setCoachRequestMsg("Aún estamos cargando tu ficha. Inténtalo en unos segundos.");
      return;
    }
    setCoachRequestBusy(true);
    setCoachRequestMsg("");
    try {
      const { data: existing, error: exErr } = await supabase
        .from("coach_requests")
        .select("id")
        .eq("athlete_user_id", profile.user_id)
        .eq("status", "pending")
        .limit(1);
      if (exErr) { console.error("[AthleteHome] solicitudes previas:", exErr); }
      if (existing?.length) {
        setCoachRequestPending(true);
        setCoachRequestMsg("Ya tienes una solicitud pendiente.");
        return;
      }
      const coachId = await resolveDefaultCoachUserId();
      if (!coachId) {
        setCoachRequestMsg("No hay entrenadores disponibles ahora mismo. Inténtalo más tarde.");
        return;
      }
      const { error } = await supabase.from("coach_requests").insert({
        athlete_user_id: profile.user_id,
        athlete_id: athleteInfo.id,
        coach_id: coachId,
        status: "pending",
      });
      if (error) {
        console.error("[AthleteHome] solicitar entrenador:", error);
        setCoachRequestMsg(error.message || "No se pudo enviar la solicitud.");
        return;
      }
      setCoachRequestPending(true);
      setCoachRequestMsg("Solicitud enviada. Tu entrenador la revisará pronto.");
      sendChatPushNotification({
        toUserId: coachId,
        title: "Nueva solicitud de atleta",
        body: `${athleteName} quiere entrenar contigo`,
        data: { type: "coach_request", athlete_id: athleteInfo.id },
        logLabel: "solicitud de entrenador",
      }).catch(() => {});
    } finally {
      setCoachRequestBusy(false);
    }
  }, [athleteInfo?.id, profile?.user_id, athleteName]);


  const athleteNeedsCoachLink = Boolean(athleteInfo) && !athleteNotRegistered && (athleteInfo.coach_id == null || athleteInfo.coach_id === "");

  // Solo se consulta si al atleta le falta coach, para no cargar nada de mas.
  useEffect(() => {
    if (!athleteNeedsCoachLink || !profile?.user_id) return undefined;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("coach_requests")
        .select("id")
        .eq("athlete_user_id", profile.user_id)
        .eq("status", "pending")
        .limit(1);
      if (cancelled || error) return;
      if (data?.length) setCoachRequestPending(true);
    })();
    return () => { cancelled = true; };
  }, [athleteNeedsCoachLink, profile?.user_id]);

  const linkAthleteToCoach = async (coachUserId) => {
    if (!athleteInfo?.id || !profile?.user_id || !coachUserId) return false;
    setMessage("");
    const { error: eAth } = await supabase.from("athletes").update({ coach_id: coachUserId }).eq("id", athleteInfo.id);
    if (eAth) { setMessage(eAth.message || "No se pudo vincular el coach."); return false; }
    const { error: eProf } = await supabase.from("profiles").update({ coach_id: coachUserId }).eq("user_id", profile.user_id);
    if (eProf) { setMessage(eProf.message || "No se pudo actualizar tu perfil. Revisa permisos o contacta soporte."); return false; }
    setAthleteInfo((prev) => (prev ? { ...prev, coach_id: coachUserId } : prev));
    const { data: wRows, error: wErr } = await supabase.from("workouts").select(ATHLETE_HOME_WORKOUT_COLUMNS).eq("athlete_id", athleteInfo.id).order("scheduled_date", { ascending: true });
    if (!wErr && wRows) setWorkouts((wRows || []).map(normalizeWorkoutRow));
    return true;
  };

  const connectCoachByCode = async () => {
    const code = findCoachCodeInput.trim().toUpperCase();
    if (!code) { setCoachCodeMsg("Ingresa el codigo de tu coach."); return; }
    setFindCoachCodeBusy(true);
    setCoachCodeMsg("");
    try {
      const coachId = await resolveCoachUserIdFromPublicCode(code);
      if (!coachId) { setCoachCodeMsg("No encontramos un coach con ese codigo. Verifica e intenta de nuevo."); return; }
      await linkAthleteToCoach(coachId);
      const { data: coachProf } = await supabase
        .from("coach_public")
        .select("name, avatar_url")
        .eq("user_id", coachId)
        .maybeSingle();
      if (coachProf?.name) setCoachName(coachProf.name);
      setCoachAvatarUrl(coachProf?.avatar_url || "");
      setCoachCodeMsg("Conectado con " + (coachProf?.name || "tu coach") + "!");
      setFindCoachCodeInput("");
    } catch (e) {
      setCoachCodeMsg("Error inesperado. Intenta de nuevo.");
    } finally { setFindCoachCodeBusy(false); }
  };

  const coachDir = useCoachDirectory({
    enabled: athleteProfileTab === "config",
    excludeCoachUserId: athleteInfo?.coach_id ?? null,
  });

  const workoutOverlays = useAthleteWorkoutOverlays({
    athleteId: athleteInfo?.id ?? null,
    athleteName: athleteInfo?.name,
    athleteGoal: athleteInfo?.goal,
    athleteFcMax: athleteInfo?.fc_max,
    coachId: athleteInfo?.coach_id ?? null,
    notify: notifyCallback,
    onNotesSaved: (id, athleteNotes) => {
      setWorkouts((prev) => prev.map((w) => (w.id === id ? { ...w, athlete_notes: athleteNotes } : w)));
    },
  });

  const watchConnected = useWatchConnected(athleteInfo?.id ?? null);
  const [recapOpen, setRecapOpen] = useState(false);
  const [notFeelingOpen, setNotFeelingOpen] = useState(false);
  const [exercisesOpen, setExercisesOpen] = useState(false);
  const [guidedWorkout, setGuidedWorkout] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [readiness, setReadiness] = useState(null);
  const [intakeState, setIntakeState] = useState("unknown"); // unknown | missing | done
  const [intakeOpen, setIntakeOpen] = useState(false);
  useEffect(() => {
    let cancelled = false;
    if (!athleteInfo?.id || !athleteInfo?.coach_id) return undefined;
    supabase.from("athlete_intake").select("athlete_id").eq("athlete_id", athleteInfo.id).maybeSingle()
      .then(({ data, error }) => { if (!cancelled && !error) setIntakeState(data ? "done" : "missing"); }, () => {});
    return () => { cancelled = true; };
  }, [athleteInfo?.id, athleteInfo?.coach_id]);
  useEffect(() => {
    let cancelled = false;
    if (watchConnected !== true || !athleteInfo?.id) return undefined;
    fetchReadiness(athleteInfo.id).then((r) => { if (!cancelled) setReadiness(r); });
    return () => { cancelled = true; };
  }, [watchConnected, athleteInfo?.id]);

  // Mejor marca reciente (datos del reloj): se celebra una vez por dispositivo.
  useEffect(() => {
    if (loading || !workouts.length) return;
    const hit = claimRecentPersonalBest(workouts, formatLocalYMD(new Date()));
    if (!hit) return;
    const t = personalBestText(hit.pbs[0]);
    celebrate({ kicker: "¡Nueva mejor marca!", title: t.value, text: `${t.label} (${t.before}).`, badge: "🏆" });
  }, [loading, workouts]);

  // Último VDOT evaluado (misma regla que AthleteOwnCalendar).
  const athleteHomeVdot = useMemo(() => {
    const rows = athleteEvaluations || [];
    const v = Number(rows[rows.length - 1]?.vdot);
    return Number.isFinite(v) && v > 0 ? v : 42.5;
  }, [athleteEvaluations]);

  const iosSoloLocked = iosApp && !loading && soloAthleteIosLocked({
    userId: profile?.user_id,
    coachId: athleteInfo?.coach_id ?? profile?.coach_id,
    athletePlan: profile?.athlete_plan ?? athleteInfo?.athlete_plan,
    expiresAt: profile?.subscription_expires_at ?? profile?.athlete_plan_expires_at,
  });
  if (iosSoloLocked) {
    return (
      <IosNoAccessScreen
        signingOut={iosSigningOut}
        onSignOut={async () => {
          if (iosSigningOut) return;
          setIosSigningOut(true);
          try { await signOutAthleteSession(); }
          finally { setIosSigningOut(false); }
        }}
      />
    );
  }

  return (
    <div className="pf-athlete-screen" style={{ ...S.page, maxWidth: 760, margin: "0 auto", paddingBottom: 96, overflowX: "hidden", overflowY: "visible", position: "relative" }}>
      <WelcomeTour role="athlete" userId={profile?.user_id} createdAt={profile?.created_at} name={profile?.name} />
      {message ? (
        <div style={{ ...S.card, border: `1px solid ${message.startsWith("✅") ? "rgba(34,197,94,.45)" : "rgba(239,68,68,.35)"}`, background: message.startsWith("✅") ? "rgba(34,197,94,.1)" : "rgba(239,68,68,.08)", color: message.startsWith("✅") ? "#166534" : "#fecaca", marginBottom: 14 }}>
          {message}
        </div>
      ) : null}
      <BrandMark size="sm" style={{ marginBottom: 14 }} />
      <h1 style={{ ...S.pageTitle, marginBottom: 14, overflowWrap: "anywhere" }}>Hola, {athleteName}</h1>
      <InstallAppButton />
{/* Con el boton flotante fuera, esta tarjeta es el unico acceso al chat, asi
    que se muestra en cuanto hay coach aunque su nombre aun no haya cargado. */}
{coachName || coachIdForChat ? (
        <div
          id="banner-coach-name"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "10px 14px",
            borderRadius: 12,
            background: "#fff7ed",
            border: "1px solid #fed7aa",
            marginBottom: 12,
          }}
        >
          {coachAvatarUrl && coachAvatarFailedUrl !== coachAvatarUrl ? (
            <img
              src={coachAvatarUrl}
              alt=""
              loading="lazy"
              onError={() => setCoachAvatarFailedUrl(coachAvatarUrl)}
              style={{ width: 34, height: 34, flexShrink: 0, borderRadius: "50%", objectFit: "cover", border: "1px solid rgba(255,138,61,.45)", display: "block" }}
            />
          ) : (
            <span style={{ fontSize: "1.2em", flexShrink: 0 }}>🏃</span>
          )}
          <div style={{ flex: "1 1 auto", minWidth: 0 }}>
            <div style={{ fontSize: ".68em", color: "#b45309", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".08em" }}>Tu coach</div>
            {/* El nombre se trunca para que el boton de chat no se salga de la
                tarjeta en pantallas estrechas. */}
            <div style={{ fontSize: ".9em", fontWeight: 800, color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{coachName || "Coach asignado"}</div>
          </div>
          <button
            type="button"
            onClick={() => setAthleteChatOpen(true)}
            aria-label="Abrir chat con tu coach"
            style={{
              flexShrink: 0,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              background: "#ea580c",
              border: "none",
              borderRadius: 999,
              minHeight: 36,
              padding: "7px 14px",
              color: "#fff",
              fontWeight: 800,
              fontSize: ".78em",
              fontFamily: "inherit",
              cursor: "pointer",
              boxShadow: "0 2px 8px rgba(234,88,12,.28)",
            }}
          >
            <Icon name="chat" size={16} /> Chat
          </button>
        </div>
      ) : null}
      {athleteNeedsCoachLink ? (
        <div
          style={{
            padding: "14px 16px",
            borderRadius: 12,
            background: "#fff7ed",
            border: "1px solid #fed7aa",
            marginBottom: 12,
          }}
        >
          <div style={{ fontSize: ".95em", fontWeight: 900, color: "#0f172a", marginBottom: 4 }}>
            {coachRequestPending ? "Tu solicitud fue enviada" : "Aún no tienes entrenador"}
          </div>
          <div style={{ fontSize: ".82em", color: "#475569", marginBottom: 12, lineHeight: 1.45 }}>
            {coachRequestPending
              ? "Un coach te contactará pronto. Mientras tanto el calendario estará vacío: tus entrenos aparecen cuando te acepten y te asignen un plan. Si ya tienes un código, conéctate aquí abajo."
              : "Conéctate con tu coach para recibir tus entrenamientos personalizados."}
          </div>
          <CoachLinkActions
            code={findCoachCodeInput}
            onCodeChange={(v) => { setFindCoachCodeInput(v); setCoachCodeMsg(""); }}
            onConnect={connectCoachByCode}
            connecting={findCoachCodeBusy}
            codeMsg={coachCodeMsg}
            onRequest={requestCoach}
            requesting={coachRequestBusy}
            requestPending={coachRequestPending}
            requestMsg={coachRequestMsg}
          />
        </div>
      ) : null}
      {athleteNotRegistered ? (
        <div style={{ padding: "14px 16px", borderRadius: 12, background: "#eff6ff", border: "1px solid #bfdbfe", marginBottom: 12 }}>
          <div style={{ fontSize: ".95em", fontWeight: 900, color: "#0f172a", marginBottom: 4 }}>Estamos preparando tu ficha</div>
          <div style={{ fontSize: ".82em", color: "#475569", lineHeight: 1.45 }}>
            Tu cuenta existe, pero todavía no encontramos tu ficha de atleta, así que aún no podemos mostrarte entrenamientos.
            Si acabas de registrarte, recarga la app en unos segundos. Si sigue igual, escríbenos y lo resolvemos.
          </div>
        </div>
      ) : null}
      {intakeState === "missing" ? (
        <button type="button" className="pf-intake-cta" onClick={() => setIntakeOpen(true)}>
          <b>📝 Completa tu ficha de ingreso</b>
          <span>2 minutos: objetivo, disponibilidad y lesiones. Tu coach la usa para tu plan.</span>
        </button>
      ) : null}
      {intakeOpen ? (
        <IntakeModal athleteId={athleteInfo.id} notify={notifyCallback} onClose={() => setIntakeOpen(false)} onSaved={() => setIntakeState("done")} />
      ) : null}
      {recapYearFor() && athleteInfo?.id ? (
        <button type="button" className="pf-year-recap-cta" onClick={() => setRecapOpen(true)}>
          <span className="t">Tu {recapYearFor()} corriendo</span>
          <span className="s">Km, mejores marcas y tu mejor mes · para compartir</span>
        </button>
      ) : null}
      {recapOpen ? (
        <YearRecapModal athleteId={athleteInfo.id} athleteName={athleteName} year={recapYearFor()} onClose={() => setRecapOpen(false)} />
      ) : null}
      {watchConnected === true && !loading ? (
        <WatchHealthBanner health={watchConnectionHealth(workouts, formatLocalYMD(new Date()))} audience="athlete" />
      ) : null}
      {athleteInfo?.id && !athleteNeedsCoachLink ? <AthleteBillingBanner athleteId={athleteInfo.id} /> : null}
      <AthleteNextWorkoutCard
        hideEmpty={athleteNeedsCoachLink || athleteNotRegistered}
        workouts={workouts}
        vdot={athleteHomeVdot}
        onOpenBriefing={workoutOverlays.openBriefing}
        onToggleDone={workoutRpe.toggleDone}
        watchConnected={watchConnected}
        onSyncWatch={syncWatchNow}
        syncingWatch={syncingWatch}
        loading={loading}
        onStartGuided={setGuidedWorkout}
      />
      {readiness && readiness.status !== "green" ? (
        <ReadinessCard
          readiness={readiness}
          audience="athlete"
          hasQualityToday={workouts.some((w) => w.scheduled_date === formatLocalYMD(new Date()) && !w.done && ["interval", "tempo", "long", "race"].includes(w.type))}
        />
      ) : null}
      {athleteInfo?.id && athleteInfo?.coach_id && !athleteNeedsCoachLink ? (
        <button type="button" className="pf-notfeeling-btn" onClick={() => setNotFeelingOpen(true)}>
          🤒 No me siento al 100 %
        </button>
      ) : null}
      {notFeelingOpen ? (
        <NotFeelingModal
          athleteId={athleteInfo.id}
          coachId={athleteInfo.coach_id}
          athleteName={athleteName}
          notify={notifyCallback}
          onClose={() => setNotFeelingOpen(false)}
        />
      ) : null}
      {!athleteNotRegistered ? (
        <button type="button" className="pf-ex-cta" onClick={() => setExercisesOpen(true)}>
          <span style={{ fontSize: 26 }} aria-hidden>🏋️</span>
          <span><b>Ejercicios en casa</b><span>Fuerza, core, pliometría y movilidad · modo guiado</span></span>
        </button>
      ) : null}
      {!athleteNotRegistered ? (
        <button type="button" className="pf-ex-cta" onClick={() => setFormOpen(true)}>
          <span style={{ fontSize: 26 }} aria-hidden>📹</span>
          <span><b>Analiza tu técnica</b><span>Video de perfil de 10 s · postura, apoyo, rebote y braceo</span></span>
        </button>
      ) : null}
      {formOpen ? (
        <Suspense fallback={null}>
          <RunningFormAnalysis
            athleteId={athleteInfo?.id ?? null}
            coachId={athleteNeedsCoachLink ? null : (athleteInfo?.coach_id ?? null)}
            athleteName={athleteName}
            notify={notifyCallback}
            onClose={() => setFormOpen(false)}
          />
        </Suspense>
      ) : null}
      {exercisesOpen || guidedWorkout ? (
        <Suspense fallback={null}>
          {exercisesOpen ? <ExerciseLibraryModal onClose={() => setExercisesOpen(false)} /> : null}
          {guidedWorkout ? (
            <GuidedWorkoutPlayer
              workout={guidedWorkout}
              onClose={() => setGuidedWorkout(null)}
              onComplete={() => {
                const w = guidedWorkout;
                setGuidedWorkout(null);
                if (!w.done) void workoutRpe.toggleDone(w);
              }}
            />
          ) : null}
        </Suspense>
      ) : null}
      <WeatherWidget />
{(() => {
        // Próximo entreno pendiente de hoy o mañana: ajuste de ritmo por calor.
        const t0 = formatLocalYMD(new Date());
        const t1 = formatLocalYMD(new Date(Date.now() + 86400000));
        const next = workouts
          .filter((w) => !w.done && (w.scheduled_date === t0 || w.scheduled_date === t1) && !["rest", "strength"].includes(w.type))
          .sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date))[0];
        if (!next || !weather?.heat) return null;
        return <HeatPaceCard weather={weather} approximate={weatherGeo?.approximate} workout={next} />;
      })()}
{(() => {
        if (weather?.heat && !weatherGeo?.approximate) return null; // la tarjeta de calor ya lo cubre
        const weatherNote = getWorkoutWeatherNote();
        const todayYmd2 = formatLocalYMD(new Date());
        const hasTodayWorkout = workouts.some((w) => w.scheduled_date === todayYmd2 && !w.done);
        if (!weatherNote || !hasTodayWorkout) return null;
        const isWarning = weather?.intensity === "warning";
        return (
          <div style={{ marginBottom: 14, padding: "12px 14px", borderRadius: 12, background: isWarning ? "rgba(239,68,68,.08)" : "rgba(245,158,11,.08)", border: isWarning ? "1px solid rgba(239,68,68,.3)" : "1px solid rgba(245,158,11,.3)" }}>
            <div style={{ fontWeight: 800, fontSize: ".82em", color: isWarning ? "#991b1b" : "#92400e", marginBottom: 4 }}>
              {isWarning ? "⚠️ Alerta clima" : "🌡️ Precaucion clima"}
            </div>
            <div style={{ fontSize: ".78em", color: isWarning ? "#b91c1c" : "#b45309", lineHeight: 1.5 }}>{weatherNote}</div>
          </div>
        );
      })()}

      {!athleteNotRegistered ? <AthleteWeeklySummaryCard workouts={workouts} /> : null}
      <AthleteHomeProgress cardStyle={S.card} workouts={workouts} />
      <IntensityDistribution athleteId={athleteInfo?.id} enabled={watchConnected === true} title="Cómo repartes tu esfuerzo" />

      <AthleteOwnCalendar
        athleteName={athleteInfo?.name || profile?.name || ""}
        cardStyle={S.card}
        workouts={workouts}
        loading={loading}
        evaluations={athleteEvaluations}
        onToggleDone={workoutRpe.toggleDone}
        onRateWorkout={workoutRpe.rateWorkout}
        onLogWithoutWatch={workoutRpe.logWithoutWatch}
        onOpenNot100={workoutOverlays.openNot100}
        onOpenBriefing={workoutOverlays.openBriefing}
        onStartGuided={setGuidedWorkout}
        athleteId={athleteNotRegistered ? null : (athleteInfo?.id ?? null)}
        watchConnected={watchConnected}
        onSyncWatch={syncWatchNow}
        syncingWatch={syncingWatch}
        emptyHint={
          athleteNeedsCoachLink && coachRequestPending
            ? "Vacío a propósito: tu solicitud ya está en camino. Un coach te asignará los entrenos cuando te acepte."
            : null
        }
      />

      <AthleteWeeklyStrip cardStyle={S.card} workouts={workouts} />

      <AthleteWorkoutOverlays
        briefingModal={workoutOverlays.briefingModal}
        briefingText={workoutOverlays.briefingText}
        briefingLoading={workoutOverlays.briefingLoading}
        onRegenerateBriefing={(w) => workoutOverlays.generateBriefing(w, { force: true })}
        onCloseBriefing={workoutOverlays.closeBriefing}
        not100Modal={workoutOverlays.not100Modal}
        not100Form={workoutOverlays.not100Form}
        setNot100Form={workoutOverlays.setNot100Form}
        not100Sending={workoutOverlays.not100Sending}
        onSendNot100={workoutOverlays.sendNot100Report}
        onCloseNot100={workoutOverlays.closeNot100}
      />


      <AthleteBottomNav active={athleteActiveTab} onChange={handleAthleteNavTabChange} iosApp={iosApp} />

      {athleteActiveTab !== "home" ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 9988, background: "rgba(15,23,42,.4)", display: "flex", alignItems: "flex-end" }}>
          <div className="pf-ios-safe-top pf-athlete-sheet-pad" style={{ width: "100%", height: "100%", background: "#fff", borderTopLeftRadius: 18, borderTopRightRadius: 18, overflowY: "auto", padding: 16, paddingBottom: 94 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div style={{ fontSize: "1.05em", fontWeight: 900, color: "#0f172a" }}>
                {athleteActiveTab === "marketplace" ? "Marketplace" : athleteActiveTab === "challenges" ? "Retos" : athleteActiveTab === "eval" ? "Evaluación VDOT" : "Perfil"}
              </div>
              <button type="button" onClick={() => handleAthleteNavTabChange("home")} style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 8, padding: "6px 10px", color: "#475569", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>✕</button>
            </div>

            {athleteActiveTab === "marketplace" && !iosApp ? (
              <Suspense fallback={<SkeletonList label="Cargando…" style={{ padding: 16 }} />}>
                <MarketplaceHub profileRole="athlete" currentUserId={profile?.user_id ?? null} coachUserId={null} notify={notifyCallback} styles={styles} />
              </Suspense>
            ) : null}

            {athleteActiveTab === "challenges" ? (
              <Suspense fallback={<SkeletonList label="Cargando retos..." style={{ padding: 16 }} />}>
                <ChallengesHub profileRole="athlete" currentUserId={profile?.user_id ?? null} athleteId={athleteInfo?.id ?? null} athleteCoachId={athleteInfo?.coach_id ?? null} isAthlete coachAthletes={EMPTY_ARRAY} workouts={workouts} notify={notifyCallback} styles={styles} normalizeWorkoutRow={normalizeWorkoutRowStable} />
              </Suspense>
            ) : null}

            {athleteActiveTab === "eval" ? (
              hasPremiumAccess ? (
                <Suspense fallback={<SkeletonList label="Cargando evaluación…" style={{ padding: 16 }} />}>
                  {!hasPremiumAccess && athleteEvaluations.length === 0 ? (
                <div style={{ padding: "10px 14px", borderRadius: 10, background: "rgba(255,138,61,.1)", border: "1px solid rgba(255,138,61,.3)", marginBottom: 14, fontSize: ".82em", color: "#b45309", fontWeight: 600 }}>
                  Tienes 1 evaluacion VDOT gratuita. Para evaluaciones ilimitadas, conecta un coach o activa Premium.
                </div>
              ) : null}
              <EvaluationView athletes={[normalizeAthlete(athleteInfo)]} currentUserId={profile?.user_id ?? null} notify={(msg) => setMessage(msg)} athleteOnlyId={athleteInfo?.id} />
                </Suspense>
              ) : iosApp ? (
                <div style={{ ...S.card, textAlign: "center" }}>
                  <p style={{ color: "#64748b", margin: 0 }}>{IOS_FEATURE_UNAVAILABLE}</p>
                </div>
              ) : (
                <div style={{ ...S.card, textAlign: "center" }}>
                  <p style={{ color: "#64748b" }}>La evaluación VDOT requiere Plan Premium Atleta.</p>
                  <button type="button" onClick={() => { setAthleteProfileTab("pagos"); handleAthleteNavTabChange("profile"); }} style={{ background: "linear-gradient(135deg,#e86f28,#ff8a3d)", border: "none", borderRadius: 10, padding: "10px 20px", color: "#fff", fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>Ir a Pagos para suscribirme</button>
                </div>
              )
            ) : null}

            {athleteActiveTab === "profile" ? (
              <div>
                <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                  <button type="button" onClick={() => setAthleteProfileTab("logros")} style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 10px", background: athleteProfileTab === "logros" ? "rgba(255,138,61,.14)" : "#fff", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>🏅 Logros</button>
                  <button type="button" onClick={() => setAthleteProfileTab("forma")} style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 10px", background: athleteProfileTab === "forma" ? "rgba(255,138,61,.14)" : "#fff", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>📊 Forma</button>
                  <button type="button" onClick={() => setAthleteProfileTab("mes")} style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 10px", background: athleteProfileTab === "mes" ? "rgba(255,138,61,.14)" : "#fff", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>📅 Mes</button>
                  <button type="button" onClick={() => setAthleteProfileTab("config")} style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 10px", background: athleteProfileTab === "config" ? "rgba(255,138,61,.14)" : "#fff", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>⚙️ Config</button>
                  {iosApp ? null : (
                  <button type="button" onClick={() => setAthleteProfileTab("pagos")} style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 10px", background: athleteProfileTab === "pagos" ? "rgba(255,138,61,.14)" : "#fff", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>💳 Pagos</button>
                  )}
                </div>

                {athleteProfileTab === "logros" ? (
                  <AchievementsGrid
                    cardStyle={S.card}
                    workouts={workouts}
                    evaluations={athleteEvaluations}
                    earnedAchievements={earnedAchievements}
                  />
                ) : null}

                {athleteProfileTab === "forma" ? (
                  <AthleteFormaFatigaPanel
                    cardStyle={S.card}
                    workouts={workouts}
                    hasPremiumAccess={hasPremiumAccess}
                    onGoToPagos={() => { setAthleteProfileTab("pagos"); handleAthleteNavTabChange("profile"); }}
                  />
                ) : null}

                {athleteProfileTab === "config" ? (
                  <AthleteSettingsPanel
                    cardStyle={S.card}
                    athleteId={athleteInfo?.id}
                    avatarUrl={athleteInfo?.avatar_url}
                    onAvatarSaved={(url) => setAthleteInfo((prev) => prev ? { ...prev, avatar_url: url } : prev)}
                    notify={notifyCallback}
                    coachName={coachName}
                    coachLink={{
                      code: findCoachCodeInput,
                      onCodeChange: (v) => { setFindCoachCodeInput(v); setCoachCodeMsg(""); },
                      onConnect: connectCoachByCode,
                      connecting: findCoachCodeBusy,
                      codeMsg: coachCodeMsg,
                      onRequest: requestCoach,
                      requesting: coachRequestBusy,
                      requestPending: coachRequestPending,
                      requestMsg: coachRequestMsg,
                      showRequest: athleteNeedsCoachLink,
                    }}
                    availableCoaches={coachDir.availableCoaches}
                    coachDirLoading={coachDir.coachDirLoading}
                    onRefreshDirectory={coachDir.loadCoachDirectory}
                    onSelectCoachCode={(code) => { setFindCoachCodeInput(code); setCoachCodeMsg(""); }}
                    intervalsRefreshNonce={intervalsRefreshNonce}
                  />
                ) : null}


                {athleteProfileTab === "mes" ? (
                  <AthleteMonthSummary cardStyle={S.card} workouts={workouts} />
                ) : null}

                {athleteProfileTab === "pagos" && !iosApp ? (
                  <AthletePaymentsView
                    cardStyle={S.card}
                    athleteId={athleteInfo?.id}
                    athletePlan={profile?.athlete_plan ?? athleteInfo?.athlete_plan}
                    subscriptionPeriod={profile?.subscription_period ?? athleteInfo?.subscription_period}
                    subscriptionExpiresAt={profile?.subscription_expires_at}
                    profileUserId={profile?.user_id}
                    profileCoachId={profile?.coach_id}
                    notify={notifyCallback}
                  />
                ) : null}

                <AthleteProfileSessionFooter notify={notifyCallback} cardStyle={S.card} />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <AthleteChatSheet
        open={athleteChatOpen}
        onClose={() => setAthleteChatOpen(false)}
        coachId={coachIdForChat}
        chatMessages={athleteChat.chatMessages}
        chatDraft={athleteChat.chatDraft}
        setChatDraft={athleteChat.setChatDraft}
        chatSending={athleteChat.chatSending}
        sendAthleteChat={athleteChat.sendAthleteChat}
      />


      <CelebrationHost />

      <AthleteRpeModal
        cardStyle={S.card}
        workoutSummaryModal={workoutRpe.workoutSummaryModal}
        intervalsConnected={intervalsConnected}
        forceManualFields={workoutRpe.forceManualFields}
        setForceManualFields={workoutRpe.setForceManualFields}
        manualSummaryForm={workoutRpe.manualSummaryForm}
        setManualSummaryForm={workoutRpe.setManualSummaryForm}
        manualSummarySaving={workoutRpe.manualSummarySaving}
        onSave={workoutRpe.saveManualWorkoutSummary}
        onClose={workoutRpe.closeWorkoutModal}
      />
    </div>
  );
}

