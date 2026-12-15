import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import EmptyState from "./shared/EmptyState";
import { SkeletonList } from "./shared/Skeleton";
import Icon from "./shared/Icon";
import IconLabel from "./shared/IconLabel";
import { supabase } from "../lib/supabase";
import {
  formatCopInt,
  getMarketplacePlanWorkoutRows,
  getPlanStartingWeeklyKm,
  getPlanPeakWeeklyKm,
  formatLocalYMD,
  addDays,
  insertAssignedWorkouts,
  asLibraryId,
} from "./shared/appShared";
import { readStructure } from "../lib/workoutStructure";
import { enrichStructureWithPaces, rescaleStructureToVdot, stripTestTimeGoalFromDescription, stripTestTimeGoalsFromStructure } from "../lib/enrichPace";
import { PLAN_CALIBRATION_VDOT } from "../lib/vdot";
import MarketplacePlanWorkoutsAccordion from "./shared/MarketplacePlanWorkoutsAccordion";
import { LIBRARY_LIST_COLUMNS, hydrateLibraryRows } from "../lib/libraryApi";
import { isIosApp } from "../lib/platform";

function toMonday(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

function MarketplaceHub({ profileRole, currentUserId, coachUserId = null, notify, styles }) {
  const S = styles;
  const isCoach = profileRole === "coach";
  const isAthlete = profileRole === "athlete";
  const isAdmin = profileRole === "admin";
  const iosApp = isIosApp();
  const [plans, setPlans] = useState([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [coachLibraryRows, setCoachLibraryRows] = useState([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [confirmedSalesList, setConfirmedSalesList] = useState([]);
  const [loadingConfirmedSales, setLoadingConfirmedSales] = useState(() => isCoach || isAdmin);
  const [editingMarketplacePlanId, setEditingMarketplacePlanId] = useState(null);
  const [editingPlanSnapshot, setEditingPlanSnapshot] = useState(null);
  const [planForm, setPlanForm] = useState({
    title: "", description: "", level: "intermedio",
    duration_weeks: "8", sessions_per_week: "4", price_cop: "120000", preview_workouts: [],
  });
  const [salesByPlanId, setSalesByPlanId] = useState({});
  const [purchasedPlans, setPurchasedPlans] = useState([]);
  const [loadingPurchasedPlans, setLoadingPurchasedPlans] = useState(false);
  const [selectedPurchasedPlan, setSelectedPurchasedPlan] = useState(null);
  const [ratingsByPlanId, setRatingsByPlanId] = useState({});
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [showStartDateModal, setShowStartDateModal] = useState(false);
  const [startDatePlan, setStartDatePlan] = useState(null);
  const [startDateValue, setStartDateValue] = useState(formatLocalYMD(new Date()));
  const [loadingCalendarSync, setLoadingCalendarSync] = useState(false);
  const [calendarSyncDone, setCalendarSyncDone] = useState({});
  const [selectedDays, setSelectedDays] = useState([]);
  // Km/semana que corre hoy el atleta que mira la tienda. Sirve para avisarle
  // si el plan arranca por encima de su base actual.
  const [athleteWeeklyKm, setAthleteWeeklyKm] = useState(null);

  const loadMarketplace = useCallback(async () => {
    setLoadingPlans(true);
    const { data, error } = await supabase.from("plan_marketplace").select("*").order("created_at", { ascending: false });
    setLoadingPlans(false);
    if (error) { console.error("plan_marketplace load:", error); setPlans([]); return; }
    setPlans(data || []);
  }, []);

  const loadSales = useCallback(async () => {
    const { data, error } = await supabase.from("plan_purchases").select("plan_id, payment_status, rating").order("created_at", { ascending: false });
    if (error) { console.error("plan_purchases load:", error); setSalesByPlanId({}); setRatingsByPlanId({}); return; }
    const salesMap = {};
    const ratingAcc = {};
    for (const row of data || []) {
      const pid = String(row.plan_id || "");
      if (!pid) continue;
      if (String(row.payment_status || "").toLowerCase() === "confirmed") salesMap[pid] = (salesMap[pid] || 0) + 1;
      if (row.rating != null && Number.isFinite(Number(row.rating))) {
        if (!ratingAcc[pid]) ratingAcc[pid] = { sum: 0, count: 0 };
        ratingAcc[pid].sum += Number(row.rating);
        ratingAcc[pid].count += 1;
      }
    }
    const ratingsMap = {};
    for (const [pid, acc] of Object.entries(ratingAcc)) ratingsMap[pid] = acc.count > 0 ? acc.sum / acc.count : 0;
    setSalesByPlanId(salesMap);
    setRatingsByPlanId(ratingsMap);
  }, []);

  const loadCoachLibrary = useCallback(async () => {
    if (!coachUserId) return;
    setLoadingLibrary(true);
    // Solo `structure`: la columna workout_structure se elimino en 0044.
    const { data, error } = await supabase.from("workout_library").select(LIBRARY_LIST_COLUMNS).eq("coach_id", coachUserId).eq("is_system", false).order("created_at", { ascending: false });
    setLoadingLibrary(false);
    if (error) { console.error("workout_library for marketplace:", error); setCoachLibraryRows([]); return; }
    setCoachLibraryRows(data || []);
  }, [coachUserId]);

  useEffect(() => { loadMarketplace(); loadSales(); }, [loadMarketplace, loadSales]);

  const loadPurchasedPlans = useCallback(async () => {
    if (!currentUserId || !isAthlete) { setPurchasedPlans([]); return; }
    setLoadingPurchasedPlans(true);
    try {
      const { data, error } = await supabase.from("plan_purchases").select("id, plan_id, price_paid, created_at, confirmed_at").eq("buyer_user_id", currentUserId).eq("payment_status", "confirmed").order("created_at", { ascending: false });
      if (error) { console.error("plan_purchases (purchased):", error); setPurchasedPlans([]); return; }
      if (!data || data.length === 0) { setPurchasedPlans([]); return; }
      const planIds = [...new Set(data.map((r) => r.plan_id).filter(Boolean))];
      const { data: planData, error: planErr } = await supabase.from("plan_marketplace").select("*").in("id", planIds);
      if (planErr) { console.error("plan_marketplace (purchased lookup):", planErr); setPurchasedPlans([]); return; }
      const planMap = {};
      for (const p of planData || []) planMap[String(p.id)] = p;
      const result = data.map((row) => {
        const plan = planMap[String(row.plan_id)];
        if (!plan) return null;
        return { purchaseId: row.id, purchasedAt: row.confirmed_at || row.created_at, pricePaid: row.price_paid, plan };
      }).filter(Boolean);
      setPurchasedPlans(result);
    } finally { setLoadingPurchasedPlans(false); }
  }, [currentUserId, isAthlete]);

  // Ventas ya cobradas. El coach no confirma pagos: solo ve lo que Wompi (o el
  // admin, para transferencias) dio por bueno. Las columnas buyer_name y
  // plan_title no existen en la tabla, hay que resolverlas por join.
  const plansRef = useRef(plans);
  plansRef.current = plans;

  const loadConfirmedSales = useCallback(async () => {
    if (!isCoach && !isAdmin) { setConfirmedSalesList([]); setLoadingConfirmedSales(false); return; }
    setLoadingConfirmedSales(true);
    const { data, error } = await supabase
      .from("plan_purchases")
      .select("id,plan_id,buyer_user_id,price_paid,coach_earnings,payment_status,confirmed_at,confirmed_source,created_at")
      .eq("payment_status", "confirmed")
      .order("created_at", { ascending: false });
    if (error) {
      console.error("plan_purchases confirmed:", error);
      setConfirmedSalesList([]); setLoadingConfirmedSales(false); return;
    }
    let rows = data || [];
    if (!isAdmin) {
      const uid = coachUserId || currentUserId;
      if (!uid) { setConfirmedSalesList([]); setLoadingConfirmedSales(false); return; }
      const myPlanIds = new Set((plansRef.current || []).filter((p) => String(p.coach_user_id || "") === String(uid)).map((p) => String(p.id)));
      rows = rows.filter((row) => myPlanIds.has(String(row.plan_id || "")));
    }
    const buyerIds = [...new Set(rows.map((r) => r.buyer_user_id).filter(Boolean))];
    const planIds = [...new Set(rows.map((r) => r.plan_id).filter(Boolean))];
    const [namesRes, plansRes] = await Promise.all([
      buyerIds.length ? supabase.from("user_names").select("user_id,name").in("user_id", buyerIds) : Promise.resolve({ data: [] }),
      planIds.length ? supabase.from("plan_marketplace").select("id,title").in("id", planIds) : Promise.resolve({ data: [] }),
    ]);
    const nameByUser = {};
    for (const r of namesRes.data || []) nameByUser[String(r.user_id)] = String(r.name || "").trim();
    const titleByPlan = {};
    for (const p of plansRes.data || []) titleByPlan[String(p.id)] = String(p.title || "").trim();
    setConfirmedSalesList(rows.map((row) => ({
      ...row,
      buyer_display: nameByUser[String(row.buyer_user_id)] || "Comprador",
      plan_display: titleByPlan[String(row.plan_id)] || String(row.plan_id || ""),
    })));
    setLoadingConfirmedSales(false);
  }, [isCoach, isAdmin, coachUserId, currentUserId]);

  // Volumen declarado en la ultima evaluacion del atleta (weekly_km_declared).
  // Si no hay evaluacion se usa el del perfil, y si tampoco hay se deja en null
  // para no comparar contra un dato inventado.
  useEffect(() => {
    if (!isAthlete || !currentUserId) {
      setAthleteWeeklyKm(null);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      const { data: authData } = await supabase.auth.getUser();
      if (cancelled) return;
      const email = authData?.user?.email?.trim();
      const byUser = await supabase.from("athletes").select("id, weekly_km").eq("user_id", currentUserId).limit(1);
      if (cancelled) return;
      let athleteRow = byUser.data?.[0] || null;
      if (!athleteRow && email) {
        const byEmail = await supabase.from("athletes").select("id, weekly_km").ilike("email", email).limit(1);
        if (cancelled) return;
        athleteRow = byEmail.data?.[0] || null;
      }
      if (!athleteRow) { setAthleteWeeklyKm(null); return; }
      const { data: evalRow, error } = await supabase
        .from("athlete_evaluations")
        .select("weekly_km_declared, test_date, created_at")
        .eq("athlete_id", athleteRow.id)
        .order("test_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (cancelled) return;
      if (error) console.warn("athlete_evaluations weekly_km:", error);
      // 0 km es un dato real (vuelve de una pausa), asi que solo se descarta si
      // la columna viene vacia.
      const declared = evalRow?.weekly_km_declared == null ? NaN : Number(evalRow.weekly_km_declared);
      if (Number.isFinite(declared) && declared >= 0) { setAthleteWeeklyKm(Math.round(declared)); return; }
      const profileKm = Number(athleteRow.weekly_km);
      setAthleteWeeklyKm(Number.isFinite(profileKm) && profileKm > 0 ? Math.round(profileKm) : null);
    })();
    return () => { cancelled = true; };
  }, [isAthlete, currentUserId]);

  useEffect(() => { loadPurchasedPlans(); }, [loadPurchasedPlans]);
  useEffect(() => {
    if (!isCoach && !isAdmin) {
      setConfirmedSalesList([]);
      setLoadingConfirmedSales(false);
      return;
    }
    // Esperar a que loadMarketplace termine: si corremos con plans=[],
    // el filtro deja la lista vacia y al llenar plans se refetch + parpadeo.
    if (loadingPlans) return;
    void loadConfirmedSales();
  }, [isCoach, isAdmin, loadingPlans, loadConfirmedSales]);
  useEffect(() => { if (!showPublishModal || !isCoach) return; loadCoachLibrary(); }, [showPublishModal, isCoach, loadCoachLibrary]);

  const plansVisible = useMemo(() => {
    const all = plans || [];
    return all.filter((p) => {
      const active = Boolean(p.is_active);
      const own = String(p.coach_user_id || "") === String((coachUserId || currentUserId) || "");
      if (isAdmin) return true;
      if (own) return true;
      return active && Boolean(p.is_approved);
    });
  }, [plans, coachUserId, currentUserId, isAdmin]);

  const coachOwnPlans = useMemo(() => (plans || []).filter((p) => String(p.coach_user_id || "") === String(coachUserId || "")), [plans, coachUserId]);

  /** Volumen de arranque y pico por plan, para las tarjetas y la ficha. */
  const volumeByPlanId = useMemo(() => {
    const map = {};
    for (const p of plansVisible) {
      map[String(p.id)] = { start: getPlanStartingWeeklyKm(p), peak: getPlanPeakWeeklyKm(p) };
    }
    return map;
  }, [plansVisible]);

  const selectedPlanVolume = useMemo(() => {
    if (!selectedPlan) return null;
    return volumeByPlanId[String(selectedPlan.id)]
      || { start: getPlanStartingWeeklyKm(selectedPlan), peak: getPlanPeakWeeklyKm(selectedPlan) };
  }, [selectedPlan, volumeByPlanId]);

  const handleBuyWithWompi = async (plan) => {
    if (isIosApp()) return;
    if (!currentUserId) { notify?.("Inicia sesión para comprar."); return; }
    setCheckoutLoading(String(plan.id));
    try {
      const { data: sessData } = await supabase.auth.getSession();
      const accessToken = sessData?.session?.access_token;
      if (!accessToken) { notify?.("Tu sesión expiró. Vuelve a iniciar sesión."); return; }
      const { data: purchaseRow, error: purchaseErr } = await supabase.from("plan_purchases").insert({
        plan_id: plan.id, buyer_user_id: currentUserId, coach_id: plan.coach_user_id || null,
        price_paid: Number(plan.price_cop || 0), platform_fee: Math.round(Number(plan.price_cop || 0) * 0.2),
        coach_earnings: Math.round(Number(plan.price_cop || 0) * 0.8), payment_method: "wompi", payment_status: "initiated",
      }).select().single();
      if (purchaseErr) { console.error("plan_purchases insert:", purchaseErr); notify?.(purchaseErr.message || "No se pudo iniciar la compra."); return; }
      const response = await fetch("/api/wompi-create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ payer_type: "marketplace_purchase", plan_key: null, plan_period: null, amount_cop: Number(plan.price_cop || 0), marketplace_plan_id: plan.id, marketplace_purchase_id: purchaseRow.id }),
      });
      const data = await response.json();
      if (!response.ok) { console.error("create-checkout marketplace:", data); notify?.(data?.error || "No se pudo iniciar el pago."); return; }
      const params = new URLSearchParams({
        "public-key": data.public_key, currency: data.currency,
        "amount-in-cents": String(data.amount_in_cents), reference: data.reference,
        "signature:integrity": data.signature, "redirect-url": data.redirect_url,
      });
      if (data.customer_email) params.set("customer-data:email", data.customer_email);
      window.location.href = `https://checkout.wompi.co/p/?${params.toString()}`;
    } catch (e) { console.error("handleBuyWithWompi exception:", e); notify?.("Error al iniciar el pago."); }
    finally { setCheckoutLoading(null); }
  };

  const openStartDateModal = (plan) => {
    setStartDatePlan(plan);
    setStartDateValue(formatLocalYMD(new Date()));
    setSelectedDays([]);
    setShowStartDateModal(true);
  };

  const loadPlanToCalendar = async () => {
    if (!startDatePlan || !currentUserId || !startDateValue) return;
    const sessPerWeek = Math.max(1, Number(startDatePlan.sessions_per_week) || 4);
    if (selectedDays.length !== sessPerWeek) {
      notify?.(`Debes seleccionar exactamente ${sessPerWeek} días de entrenamiento.`);
      return;
    }
    setLoadingCalendarSync(true);
    try {
      const { data: authData } = await supabase.auth.getUser();
      const userEmail = authData?.user?.email?.trim();
      if (!userEmail) { notify?.("No se pudo obtener tu cuenta. Intenta recargar."); return; }
      const { data: athleteRows, error: athErr } = await supabase.from("athletes").select("id, coach_id, fc_max").ilike("email", userEmail).limit(1);
      if (athErr || !athleteRows?.length) { notify?.("No encontramos tu perfil de atleta. Contacta a tu coach."); return; }
      const athleteId = athleteRows[0].id;
      const athleteFcMax = athleteRows[0].fc_max;
      const coachIdForWorkout = athleteRows[0].coach_id || startDatePlan.coach_user_id || null;
      // VDOT del atleta (mas reciente) para enriquecer target_pace desde target_hr
      // antes de cargar el plan a su calendario y evitar el "sin ritmos" en el reloj.
      const { data: evalRows } = await supabase
        .from("athlete_evaluations")
        .select("vdot, test_date")
        .eq("athlete_id", athleteId)
        .order("test_date", { ascending: false })
        .limit(1);
      const athleteVdot = Number(evalRows?.[0]?.vdot) || null;
      const planWorkouts = getMarketplacePlanWorkoutRows(startDatePlan);
      if (!planWorkouts.length) { notify?.("Este plan no tiene workouts configurados."); return; }
      const startDate = toMonday(new Date(`${startDateValue}T12:00:00`));
      const sortedDays = [...selectedDays].sort((a, b) => a - b);
      const rows = planWorkouts.map((w, idx) => {
        const week = w.week != null && w.week !== "" && Number(w.week) > 0
          ? Number(w.week)
          : Math.floor(idx / sessPerWeek) + 1;
        const sessionInWeek = idx % sessPerWeek;
        const dayOffset = sortedDays[sessionInWeek % sortedDays.length];
        const mondayOfWeek = addDays(startDate, (week - 1) * 7);
        const scheduledDate = formatLocalYMD(addDays(mondayOfWeek, dayOffset));
        const assignedTitle = w.title || `Sesión ${idx + 1}`;
        const fitnessTestFlag = w.is_fitness_test === true ? true : undefined;
        const structure = stripTestTimeGoalsFromStructure(
          assignedTitle,
          rescaleStructureToVdot(
            enrichStructureWithPaces(readStructure(w), athleteVdot, athleteFcMax),
            athleteVdot,
            PLAN_CALIBRATION_VDOT,
          ),
          fitnessTestFlag,
        );
        return {
          athlete_id: athleteId, coach_id: coachIdForWorkout, scheduled_date: scheduledDate,
          title: assignedTitle, type: w.type || "easy",
          total_km: Number(w.distance_km || w.total_km || 0), duration_min: Number(w.duration_min || 0),
          description: stripTestTimeGoalFromDescription(assignedTitle, w.description || "", fitnessTestFlag),
          structure, done: false,
          // Con que VDOT quedaron escritos estos ritmos, para poder recalcularlos
          // cuando el atleta vuelva a evaluarse.
          generated_with_vdot: Number(athleteVdot) || null,
          library_id: asLibraryId(w.library_id) || asLibraryId(w.id),
        };
      });
      const { error: insertErr } = await insertAssignedWorkouts(rows);
      if (insertErr) { console.error("loadPlanToCalendar insert:", insertErr); notify?.(insertErr.message || "Error al cargar el plan al calendario."); return; }
      setCalendarSyncDone((prev) => ({ ...prev, [String(startDatePlan.id)]: true }));
      setShowStartDateModal(false);
      setStartDatePlan(null);
      setSelectedDays([]);
      notify?.(`✅ ¡${rows.length} entrenamientos cargados a tu calendario desde el ${startDateValue}!`);
    } catch (e) { console.error("loadPlanToCalendar exception:", e); notify?.("Error inesperado al cargar el plan."); }
    finally { setLoadingCalendarSync(false); }
  };

  const selectedPlanIsOwner = useMemo(() => Boolean(selectedPlan && String(selectedPlan.coach_user_id || "") === String(currentUserId || "")), [selectedPlan, currentUserId]);
  const lockAfterWeek1 = Boolean(selectedPlan && !isAdmin && !selectedPlanIsOwner);
  const planPreviewHasLockedWeeks = useMemo(() => {
    if (!selectedPlan || !lockAfterWeek1) return false;
    const arr = getMarketplacePlanWorkoutRows(selectedPlan);
    for (let j = 0; j < arr.length; j++) {
      const w = arr[j];
      const wn = w?.week != null && w.week !== "" ? Number(w.week) : NaN;
      const key = Number.isFinite(wn) && wn > 0 ? wn : 0;
      if (key !== 1) return true;
    }
    return false;
  }, [selectedPlan, lockAfterWeek1]);
  const hidePurchaseCta = useMemo(() => Boolean(iosApp || isAdmin || selectedPlanIsOwner), [iosApp, isAdmin, selectedPlanIsOwner]);

  const approveMarketplaceRow = async (planId) => {
    const { error } = await supabase.from("plan_marketplace").update({ is_approved: true, is_active: true }).eq("id", planId);
    if (error) { notify?.(error.message || "No se pudo aprobar"); return; }
    notify?.("Plan aprobado"); loadMarketplace();
  };

  const rejectMarketplaceRow = async (planId) => {
    if (typeof window !== "undefined" && !window.confirm("¿Rechazar este plan?")) return;
    const { error } = await supabase.from("plan_marketplace").update({ is_approved: false, is_active: false }).eq("id", planId);
    if (error) { notify?.(error.message || "No se pudo rechazar"); return; }
    notify?.("Plan rechazado"); loadMarketplace();
  };

  const deleteMarketplacePlanCoach = async (plan) => {
    if (!plan?.id) return;
    const uid = coachUserId || currentUserId;
    const own = String(plan.coach_user_id || "") === String(uid || "");
    if (!own && !isAdmin) return;
    if (typeof window !== "undefined" && !window.confirm("¿Eliminar este plan del marketplace?")) return;
    const { error } = await supabase.from("plan_marketplace").delete().eq("id", plan.id);
    if (error) { notify?.(error.message || "No se pudo eliminar"); return; }
    if (String(selectedPlan?.id) === String(plan.id)) setSelectedPlan(null);
    notify?.("Plan eliminado"); loadMarketplace(); loadSales(); loadConfirmedSales();
  };

  const openEditMarketplacePlan = (plan) => {
    if (!plan) return;
    const uid = coachUserId || currentUserId;
    if (!uid && !isAdmin) return;
    const own = String(plan.coach_user_id || "") === String(uid || "");
    if (!own && !isAdmin) return;
    const libIds = (Array.isArray(plan.preview_workouts) ? plan.preview_workouts : []).map((w) => (w?.id != null ? String(w.id) : "")).filter(Boolean);
    setEditingMarketplacePlanId(plan.id);
    setEditingPlanSnapshot(plan);
    setPlanForm({ title: String(plan.title || ""), description: String(plan.description || ""), level: String(plan.level || "intermedio"), duration_weeks: String(plan.duration_weeks ?? 8), sessions_per_week: String(plan.sessions_per_week ?? 4), price_cop: String(plan.price_cop ?? 0), preview_workouts: libIds });
    setShowPublishModal(true);
  };

  const submitCoachPlan = async () => {
    const uid = coachUserId || currentUserId;
    if (!uid) return;
    const title = String(planForm.title || "").trim();
    if (!title) { notify?.("Ingresa un título"); return; }
    const description = String(planForm.description || "").trim();
    const durationWeeks = Math.max(1, Math.round(Number(planForm.duration_weeks) || 0));
    const sessionsPerWeek = Math.max(1, Math.round(Number(planForm.sessions_per_week) || 0));
    const priceCop = Math.max(0, Math.round(Number(String(planForm.price_cop).replace(/[^\d]/g, "")) || 0));
    const selectedPreview = (coachLibraryRows || []).filter((w) => planForm.preview_workouts.includes(String(w.id)));
    const { rows: hydratedPreview, error: hydErr } = await hydrateLibraryRows(selectedPreview);
    if (hydErr) { notify?.(hydErr.message || "No se pudo cargar la estructura de la biblioteca"); return; }
    const previewWorkouts = hydratedPreview.map((w) => ({ id: w.id, title: w.title, type: w.type, total_km: Number(w.total_km || 0), duration_min: Number(w.duration_min || 0), description: w.description || "", structure: Array.isArray(w.structure) ? w.structure : [], is_fitness_test: w.is_fitness_test === true }));
    const fallbackPreview = editingPlanSnapshot && Array.isArray(editingPlanSnapshot.preview_workouts) ? editingPlanSnapshot.preview_workouts : [];
    const fallbackSessions = editingPlanSnapshot ? getMarketplacePlanWorkoutRows(editingPlanSnapshot) : [];
    const outPreview = previewWorkouts.length > 0 ? previewWorkouts : fallbackPreview;
    const outSessions = previewWorkouts.length > 0 ? previewWorkouts : fallbackSessions.length > 0 ? fallbackSessions : outPreview;
    setSavingPlan(true);
    let error = null;
    if (editingMarketplacePlanId) {
      let upd = supabase.from("plan_marketplace").update({ title, description, level: String(planForm.level || "intermedio"), duration_weeks: durationWeeks, sessions_per_week: sessionsPerWeek, price_cop: priceCop, preview_workouts: outPreview, plan_sessions: outSessions }).eq("id", editingMarketplacePlanId);
      if (!isAdmin) upd = upd.eq("coach_user_id", uid);
      const res = await upd; error = res.error;
    } else {
      const res = await supabase.from("plan_marketplace").insert({ coach_user_id: uid, coach_id: uid, coach_name: "", title, description, level: String(planForm.level || "intermedio"), duration_weeks: durationWeeks, sessions_per_week: sessionsPerWeek, price_cop: priceCop, preview_workouts: outPreview, plan_sessions: outSessions, is_active: true, is_approved: false });
      error = res.error;
    }
    setSavingPlan(false);
    if (error) { console.error("plan_marketplace coach save:", error); notify?.(error.message || "No se pudo guardar el plan"); return; }
    notify?.(editingMarketplacePlanId ? "Plan actualizado." : "Plan enviado. Quedó pendiente de aprobación.");
    setShowPublishModal(false); setEditingMarketplacePlanId(null); setEditingPlanSnapshot(null);
    setPlanForm({ title: "", description: "", level: "intermedio", duration_weeks: "8", sessions_per_week: "4", price_cop: "120000", preview_workouts: [] });
    loadMarketplace(); loadSales(); loadConfirmedSales();
  };

  const cardStyle = { border: "1px solid #e2e8f0", borderRadius: 12, padding: "12px 14px", background: "#fff", boxShadow: "0 1px 2px rgba(15,23,42,.04)" };

  return (
    <div style={S.page}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <h1 style={{ ...S.pageTitle, marginBottom: 0 }}>Marketplace</h1>
        {isCoach && !iosApp ? (
          <button type="button" onClick={() => { setEditingMarketplacePlanId(null); setEditingPlanSnapshot(null); setPlanForm({ title: "", description: "", level: "intermedio", duration_weeks: "8", sessions_per_week: "4", price_cop: "120000", preview_workouts: [] }); setShowPublishModal(true); }} style={{ background: "var(--pf-navy)", border: "none", borderRadius: 9, padding: "8px 12px", color: "#fff", fontWeight: 800, cursor: "pointer", fontFamily: "inherit", fontSize: ".8em" }}>
            <IconLabel icon="plus">Publicar plan</IconLabel>
          </button>
        ) : null}
      </div>

      {isCoach ? (
        <div style={{ ...S.card, marginBottom: 14 }}>
          <div style={{ fontSize: ".72em", letterSpacing: ".12em", textTransform: "uppercase", color: "#64748b", marginBottom: 8 }}>Mis planes publicados</div>
          {coachOwnPlans.length === 0 ? <EmptyState compact icon="store" title="Aún no has publicado planes" text="Publica un plan y gana el 80 % de cada venta." /> : (
            <div style={{ display: "grid", gap: 10 }}>
              {coachOwnPlans.map((p) => {
                const sales = Number(salesByPlanId[String(p.id)] || 0);
                const price = Number(p.price_cop || 0);
                const coachEarnings = Math.round(price * sales * 0.8);
                const approved = p.is_approved === true || p.is_approved === "true";
                return (
                  <div key={p.id} style={{ ...cardStyle, background: "#f8fafc" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "flex-start" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <div style={{ fontWeight: 800 }}>{p.title}</div>
                          <span style={{ fontSize: ".62em", fontWeight: 900, letterSpacing: ".04em", textTransform: "uppercase", borderRadius: 999, padding: "4px 10px", border: approved ? "1px solid #86efac" : "1px solid #fdba74", background: approved ? "#dcfce7" : "#ffedd5", color: approved ? "#166534" : "#9a3412" }}>{approved ? "Aprobado" : "Pendiente"}</span>
                        </div>
                        <div style={{ fontSize: ".8em", color: "#64748b", marginTop: 4 }}>{p.duration_weeks} semanas · {p.sessions_per_week} sesiones/sem</div>
                      </div>
                      <div style={{ textAlign: "right" }}>
                        <div style={{ fontWeight: 800, color: approved ? "#16a34a" : "#b45309" }}>{approved ? "Visible en tienda" : "En revisión"}</div>
                        <div style={{ fontSize: ".78em", color: "#64748b", marginTop: 4 }}>Ventas: {sales}</div>
                      </div>
                    </div>
                    {iosApp ? null : (
                      <>
                        <div style={{ marginTop: 8, fontSize: ".82em", color: "#0f172a", fontWeight: 700 }}>Ganancia estimada: ${formatCopInt(coachEarnings)} COP</div>
                        <div style={{ marginTop: 4, fontSize: ".75em", color: "#64748b" }}>Tu ganancia: ${formatCopInt(Math.round(price * 0.8))} COP (80% del precio)</div>
                      </>
                    )}
                    <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button type="button" onClick={() => openEditMarketplacePlan(p)} style={{ border: "1px solid #bae6fd", background: "#f0f9ff", color: "#0369a1", borderRadius: 8, padding: "6px 10px", fontWeight: 800, cursor: "pointer", fontFamily: "inherit", fontSize: ".74em" }}><IconLabel icon="edit" size={14}>Editar</IconLabel></button>
                      <button type="button" onClick={() => deleteMarketplacePlanCoach(p)} style={{ border: "1px solid #fecaca", background: "#fef2f2", color: "#b91c1c", borderRadius: 8, padding: "6px 10px", fontWeight: 800, cursor: "pointer", fontFamily: "inherit", fontSize: ".74em" }}><IconLabel icon="trash" size={14}>Eliminar</IconLabel></button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {(isCoach || isAdmin) && !iosApp ? (
        <div style={{ ...S.card, marginBottom: 14 }}>
          <div style={{ fontSize: ".72em", letterSpacing: ".12em", textTransform: "uppercase", color: "#64748b", marginBottom: 8 }}>Ventas confirmadas</div>
          {loadingConfirmedSales ? <div style={{ color: "#64748b", fontSize: ".84em" }}>Cargando ventas…</div> : confirmedSalesList.length === 0 ? <div style={{ color: "#94a3b8", fontSize: ".84em" }}>Aún no tienes ventas confirmadas.</div> : (
            <div style={{ display: "grid", gap: 8 }}>
              {confirmedSalesList.map((row) => (
                <div key={row.id} style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: "10px 12px", background: "#f8fafc", display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                  <div style={{ fontSize: ".82em", color: "#334155" }}>
                    Plan: <strong>{row.plan_display}</strong> · ${formatCopInt(row.price_paid || 0)} COP · {row.buyer_display}
                    <div style={{ fontSize: ".82em", color: "#64748b", marginTop: 3 }}>
                      {row.confirmed_at ? new Date(row.confirmed_at).toLocaleDateString("es-CO") : new Date(row.created_at).toLocaleDateString("es-CO")}
                      {row.confirmed_source === "admin_manual" ? " · confirmada por administración" : row.confirmed_source === "wompi_webhook" ? " · pago verificado por Wompi" : ""}
                      {row.coach_earnings != null ? ` · tus ingresos: $${formatCopInt(row.coach_earnings)} COP` : ""}
                    </div>
                  </div>
                  <span style={{ fontSize: ".72em", fontWeight: 800, color: "#166534", background: "#dcfce7", border: "1px solid #86efac", borderRadius: 999, padding: "4px 10px" }}>Pagada</span>
                </div>
              ))}
            </div>
          )}
          <div style={{ marginTop: 10, fontSize: ".74em", color: "#94a3b8", lineHeight: 1.45 }}>
            Las compras se confirman automáticamente cuando Wompi aprueba el pago. Si un atleta pagó por transferencia, escribe a administración para que la valide.
          </div>
        </div>
      ) : null}

      {isAthlete && (purchasedPlans.length > 0 || loadingPurchasedPlans) ? (
        <div style={{ ...S.card, marginBottom: 14 }}>
          <div style={{ fontSize: ".72em", letterSpacing: ".12em", textTransform: "uppercase", color: "#64748b", marginBottom: 10 }}>Mis planes adquiridos</div>
          {loadingPurchasedPlans ? <div style={{ color: "#64748b", fontSize: ".84em" }}>Cargando tus planes…</div> : (
            <div style={{ display: "grid", gap: 10 }}>
              {purchasedPlans.map(({ purchaseId, purchasedAt, pricePaid, plan }) => {
                const alreadySynced = Boolean(calendarSyncDone[String(plan.id)]);
                return (
                  <div key={purchaseId} style={{ border: "1px solid #bbf7d0", borderRadius: 12, padding: "12px 14px", background: "var(--pf-success-soft)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 800, color: "#0f172a", marginBottom: 4 }}>{plan.title}</div>
                        <div style={{ fontSize: ".78em", color: "#64748b" }}>{plan.duration_weeks} semanas · {plan.sessions_per_week} sesiones/sem · {String(plan.level || "")}</div>
                        <div style={{ fontSize: ".75em", color: "#16a34a", fontWeight: 700, marginTop: 4 }}>
                          Comprado el {new Date(purchasedAt).toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" })}{iosApp ? "" : ` · $${Number(pricePaid || 0).toLocaleString("es-CO")} COP`}
                        </div>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-end" }}>
                        <button type="button" onClick={() => setSelectedPurchasedPlan(plan)} style={{ background: "var(--pf-success)", border: "none", borderRadius: 9, padding: "9px 14px", color: "#fff", fontWeight: 800, cursor: "pointer", fontFamily: "inherit", fontSize: ".8em", whiteSpace: "nowrap" }}>Ver plan completo</button>
                        {alreadySynced ? (
                          <div style={{ fontSize: ".75em", color: "#16a34a", fontWeight: 700, textAlign: "center" }}><IconLabel icon="check" size={14}>Cargado al calendario</IconLabel></div>
                        ) : (
                          <button type="button" onClick={() => openStartDateModal(plan)} style={{ background: "var(--pf-navy)", border: "none", borderRadius: 9, padding: "9px 14px", color: "#fff", fontWeight: 800, cursor: "pointer", fontFamily: "inherit", fontSize: ".8em", whiteSpace: "nowrap" }}><IconLabel icon="calendar" size={14}>Cargar al calendario</IconLabel></button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {loadingPlans ? <SkeletonList count={3} label="Cargando planes…" /> : plansVisible.length === 0 ? <EmptyState icon="store" title="No hay planes publicados todavía" text="Los planes que publiquen los coaches aparecerán aquí, listos para cargar a tu calendario." /> : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 12 }}>
          {plansVisible.map((p) => {
            const rating = Number(ratingsByPlanId[String(p.id)] || 0);
            const ratingStars = "★".repeat(Math.round(Math.min(5, Math.max(0, rating)))) + "☆".repeat(5 - Math.round(Math.min(5, Math.max(0, rating))));
            const coachUid = coachUserId || currentUserId;
            const approved = p.is_approved === true || p.is_approved === "true";
            const canManage = isAdmin || String(p.coach_user_id || "") === String(coachUid || "");
            const startKm = volumeByPlanId[String(p.id)]?.start ?? null;
            return (
              <div key={p.id} style={cardStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                  <div style={{ fontWeight: 800, color: "#0f172a", flex: 1, minWidth: 0 }}>{p.title}</div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                    <span style={{ fontSize: ".7em", borderRadius: 999, padding: "3px 8px", background: "rgba(14,165,233,.12)", color: "#0369a1", fontWeight: 800 }}>{String(p.level || "intermedio")}</span>
                    <span style={{ fontSize: ".58em", fontWeight: 900, letterSpacing: ".06em", textTransform: "uppercase", borderRadius: 999, padding: "3px 7px", border: approved ? "1px solid #86efac" : "1px solid #fdba74", background: approved ? "#dcfce7" : "#ffedd5", color: approved ? "#166534" : "#9a3412" }}>{approved ? "Aprobado" : "Pendiente"}</span>
                  </div>
                </div>
                <div style={{ fontSize: ".78em", color: "#64748b", marginTop: 4 }}>Coach: {p.coach_name || "Coach"}</div>
                <div style={{ fontSize: ".78em", color: "#64748b", marginTop: 2 }}>
                  {p.duration_weeks} semanas · {p.sessions_per_week} sesiones/semana{startKm != null ? ` · desde ${startKm} km/sem` : ""}
                </div>
                {iosApp ? null : <div style={{ marginTop: 8, fontSize: ".95em", fontWeight: 800, color: "#0f172a" }}>${formatCopInt(p.price_cop)} COP</div>}
                <div style={{ marginTop: 6, fontSize: ".78em", color: "#ff8a3d", fontWeight: 700 }}>{ratingStars} {rating > 0 ? rating.toFixed(1) : "0.0"}</div>
                <button type="button" onClick={() => setSelectedPlan(p)} style={{ marginTop: 10, width: "100%", background: "var(--pf-navy)", border: "none", borderRadius: 8, padding: "8px 10px", color: "#fff", fontWeight: 800, cursor: "pointer", fontFamily: "inherit", fontSize: ".78em" }}>Ver plan</button>
                {isAdmin ? (
                  <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                    <button type="button" onClick={() => approveMarketplaceRow(p.id)} style={{ flex: 1, minWidth: 100, border: "1px solid #bbf7d0", background: "#f0fdf4", color: "#166534", borderRadius: 8, padding: "6px 8px", fontWeight: 800, cursor: "pointer", fontFamily: "inherit", fontSize: ".72em" }}><IconLabel icon="check" size={14}>Aprobar</IconLabel></button>
                    <button type="button" onClick={() => rejectMarketplaceRow(p.id)} style={{ flex: 1, minWidth: 100, border: "1px solid #fecaca", background: "#fef2f2", color: "#b91c1c", borderRadius: 8, padding: "6px 8px", fontWeight: 800, cursor: "pointer", fontFamily: "inherit", fontSize: ".72em" }}><IconLabel icon="x" size={14}>Rechazar</IconLabel></button>
                  </div>
                ) : null}
                {canManage && (isCoach || isAdmin) ? (
                  <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                    <button type="button" onClick={() => openEditMarketplacePlan(p)} style={{ flex: 1, minWidth: 100, border: "1px solid #bae6fd", background: "#f0f9ff", color: "#0369a1", borderRadius: 8, padding: "6px 8px", fontWeight: 800, cursor: "pointer", fontFamily: "inherit", fontSize: ".72em" }}><IconLabel icon="edit" size={14}>Editar</IconLabel></button>
                    <button type="button" onClick={() => deleteMarketplacePlanCoach(p)} style={{ flex: 1, minWidth: 100, border: "1px solid #fecaca", background: "#fef2f2", color: "#b91c1c", borderRadius: 8, padding: "6px 8px", fontWeight: 800, cursor: "pointer", fontFamily: "inherit", fontSize: ".72em" }}><IconLabel icon="trash" size={14}>Eliminar</IconLabel></button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal detalle plan (preview) */}
      {selectedPlan ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 10030, background: "rgba(15,23,42,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ ...S.card, width: "100%", maxWidth: 720, margin: 0, maxHeight: "90vh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", marginBottom: 8 }}>
              <div style={{ fontSize: "1.05em", fontWeight: 900 }}>{selectedPlan.title}</div>
              <button type="button" onClick={() => setSelectedPlan(null)} style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 8, padding: "6px 10px", cursor: "pointer", fontFamily: "inherit" }}><Icon name="x" size={16} style={{ margin: "0 auto" }} /></button>
            </div>
            <div style={{ color: "#475569", fontSize: ".86em", marginBottom: 10 }}>{selectedPlan.description || "Sin descripción."}</div>
            {selectedPlanVolume?.start != null ? (
              <div style={{ marginBottom: 12, padding: "12px 14px", borderRadius: 12, border: "1px solid #bae6fd", background: "#f0f9ff" }}>
                <div style={{ fontSize: ".86em", fontWeight: 800, color: "#0c4a6e", lineHeight: 1.45 }}>
                  {selectedPlanVolume.peak != null && selectedPlanVolume.peak > selectedPlanVolume.start
                    ? `Este plan arranca en ~${selectedPlanVolume.start} km/semana y llega hasta ~${selectedPlanVolume.peak} km/semana`
                    : `Este plan se mantiene en ~${selectedPlanVolume.start} km/semana`}
                </div>
                <div style={{ fontSize: ".78em", color: "#0369a1", marginTop: 6, lineHeight: 1.45 }}>
                  Recomendado si actualmente corres al menos {selectedPlanVolume.start} km por semana.
                </div>
                {isAthlete && athleteWeeklyKm != null ? (
                  athleteWeeklyKm >= selectedPlanVolume.start ? (
                    <div style={{ marginTop: 10, padding: "9px 11px", borderRadius: 9, border: "1px solid #bbf7d0", background: "#f0fdf4", color: "#166534", fontSize: ".78em", fontWeight: 700, lineHeight: 1.45 }}>
                      Este plan se ajusta a tu volumen actual ({athleteWeeklyKm} km/semana).
                    </div>
                  ) : (
                    <div style={{ marginTop: 10, padding: "9px 11px", borderRadius: 9, border: "1px solid #fde68a", background: "#fffbeb", color: "#92400e", fontSize: ".78em", fontWeight: 700, lineHeight: 1.45 }}>
                      Este plan arranca en {selectedPlanVolume.start} km/semana y actualmente corres {athleteWeeklyKm} km/semana. Considera un plan de menor volumen o aumenta tu base antes de empezar.
                    </div>
                  )
                ) : null}
              </div>
            ) : null}
            <div style={{ fontSize: ".78em", fontWeight: 800, color: "#334155", marginBottom: 8 }}>Contenido del plan</div>
            <MarketplacePlanWorkoutsAccordion previewWorkouts={getMarketplacePlanWorkoutRows(selectedPlan)} resetKey={selectedPlan.id} lockAfterWeek1={lockAfterWeek1} />
            {!hidePurchaseCta && planPreviewHasLockedWeeks ? (
              <div style={{ marginTop: 14, marginBottom: 12, padding: "14px 16px", borderRadius: 12, background: "var(--pf-bg-muted)", border: "1px solid #e2e8f0", textAlign: "center" }}>
                <div style={{ fontSize: ".9em", fontWeight: 800, color: "#0f172a", marginBottom: 12, lineHeight: 1.45 }}>Adquiere este plan para desbloquear todas las semanas</div>
                <button type="button" onClick={() => handleBuyWithWompi(selectedPlan)} disabled={checkoutLoading === String(selectedPlan?.id)} style={{ width: "100%", background: checkoutLoading === String(selectedPlan?.id) ? "#cbd5e1" : "var(--pf-primary)", border: "none", borderRadius: 10, padding: "10px 14px", color: "#fff", fontWeight: 900, cursor: checkoutLoading === String(selectedPlan?.id) ? "not-allowed" : "pointer", fontFamily: "inherit", fontSize: ".85em" }}>
                  {checkoutLoading === String(selectedPlan?.id) ? "Iniciando pago…" : `Comprar - $${formatCopInt(selectedPlan.price_cop)} COP`}
                </button>
              </div>
            ) : !hidePurchaseCta ? (
              <button type="button" onClick={() => handleBuyWithWompi(selectedPlan)} disabled={checkoutLoading === String(selectedPlan?.id)} style={{ width: "100%", background: checkoutLoading === String(selectedPlan?.id) ? "#cbd5e1" : "var(--pf-primary)", border: "none", borderRadius: 10, padding: "10px 14px", color: "#fff", fontWeight: 900, cursor: checkoutLoading === String(selectedPlan?.id) ? "not-allowed" : "pointer", fontFamily: "inherit", fontSize: ".85em", marginTop: 10 }}>
                {checkoutLoading === String(selectedPlan?.id) ? "Iniciando pago…" : `Comprar - $${formatCopInt(selectedPlan.price_cop)} COP`}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Modal plan adquirido (acceso completo) */}
      {selectedPurchasedPlan ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 10032, background: "rgba(15,23,42,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ ...S.card, width: "100%", maxWidth: 720, margin: 0, maxHeight: "90vh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", marginBottom: 8 }}>
              <div>
                <div style={{ fontSize: "1.05em", fontWeight: 900, color: "#0f172a" }}>{selectedPurchasedPlan.title}</div>
                <div style={{ fontSize: ".72em", color: "#16a34a", fontWeight: 700, marginTop: 4 }}>Plan adquirido — acceso completo</div>
              </div>
              <button type="button" onClick={() => setSelectedPurchasedPlan(null)} style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 8, padding: "6px 10px", cursor: "pointer", fontFamily: "inherit" }}><Icon name="x" size={16} style={{ margin: "0 auto" }} /></button>
            </div>
            <div style={{ color: "#475569", fontSize: ".86em", marginBottom: 10 }}>{selectedPurchasedPlan.description || "Sin descripción."}</div>
            <div style={{ fontSize: ".78em", color: "#64748b", marginBottom: 6 }}>Coach: {selectedPurchasedPlan.coach_name || "Coach"} · {selectedPurchasedPlan.duration_weeks} semanas · {selectedPurchasedPlan.sessions_per_week} sesiones/semana</div>
            <div style={{ fontSize: ".78em", fontWeight: 800, color: "#334155", marginBottom: 8 }}>Contenido completo del plan</div>
            <MarketplacePlanWorkoutsAccordion previewWorkouts={getMarketplacePlanWorkoutRows(selectedPurchasedPlan)} resetKey={selectedPurchasedPlan.id} lockAfterWeek1={false} />
            {!calendarSyncDone[String(selectedPurchasedPlan.id)] ? (
              <button type="button" onClick={() => { setSelectedPurchasedPlan(null); openStartDateModal(selectedPurchasedPlan); }} style={{ marginTop: 14, width: "100%", background: "var(--pf-navy)", border: "none", borderRadius: 10, padding: "10px 14px", color: "#fff", fontWeight: 900, cursor: "pointer", fontFamily: "inherit", fontSize: ".85em" }}>
                <IconLabel icon="calendar">Cargar al calendario</IconLabel>
              </button>
            ) : (
              <div style={{ marginTop: 14, textAlign: "center", color: "#16a34a", fontWeight: 700, fontSize: ".88em" }}><IconLabel icon="check" size={15}>Ya está cargado en tu calendario</IconLabel></div>
            )}
          </div>
        </div>
      ) : null}

      {/* Modal fecha de inicio + selector de días */}
      {showStartDateModal && startDatePlan ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 10035, background: "rgba(15,23,42,.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ ...S.card, width: "100%", maxWidth: 460, margin: 0 }}>
            <div style={{ fontSize: "1.05em", fontWeight: 900, color: "#0f172a", marginBottom: 6 }}>Configura tu plan</div>
            <div style={{ color: "#475569", fontSize: ".88em", marginBottom: 16, lineHeight: 1.55 }}>
              Configura el inicio de <strong style={{ color: "#0f172a" }}>{startDatePlan.title}</strong>. Selecciona tu fecha de inicio y los días en que entrenarás.
            </div>
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: ".75em", color: "#64748b", fontWeight: 700, marginBottom: 6 }}>Fecha de inicio</div>
              <input type="date" value={startDateValue} min={formatLocalYMD(new Date())} onChange={(e) => setStartDateValue(e.target.value)} style={{ width: "100%", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", fontFamily: "inherit", fontSize: ".9em", color: "#0f172a", boxSizing: "border-box" }} />
            </div>
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: ".75em", color: "#64748b", fontWeight: 700, marginBottom: 8 }}>
                Días de entrenamiento — selecciona {startDatePlan.sessions_per_week || 4}{selectedDays.length > 0 ? ` (${selectedDays.length} seleccionados)` : ""}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: 4 }}>
                {["L", "M", "X", "J", "V", "S", "D"].map((label, i) => {
                  const selected = selectedDays.includes(i);
                  const sessPerWeek = Number(startDatePlan.sessions_per_week) || 4;
                  const maxReached = selectedDays.length >= sessPerWeek && !selected;
                  return (
                    <button key={i} type="button" disabled={maxReached}
                      onClick={() => setSelectedDays((prev) => prev.includes(i) ? prev.filter((d) => d !== i) : [...prev, i])}
                      style={{ padding: "10px 0", borderRadius: 8, border: selected ? "2px solid var(--pf-navy)" : "1px solid #e2e8f0", background: selected ? "var(--pf-navy)" : maxReached ? "#f8fafc" : "#fff", color: selected ? "#fff" : maxReached ? "#cbd5e1" : "#334155", fontWeight: 800, fontSize: ".82em", cursor: maxReached ? "not-allowed" : "pointer", fontFamily: "inherit" }}>
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", marginBottom: 16, fontSize: ".78em", color: "#475569", lineHeight: 1.5 }}>
              ℹ️ El plan empieza el <strong>lunes</strong> de la semana elegida.{startDatePlan.duration_weeks ? ` Duración: ${startDatePlan.duration_weeks} semanas.` : ""}{startDatePlan.sessions_per_week ? ` ${startDatePlan.sessions_per_week} sesiones/semana.` : ""}
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button type="button" onClick={() => { setShowStartDateModal(false); setStartDatePlan(null); setSelectedDays([]); }} disabled={loadingCalendarSync} style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 8, padding: "10px 14px", color: "#64748b", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: ".84em" }}>Cancelar</button>
              <button type="button" onClick={loadPlanToCalendar}
                disabled={loadingCalendarSync || !startDateValue || selectedDays.length !== (Number(startDatePlan.sessions_per_week) || 4)}
                style={{ background: (loadingCalendarSync || selectedDays.length !== (Number(startDatePlan.sessions_per_week) || 4)) ? "#e2e8f0" : "var(--pf-navy)", border: "none", borderRadius: 8, padding: "10px 18px", color: (loadingCalendarSync || selectedDays.length !== (Number(startDatePlan.sessions_per_week) || 4)) ? "#64748b" : "#fff", fontWeight: 800, cursor: (loadingCalendarSync || selectedDays.length !== (Number(startDatePlan.sessions_per_week) || 4)) ? "not-allowed" : "pointer", fontFamily: "inherit", fontSize: ".84em" }}>
                {loadingCalendarSync ? "Cargando…" : "Cargar plan"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal publicar/editar plan (coach) */}
      {showPublishModal ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 10031, background: "rgba(15,23,42,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ ...S.card, width: "100%", maxWidth: 760, margin: 0, maxHeight: "90vh", overflowY: "auto" }}>
            <div style={{ fontSize: "1.02em", fontWeight: 900, marginBottom: 10 }}>{editingMarketplacePlanId ? "Editar plan" : "Publicar plan"}</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 10 }}>
              <input value={planForm.title} onChange={(e) => setPlanForm((f) => ({ ...f, title: e.target.value }))} placeholder="Título" style={{ gridColumn: "1 / -1", border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 10px", fontFamily: "inherit" }} />
              <textarea value={planForm.description} onChange={(e) => setPlanForm((f) => ({ ...f, description: e.target.value }))} rows={3} placeholder="Descripción" style={{ gridColumn: "1 / -1", border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 10px", fontFamily: "inherit", boxSizing: "border-box" }} />
              <select value={planForm.level} onChange={(e) => setPlanForm((f) => ({ ...f, level: e.target.value }))} style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 10px", fontFamily: "inherit" }}>
                <option value="principiante">principiante</option>
                <option value="intermedio">intermedio</option>
                <option value="avanzado">avanzado</option>
              </select>
              <input type="number" value={planForm.duration_weeks} onChange={(e) => setPlanForm((f) => ({ ...f, duration_weeks: e.target.value }))} placeholder="Duración semanas" style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 10px", fontFamily: "inherit" }} />
              <input type="number" value={planForm.sessions_per_week} onChange={(e) => setPlanForm((f) => ({ ...f, sessions_per_week: e.target.value }))} placeholder="Sesiones/semana" style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 10px", fontFamily: "inherit" }} />
              {iosApp ? null : (
              <input type="number" value={planForm.price_cop} onChange={(e) => setPlanForm((f) => ({ ...f, price_cop: e.target.value }))} placeholder="Precio COP" style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 10px", fontFamily: "inherit" }} />
              )}
              <div style={{ gridColumn: "1 / -1", border: "1px solid #e2e8f0", borderRadius: 10, padding: 10 }}>
                <div style={{ fontSize: ".78em", fontWeight: 800, marginBottom: 8 }}>Entrenos de muestra (biblioteca)</div>
                {loadingLibrary ? <div style={{ color: "#64748b", fontSize: ".82em" }}>Cargando biblioteca…</div> : coachLibraryRows.length === 0 ? <div style={{ color: "#94a3b8", fontSize: ".82em" }}>No tienes workouts en tu biblioteca.</div> : (
                  <div style={{ display: "grid", gap: 6, maxHeight: 220, overflowY: "auto" }}>
                    {coachLibraryRows.map((w) => {
                      const checked = planForm.preview_workouts.includes(String(w.id));
                      return (
                        <label key={w.id} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: ".82em", color: "#334155" }}>
                          <input type="checkbox" checked={checked} onChange={() => setPlanForm((f) => ({ ...f, preview_workouts: checked ? f.preview_workouts.filter((id) => id !== String(w.id)) : [...f.preview_workouts, String(w.id)] }))} />
                          <span>{w.title} · {w.total_km || 0} km · {w.duration_min || 0} min</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
            {iosApp ? null : (
            <div style={{ marginTop: 8, fontSize: ".8em", color: "#334155", fontWeight: 700 }}>Tu ganancia: ${formatCopInt(Math.round((Number(planForm.price_cop || 0) || 0) * 0.8))} COP (80% del precio)</div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
              <button type="button" onClick={() => { setShowPublishModal(false); setEditingMarketplacePlanId(null); setEditingPlanSnapshot(null); }} style={{ border: "1px solid #e2e8f0", borderRadius: 8, background: "#fff", padding: "8px 12px", cursor: "pointer", fontFamily: "inherit" }}>Cancelar</button>
              <button type="button" onClick={submitCoachPlan} disabled={savingPlan} style={{ border: "none", borderRadius: 8, background: savingPlan ? "#cbd5e1" : "var(--pf-navy)", padding: "8px 12px", color: "#fff", fontWeight: 800, cursor: savingPlan ? "not-allowed" : "pointer", fontFamily: "inherit" }}>
                {savingPlan ? "Guardando…" : editingMarketplacePlanId ? "Guardar cambios" : "Publicar plan"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default MarketplaceHub;
