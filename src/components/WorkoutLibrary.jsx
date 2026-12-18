import AthleteGroupChips from "./shared/AthleteGroupChips";
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import EmptyState from "./shared/EmptyState";
import { SkeletonList } from "./shared/Skeleton";
import Icon from "./shared/Icon";
import IconLabel from "./shared/IconLabel";
import { supabase } from "../lib/supabase";
import { isIosApp } from "../lib/platform";
import { enrichStructureWithPaces, isTestWorkoutTitle, rescaleStructureToVdot, stripTestTimeGoalFromDescription, stripTestTimeGoalsFromStructure } from "../lib/enrichPace";
import { PLAN_CALIBRATION_VDOT, progressionDelta } from "../lib/vdot";
import {
  structureHasGradePct,
  applyGradeAdjustedPacesToStructure,
  raceZoneFromStructure,
  estimateDurationMinFromStructure,
} from "../lib/gpxRacePlan";
import {
  TAB_KEY_LIBRARY,
  formatLocalYMD,
  addDays,
  normalizeLibraryRow,
  getMarketplacePlanWorkoutRows,
  WORKOUT_TYPES,
  normalizeStructureForFitImportModal,
  emptyFitImportStructureRow,
  structureRowsForFitImportInsert,
  FIT_IMPORT_STEP_TYPES,
  formatCopInt,
  sendWorkoutAssignmentPushToAthlete,
  insertAssignedWorkouts,
} from "./shared/appShared";
import {
  parseFitFileToLibraryDraft,
  parseJsonFileToLibraryDrafts,
  mapJsonWorkoutToLibraryDraft,
  INVALID_JSON_WORKOUT_FORMAT_MSG,
} from "../lib/fitImport";
import LibraryCheckPanel from "./LibraryCheckPanel";
import { getWorkoutDetailGroups } from "../lib/intervals";
import { computeWorkoutTotals } from "../lib/workoutTotals";
import MarketplacePlanWorkoutsAccordion from "./shared/MarketplacePlanWorkoutsAccordion";
import LibraryFolderSelect from "./shared/LibraryFolderSelect";
import {
  LIBRARY_LIST_COLUMNS,
  loadLibraryFolders,
  createLibraryFolder,
  renameLibraryFolder,
  deleteLibraryFolder,
  moveLibraryWorkoutsToFolder,
  copySystemWorkoutToLibrary,
  hydrateLibraryRows,
} from "../lib/libraryApi";

function WorkoutLibrary({
  coachUserId,
  libraryRefresh,
  onUseWorkout,
  athletes,
  notify,
  profileRole,
  adminLibraryOwnerId,
  onCopiedGlobalToLibrary,
  onOpenAdminMarketplaceDraft,
  onAfterLibraryImportSuccess,
  styles,
  parentCoachId,
}) {
  const S = styles;
  const [libraryTab, setLibraryTab] = useState(() => {
    if (typeof window === "undefined") return "mine";
    const saved = localStorage.getItem(TAB_KEY_LIBRARY);
    if (saved === "mine" || saved === "global" || saved === "marketplace_plans" || saved === "catalog") return saved;
    return "mine";
  });
  const [items, setItems] = useState([]);
  const [globalRows, setGlobalRows] = useState([]);
  const [globalNameByCoach, setGlobalNameByCoach] = useState({});
  const [loading, setLoading] = useState(true);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [deletingId, setDeletingId] = useState(null);
  const [assigningWorkoutRow, setAssigningWorkoutRow] = useState(null);
  const [assignSelectedAthleteIds, setAssignSelectedAthleteIds] = useState([]);
  const [assignDate, setAssignDate] = useState(() => formatLocalYMD(new Date()));
  // Nombre editable solo para esta tanda de asignación (no muta workout_library).
  const [assignTitle, setAssignTitle] = useState("");
  const [assignSaving, setAssignSaving] = useState(false);
  // VDOT de cada atleta y delta de progresion, para recalcular los ritmos del
  // workout al asignarlo. Se cargan al abrir el modal en UNA consulta para poder
  // mostrar el objetivo antes de asignar.
  const [assignVdotByAthlete, setAssignVdotByAthlete] = useState({});
  const [assignDeltaByAthlete, setAssignDeltaByAthlete] = useState({});
  const [assignVdotLoading, setAssignVdotLoading] = useState(false);
  const [libraryMultiSelect, setLibraryMultiSelect] = useState(false);
  const [librarySelectedIds, setLibrarySelectedIds] = useState([]);
  const [assigningBatchRows, setAssigningBatchRows] = useState(null);
  const [batchDatesById, setBatchDatesById] = useState({});
  // Nombre por fila, solo esta asignación (no muta workout_library).
  const [batchTitlesById, setBatchTitlesById] = useState({});
  const [globalCopyingId, setGlobalCopyingId] = useState(null);
  const [marketplacePlansForAdmin, setMarketplacePlansForAdmin] = useState([]);
  const [marketplacePlansAdminLoading, setMarketplacePlansAdminLoading] = useState(false);
  const [marketplaceCoachLabelById, setMarketplaceCoachLabelById] = useState({});
  const [libraryMarketplacePlanDetail, setLibraryMarketplacePlanDetail] = useState(null);
  const [adminMarketplaceCopyingId, setAdminMarketplaceCopyingId] = useState(null);
  const [fitImporting, setFitImporting] = useState(false);
  const [fitDrafts, setFitDrafts] = useState([]);
  const [fitImportSaving, setFitImportSaving] = useState(false);
  const fitInputRef = useRef(null);
  const [folders, setFolders] = useState([]);
  const [folderFilter, setFolderFilter] = useState("all"); // all | none | folder id
  const [newFolderName, setNewFolderName] = useState("");
  const [folderBusy, setFolderBusy] = useState(false);
  const [renamingFolderId, setRenamingFolderId] = useState(null);
  const [renameFolderValue, setRenameFolderValue] = useState("");
  const [moveFolderId, setMoveFolderId] = useState("");
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [movingToFolder, setMovingToFolder] = useState(false);
  const [catalogRows, setCatalogRows] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogCopyingId, setCatalogCopyingId] = useState(null);
  const [fitFolderId, setFitFolderId] = useState(null);

  const [libraryCheckOpen, setLibraryCheckOpen] = useState(false);

  const load = useCallback(async () => {
    if (!coachUserId) {
      setItems([]);
      setFolders([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const coachIds = [coachUserId, parentCoachId].filter(Boolean);
    const [{ data, error }, foldersRes] = await Promise.all([
      supabase
        .from("workout_library")
        .select(LIBRARY_LIST_COLUMNS)
        .in("coach_id", coachIds)
        .eq("is_system", false)
        .order("created_at", { ascending: false }),
      loadLibraryFolders(coachIds),
    ]);
    if (foldersRes.error) console.error("library_folders:", foldersRes.error);
    setFolders(foldersRes.data || []);
    if (error) {
      console.error("workout_library:", error);
      setItems([]);
      notify("Error al cargar la biblioteca");
    } else {
      setItems((data || []).map((row) => normalizeLibraryRow(row, { structureLoaded: false })));
    }
    setLoading(false);
  }, [coachUserId, parentCoachId, notify]);

  const isLibraryAdmin = profileRole === "admin";

  useEffect(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(TAB_KEY_LIBRARY, libraryTab);
  }, [libraryTab]);

  useEffect(() => {
    if (isLibraryAdmin) return;
    if (libraryTab !== "mine" && libraryTab !== "catalog") setLibraryTab("mine");
  }, [isLibraryAdmin, libraryTab]);

  const loadGlobalAll = useCallback(async () => {
    if (!isLibraryAdmin || !coachUserId) {
      setGlobalRows([]);
      setGlobalNameByCoach({});
      return;
    }
    setGlobalLoading(true);
    const { data, error } = await supabase
      .from("workout_library")
      .select(LIBRARY_LIST_COLUMNS)
      .eq("is_system", false)
      .order("created_at", { ascending: false });
    if (error) {
      console.error("workout_library global:", error);
      setGlobalRows([]);
      setGlobalNameByCoach({});
      notify("No se pudo cargar la biblioteca global.");
      setGlobalLoading(false);
      return;
    }
    const rows = (data || []).map((row) => normalizeLibraryRow(row, { structureLoaded: false }));
    setGlobalRows(rows);
    const ids = [...new Set(rows.map((r) => r.coach_id).filter(Boolean))];
    if (ids.length === 0) {
      setGlobalNameByCoach({});
      setGlobalLoading(false);
      return;
    }
    const { data: profs, error: pErr } = await supabase.from("user_names").select("user_id,name").in("user_id", ids);
    if (pErr) console.warn("profiles names global library:", pErr);
    const nm = {};
    for (const p of profs || []) {
      nm[p.user_id] = (p.name && String(p.name).trim()) || p.user_id;
    }
    setGlobalNameByCoach(nm);
    setGlobalLoading(false);
  }, [isLibraryAdmin, coachUserId, notify]);

  useEffect(() => {
    load();
  }, [load, libraryRefresh]);

  useEffect(() => {
    if (libraryTab === "global" && isLibraryAdmin) loadGlobalAll();
  }, [libraryTab, isLibraryAdmin, loadGlobalAll, libraryRefresh]);

  const loadCatalog = useCallback(async () => {
    if (!coachUserId) {
      setCatalogRows([]);
      return;
    }
    setCatalogLoading(true);
    const { data, error } = await supabase
      .from("workout_library")
      .select(LIBRARY_LIST_COLUMNS)
      .eq("is_system", true)
      .order("category", { ascending: true })
      .order("title", { ascending: true });
    if (error) {
      console.error("workout_library catalog:", error);
      setCatalogRows([]);
      notify("No se pudo cargar el catálogo.");
    } else {
      setCatalogRows((data || []).map((row) => normalizeLibraryRow(row, { structureLoaded: false })));
    }
    setCatalogLoading(false);
  }, [coachUserId, notify]);

  useEffect(() => {
    if (libraryTab === "catalog") loadCatalog();
  }, [libraryTab, loadCatalog, libraryRefresh]);

  const loadMarketplacePlansAdmin = useCallback(async () => {
    if (!isLibraryAdmin) {
      setMarketplacePlansForAdmin([]);
      setMarketplaceCoachLabelById({});
      return;
    }
    setMarketplacePlansAdminLoading(true);
    const { data, error } = await supabase.from("plan_marketplace").select("*").order("created_at", { ascending: false });
    if (error) {
      console.error("plan_marketplace admin library:", error);
      notify("No se pudieron cargar los planes del marketplace.");
      setMarketplacePlansForAdmin([]);
      setMarketplaceCoachLabelById({});
      setMarketplacePlansAdminLoading(false);
      return;
    }
    const rows = data || [];
    setMarketplacePlansForAdmin(rows);
    const ids = [...new Set(rows.map((p) => p.coach_user_id).filter(Boolean))];
    if (ids.length === 0) {
      setMarketplaceCoachLabelById({});
      setMarketplacePlansAdminLoading(false);
      return;
    }
    const { data: profs, error: pErr } = await supabase.from("user_names").select("user_id,name").in("user_id", ids);
    if (pErr) console.warn("profiles for marketplace plans:", pErr);
    const nm = {};
    for (const p of profs || []) {
      nm[String(p.user_id)] = (p.name && String(p.name).trim()) || String(p.user_id);
    }
    setMarketplaceCoachLabelById(nm);
    setMarketplacePlansAdminLoading(false);
  }, [isLibraryAdmin, notify]);

  useEffect(() => {
    if (libraryTab === "marketplace_plans" && isLibraryAdmin) loadMarketplacePlansAdmin();
  }, [libraryTab, isLibraryAdmin, loadMarketplacePlansAdmin, libraryRefresh]);

  const copyMarketplacePlanForAdminEdit = async (plan) => {
    if (!adminLibraryOwnerId || !onOpenAdminMarketplaceDraft) return;
    setAdminMarketplaceCopyingId(plan.id);
    const preview = Array.isArray(plan.preview_workouts) ? plan.preview_workouts : [];
    const sessionRows = getMarketplacePlanWorkoutRows(plan);
    const { data: created, error } = await supabase
      .from("plan_marketplace")
      .insert({
        coach_user_id: adminLibraryOwnerId,
        coach_id: adminLibraryOwnerId,
        coach_name: "RunningApexFlow",
        is_admin_copy: true,
        source_plan_id: plan.id,
        is_approved: false,
        is_active: true,
        title: plan.title,
        description: plan.description ?? "",
        level: plan.level ?? "intermedio",
        duration_weeks: plan.duration_weeks ?? 8,
        sessions_per_week: plan.sessions_per_week ?? 4,
        price_cop: plan.price_cop ?? 0,
        preview_workouts: preview,
        plan_sessions: sessionRows.length ? sessionRows : preview,
      })
      .select("id")
      .single();
    setAdminMarketplaceCopyingId(null);
    if (error) {
      notify(error.message || "No se pudo crear la copia.");
      return;
    }
    const newId = created?.id;
    if (!newId) {
      notify("No se obtuvo el id de la copia.");
      return;
    }
    const draft = {
      title: String(plan.title || ""),
      description: String(plan.description || ""),
      level: String(plan.level || "intermedio"),
      duration_weeks: String(plan.duration_weeks ?? 12),
      sessions_per_week: String(plan.sessions_per_week ?? 4),
      price_cop: String(plan.price_cop ?? 120000),
      preview_workouts_text: JSON.stringify(preview, null, 2),
      editing_plan_id: newId,
    };
    try {
      localStorage.setItem("raf_admin_plan_draft", JSON.stringify(draft));
      localStorage.setItem("raf_admin_tab", "marketplace");
    } catch {
      /* ignore */
    }
    onOpenAdminMarketplaceDraft();
    notify("Copia creada. Edítala y publica en Admin · Marketplace.");
    loadMarketplacePlansAdmin();
  };

  const ownFolders = useMemo(
    () => (folders || []).filter((f) => String(f.coach_id) === String(coachUserId)),
    [folders, coachUserId],
  );

  const canMutateRow = (row) =>
    Boolean(coachUserId && row && String(row.coach_id) === String(coachUserId) && row.is_system !== true);

  const ensureStructures = async (rows) => {
    const { rows: hydrated, error } = await hydrateLibraryRows(rows);
    if (error) {
      notify(error.message || "No se pudo cargar la estructura del workout");
      return null;
    }
    return hydrated.map((row) =>
      Array.isArray(row.structure) ? { ...row, structure: row.structure } : { ...row, structure: [] },
    );
  };

  const filtered = useMemo(() => {
    let list = items;
    if (folderFilter === "none") {
      list = list.filter((row) => row.folder_id == null);
    } else if (folderFilter !== "all") {
      list = list.filter((row) => String(row.folder_id) === String(folderFilter));
    }
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((row) => {
      const typeLabel = (WORKOUT_TYPES.find((t) => t.id === row.type)?.label || row.type || "").toLowerCase();
      const folderName = (folders.find((f) => String(f.id) === String(row.folder_id))?.name || "").toLowerCase();
      return (
        (row.title || "").toLowerCase().includes(q) ||
        (row.type || "").toLowerCase().includes(q) ||
        typeLabel.includes(q) ||
        folderName.includes(q)
      );
    });
  }, [items, search, folderFilter, folders]);

  const deleteRow = async (id) => {
    if (!coachUserId) return;
    setDeletingId(id);
    const { error } = await supabase.from("workout_library").delete().eq("id", id).eq("coach_id", coachUserId);
    setDeletingId(null);
    if (error) {
      console.error(error);
      notify(`Error al eliminar: ${error.message}`);
      return;
    }
    setLibrarySelectedIds((prev) => prev.filter((x) => x !== String(id)));
    setItems((prev) => prev.filter((x) => x.id !== id));
    notify("Eliminado de la biblioteca");
  };

  const setFitnessTestFlag = async (row, next) => {
    if (!coachUserId || !row?.id) return;
    const prevFlag = row.is_fitness_test;
    setItems((prev) => prev.map((x) => (x.id === row.id ? { ...x, is_fitness_test: next } : x)));
    const { error } = await supabase
      .from("workout_library")
      .update({ is_fitness_test: next })
      .eq("id", row.id)
      .eq("coach_id", coachUserId);
    if (error) {
      console.error(error);
      setItems((prev) => prev.map((x) => (x.id === row.id ? { ...x, is_fitness_test: prevFlag } : x)));
      notify(`No se pudo actualizar el flag TEST: ${error.message}`);
    }
  };

  const openFitFilePicker = () => {
    if (!coachUserId || fitImporting || fitImportSaving) return;
    if (fitInputRef.current) {
      fitInputRef.current.value = "";
      fitInputRef.current.click();
    }
  };

  const onFitFilesSelected = async (ev) => {
    const files = Array.from(ev?.target?.files || []).filter((f) => /\.(fit|json)$/i.test(String(f?.name || "")));
    if (!files.length) return;
    setFitImporting(true);
    try {
      const parsedDrafts = [];
      for (const file of files) {
        const fileName = String(file?.name || "");
        const isFitFile = /\.fit$/i.test(fileName);
        const isJsonFile = /\.json$/i.test(fileName);
        try {
          if (isFitFile) {
            const draft = await parseFitFileToLibraryDraft(file);
            parsedDrafts.push(draft);
          } else if (isJsonFile) {
            const draftsFromJson = await parseJsonFileToLibraryDrafts(file);
            parsedDrafts.push(...draftsFromJson);
          }
        } catch (err) {
          console.error("Workout import parse error:", err);
          if (err?.message === INVALID_JSON_WORKOUT_FORMAT_MSG) {
            notify(INVALID_JSON_WORKOUT_FORMAT_MSG);
          }
        }
      }
      if (!parsedDrafts.length) {
        notify("No se pudieron parsear archivos .fit/.json válidos.");
        return;
      }
      setFitDrafts(
        parsedDrafts.map((d) => ({
          ...d,
          structure: normalizeStructureForFitImportModal(d.structure),
        })),
      );
    } finally {
      setFitImporting(false);
    }
  };

  const updateFitDraft = (id, patch) => {
    setFitDrafts((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const updateFitDraftStep = (draftId, stepIdx, patch) => {
    setFitDrafts((prev) =>
      prev.map((w) => {
        if (w.id !== draftId) return w;
        const structure = [...(Array.isArray(w.structure) ? w.structure : [])];
        if (!structure[stepIdx]) return w;
        structure[stepIdx] = { ...structure[stepIdx], ...patch };
        return { ...w, structure };
      }),
    );
  };

  const removeFitDraftStep = (draftId, stepIdx) => {
    setFitDrafts((prev) =>
      prev.map((w) => {
        if (w.id !== draftId) return w;
        const structure = (Array.isArray(w.structure) ? w.structure : []).filter((_, i) => i !== stepIdx);
        return { ...w, structure };
      }),
    );
  };

  const addFitDraftStep = (draftId) => {
    setFitDrafts((prev) =>
      prev.map((w) => {
        if (w.id !== draftId) return w;
        const structure = [...(Array.isArray(w.structure) ? w.structure : []), emptyFitImportStructureRow()];
        return { ...w, structure };
      }),
    );
  };

  const importAllFitDrafts = async () => {
    if (!coachUserId || !fitDrafts.length) return;
    const payload = fitDrafts.map((w) => {
      const type = WORKOUT_TYPES.some((t) => t.id === w.type) ? w.type : "easy";
      const avgHrLabel = Number.isFinite(Number(w.avg_hr)) ? ` · FC prom ${Math.round(Number(w.avg_hr))} lpm` : "";
      const baseDescription = String(w.description || "").trim();
      const importSourceDescription = `Importado desde ${w.sourceFileName || ".fit/.json"}${avgHrLabel}`;
      return {
        coach_id: coachUserId,
        title: String(w.title || "Workout FIT").trim() || "Workout FIT",
        type,
        workout_type: type,
        total_km: Number.isFinite(Number(w.total_km)) ? Number(w.total_km) : 0,
        distance_km: Number.isFinite(Number(w.distance_km)) ? Number(w.distance_km) : 0,
        duration_min: Number.isFinite(Number(w.duration_min)) ? Math.max(0, Math.round(Number(w.duration_min))) : 0,
        description: baseDescription || importSourceDescription,
        structure: structureRowsForFitImportInsert(w.structure),
        is_fitness_test:
          w.is_fitness_test === true
          || (w.is_fitness_test !== false && isTestWorkoutTitle(w.title)),
        folder_id: fitFolderId || null,
      };
    });
    setFitImportSaving(true);
    try {
      const { error } = await supabase.from("workout_library").insert(payload).select();
      if (error) {
        console.error("fit/json import workout_library:", error);
        notify(`Error al importar .fit/.json: ${error.message}`);
        return;
      }
      setFitDrafts([]);
      await load();
      if (typeof onAfterLibraryImportSuccess === "function") onAfterLibraryImportSuccess();
      notify(`${payload.length} workouts importados exitosamente`);
    } finally {
      setFitImportSaving(false);
    }
  };

  // Clave estable de ids: `athletes` llega como prop nueva en cada render del
  // padre, y depender del array dispararia la consulta una y otra vez.
  const athleteIdsKey = useMemo(
    () =>
      (athletes || [])
        .map((a) => a?.id)
        .filter((id) => id != null)
        .sort((x, y) => Number(x) - Number(y))
        .join(","),
    [athletes],
  );

  // Al abrir el modal de asignacion: VDOT de todos los atletas en UNA consulta
  // (no una por atleta) y delta sugerido prellenado, para poder mostrar el VDOT
  // objetivo antes de asignar y dejar que el coach lo ajuste.
  useEffect(() => {
    if (!assigningWorkoutRow && !assigningBatchRows) return undefined;
    const ids = athleteIdsKey ? athleteIdsKey.split(",") : [];
    if (!ids.length) return undefined;
    let cancelado = false;
    setAssignVdotLoading(true);
    (async () => {
      const { data, error } = await supabase
        .from("athlete_evaluations")
        .select("athlete_id, vdot, test_date")
        .in("athlete_id", ids)
        .order("test_date", { ascending: false });
      if (cancelado) return;
      if (error) console.error("assign vdots:", error);
      // Viene ordenado por fecha desc, asi que la primera fila de cada atleta es
      // su ultima evaluacion.
      const porAtleta = {};
      for (const r of data || []) {
        const v = Number(r?.vdot);
        if (porAtleta[r.athlete_id] == null && Number.isFinite(v) && v > 0) porAtleta[r.athlete_id] = v;
      }
      setAssignVdotByAthlete(porAtleta);
      setAssignDeltaByAthlete(
        Object.fromEntries(Object.entries(porAtleta).map(([id, v]) => [id, String(progressionDelta(v) ?? 0)])),
      );
      setAssignVdotLoading(false);
    })();
    return () => {
      cancelado = true;
    };
  }, [assigningWorkoutRow, assigningBatchRows, athleteIdsKey]);

  const assignVdotFor = (a) => assignVdotByAthlete[a?.id] ?? null;

  const assignDeltaFor = (a) => {
    const vdot = assignVdotFor(a);
    if (!vdot) return null;
    const raw = assignDeltaByAthlete[a?.id];
    const n = Number(raw);
    // Un delta vacio cae al sugerido y no a 0, porque 0 significa "entrenar en su
    // estado actual", que es una decision distinta y debe teclearse.
    if (raw != null && String(raw).trim() !== "" && Number.isFinite(n)) return n;
    return progressionDelta(vdot) ?? 0;
  };

  const assignTargetVdotFor = (a) => {
    const vdot = assignVdotFor(a);
    if (!vdot) return null;
    const objetivo = vdot + (assignDeltaFor(a) ?? 0);
    return objetivo > 0 ? objetivo : vdot;
  };

  const buildAssignedRow = (row, athlete, scheduledDate, assignedTitle) => {
    const targetVdot = assignTargetVdotFor(athlete);
    // Planes GPX: grade_pct → Minetti con el VDOT del atleta (no rescale de biblioteca).
    const rawStructure = Array.isArray(row.structure) ? row.structure : [];
    const structure = stripTestTimeGoalsFromStructure(
      assignedTitle,
      structureHasGradePct(rawStructure)
        ? applyGradeAdjustedPacesToStructure(
            rawStructure,
            targetVdot,
            raceZoneFromStructure(rawStructure, "M"),
          )
        : enrichStructureWithPaces(
            rescaleStructureToVdot(rawStructure, targetVdot),
            targetVdot,
            athlete.fc_max,
          ),
      row.is_fitness_test,
    );
    const durationFromGpx = structureHasGradePct(rawStructure)
      ? estimateDurationMinFromStructure(structure)
      : null;
    // Totales desde los pasos YA reescalados al atleta: los guardados en la
    // plantilla pueden no cuadrar (ver "Revisar biblioteca") y además fueron
    // calculados con otros ritmos. Si los pasos no alcanzan, la plantilla manda.
    const stepTotals = computeWorkoutTotals(
      getWorkoutDetailGroups({ title: assignedTitle, structure }, targetVdot).groups,
    );
    const stepsKm = stepTotals.complete && stepTotals.totalKm ? Math.round(stepTotals.totalKm * 10) / 10 : null;
    const stepsMin = stepTotals.complete && stepTotals.totalSecs ? Math.round(stepTotals.totalSecs / 60) : null;
    return {
      athlete_id: athlete.id,
      coach_id: coachUserId,
      title: assignedTitle,
      type: row.type,
      total_km: stepsKm ?? (Number(row.total_km) || 0),
      duration_min: durationFromGpx || stepsMin || Number(row.duration_min) || 0,
      description: stripTestTimeGoalFromDescription(
        assignedTitle,
        row.description || "",
        row.is_fitness_test,
      ),
      structure,
      generated_with_vdot: Number(targetVdot) || null,
      library_id: row.id,
      done: false,
      scheduled_date: scheduledDate,
    };
  };

  const exitLibraryMultiSelect = () => {
    setLibraryMultiSelect(false);
    setLibrarySelectedIds([]);
  };

  const toggleLibrarySelected = (id) => {
    const key = String(id);
    setLibrarySelectedIds((prev) =>
      prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key],
    );
  };

  const openLibraryBatchAssign = async () => {
    const rows = librarySelectedIds
      .map((id) => items.find((r) => String(r.id) === String(id)))
      .filter(Boolean);
    if (!rows.length) {
      notify("Selecciona al menos un workout");
      return;
    }
    const hydrated = await ensureStructures(rows);
    if (!hydrated) return;
    const start = new Date();
    const dates = {};
    const titles = {};
    hydrated.forEach((r, i) => {
      dates[String(r.id)] = formatLocalYMD(addDays(start, i));
      titles[String(r.id)] = (r.title && String(r.title).trim()) || "";
    });
    setBatchDatesById(dates);
    setBatchTitlesById(titles);
    setAssignSelectedAthleteIds([]);
    setAssigningBatchRows(hydrated);
  };

  const openMoveToFolder = () => {
    const rows = librarySelectedIds
      .map((id) => items.find((r) => String(r.id) === String(id)))
      .filter((row) => canMutateRow(row));
    if (!rows.length) {
      notify("Selecciona workouts propios para mover");
      return;
    }
    setMoveFolderId("");
    setMoveModalOpen(true);
  };

  const confirmMoveToFolder = async () => {
    const ids = librarySelectedIds
      .map((id) => items.find((r) => String(r.id) === String(id)))
      .filter((row) => canMutateRow(row))
      .map((r) => r.id);
    if (!ids.length) {
      notify("Selecciona workouts propios para mover");
      return;
    }
    setMovingToFolder(true);
    const folderId = moveFolderId === "" || moveFolderId == null ? null : moveFolderId;
    const { error } = await moveLibraryWorkoutsToFolder({ ids, folderId, coachId: coachUserId });
    setMovingToFolder(false);
    if (error) {
      notify(error.message || "No se pudieron mover");
      return;
    }
    setItems((prev) =>
      prev.map((x) => (ids.some((id) => String(id) === String(x.id)) ? { ...x, folder_id: folderId } : x)),
    );
    setMoveFolderId("");
    setMoveModalOpen(false);
    exitLibraryMultiSelect();
    notify(folderId ? "Movidos a la carpeta" : "Movidos a Sin carpeta");
  };

  const createFolder = async () => {
    if (!coachUserId) return;
    const name = newFolderName.trim();
    if (!name) {
      notify("Escribe un nombre de carpeta");
      return;
    }
    setFolderBusy(true);
    const { data, error } = await createLibraryFolder(coachUserId, name);
    setFolderBusy(false);
    if (error) {
      notify(error.message?.includes("library_folders_coach_name") ? "Ya existe una carpeta con ese nombre" : (error.message || "No se pudo crear"));
      return;
    }
    setNewFolderName("");
    if (data) setFolders((prev) => [...prev, data].sort((a, b) => (a.sort_order - b.sort_order) || a.name.localeCompare(b.name)));
    notify("Carpeta creada");
  };

  const saveRenameFolder = async (folder) => {
    const name = renameFolderValue.trim();
    if (!name) {
      notify("Escribe un nombre");
      return;
    }
    setFolderBusy(true);
    const { error } = await renameLibraryFolder(folder.id, coachUserId, name);
    setFolderBusy(false);
    if (error) {
      notify(error.message || "No se pudo renombrar");
      return;
    }
    setFolders((prev) => prev.map((f) => (String(f.id) === String(folder.id) ? { ...f, name } : f)));
    setRenamingFolderId(null);
    notify("Carpeta renombrada");
  };

  const removeFolder = async (folder) => {
    setFolderBusy(true);
    const { error } = await deleteLibraryFolder(folder.id, coachUserId);
    setFolderBusy(false);
    if (error) {
      notify(error.message || "No se pudo eliminar");
      return;
    }
    setItems((prev) =>
      prev.map((x) => (String(x.folder_id) === String(folder.id) ? { ...x, folder_id: null } : x)),
    );
    setFolders((prev) => prev.filter((f) => String(f.id) !== String(folder.id)));
    if (String(folderFilter) === String(folder.id)) setFolderFilter("all");
    notify("Carpeta eliminada. Los workouts pasaron a Sin carpeta.");
  };

  const assignDirectly = async (row) => {
    if (!coachUserId) return;
    if (assignVdotLoading) {
      notify("Espera, estamos leyendo el VDOT de los atletas");
      return;
    }
    if (!Array.isArray(assignSelectedAthleteIds) || assignSelectedAthleteIds.length === 0) {
      notify("Selecciona al menos un atleta");
      return;
    }
    if (!assignDate) {
      notify("Selecciona la fecha");
      return;
    }
    const athleteRows = (athletes || []).filter((a) => assignSelectedAthleteIds.includes(String(a.id)));
    if (athleteRows.length === 0) {
      notify("No se encontraron atletas seleccionados.");
      return;
    }
    const assignedTitle =
      (assignTitle || "").trim() ||
      (row.title && String(row.title).trim()) ||
      "Entreno";
    setAssignSaving(true);
    const hydrated = await ensureStructures([row]);
    if (!hydrated?.[0]) {
      setAssignSaving(false);
      return;
    }
    const payload = athleteRows.map((a) => buildAssignedRow(hydrated[0], a, assignDate, assignedTitle));
    const { error } = await insertAssignedWorkouts(payload);
    setAssignSaving(false);
    if (error) {
      console.error(error);
      notify(`Error al asignar: ${error.message}`);
      return;
    }
    await Promise.all(
      athleteRows.map((a) =>
        sendWorkoutAssignmentPushToAthlete({
          athleteUserId: a?.user_id,
          workoutTitle: assignedTitle,
          scheduledDate: assignDate,
        }),
      ),
    );
    notify(`Workout asignado a ${athleteRows.length} atletas`);
    setAssigningWorkoutRow(null);
    setAssignSelectedAthleteIds([]);
    setAssignTitle("");
  };

  const assignLibraryBatch = async () => {
    if (!coachUserId) return;
    const rows = assigningBatchRows || [];
    if (assignVdotLoading) {
      notify("Espera, estamos leyendo el VDOT de los atletas");
      return;
    }
    if (!Array.isArray(assignSelectedAthleteIds) || assignSelectedAthleteIds.length === 0) {
      notify("Selecciona al menos un atleta");
      return;
    }
    if (rows.some((r) => !batchDatesById[String(r.id)])) {
      notify("Pon una fecha a cada workout");
      return;
    }
    const athleteRows = (athletes || []).filter((a) => assignSelectedAthleteIds.includes(String(a.id)));
    if (athleteRows.length === 0) {
      notify("No se encontraron atletas seleccionados.");
      return;
    }
    setAssignSaving(true);
    const hydrated = await ensureStructures(rows);
    if (!hydrated) {
      setAssignSaving(false);
      return;
    }
    const payload = [];
    for (const row of hydrated) {
      const scheduledDate = batchDatesById[String(row.id)];
      const assignedTitle =
        (batchTitlesById[String(row.id)] || "").trim() ||
        (row.title && String(row.title).trim()) ||
        "Entreno";
      for (const a of athleteRows) {
        payload.push(buildAssignedRow(row, a, scheduledDate, assignedTitle));
      }
    }
    const { error } = await insertAssignedWorkouts(payload);
    setAssignSaving(false);
    if (error) {
      console.error(error);
      notify(`Error al asignar: ${error.message}`);
      return;
    }
    const n = rows.length;
    const firstTitle =
      (batchTitlesById[String(rows[0].id)] || "").trim() ||
      rows[0].title ||
      "Entrenamiento";
    const pushBody = n === 1
      ? `${firstTitle} programado para el ${batchDatesById[String(rows[0].id)] || "día asignado"}`
      : `${n} entrenos asignados`;
    await Promise.all(
      athleteRows.map((a) =>
        sendWorkoutAssignmentPushToAthlete({
          athleteUserId: a?.user_id,
          workoutTitle: n === 1 ? firstTitle : `${n} entrenos asignados`,
          scheduledDate: batchDatesById[String(rows[0].id)],
          body: pushBody,
        }),
      ),
    );
    notify(`${n} workout${n === 1 ? "" : "s"} asignado${n === 1 ? "" : "s"} a ${athleteRows.length} atleta${athleteRows.length === 1 ? "" : "s"}`);
    setAssigningBatchRows(null);
    setBatchDatesById({});
    setBatchTitlesById({});
    setAssignSelectedAthleteIds([]);
    exitLibraryMultiSelect();
  };

  const globalGrouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = globalRows;
    if (q) {
      list = globalRows.filter((row) => {
        const typeLabel = (WORKOUT_TYPES.find((t) => t.id === row.type)?.label || row.type || "").toLowerCase();
        const coachLabel = (globalNameByCoach[row.coach_id] || "").toLowerCase();
        return (
          (row.title || "").toLowerCase().includes(q) ||
          (row.type || "").toLowerCase().includes(q) ||
          typeLabel.includes(q) ||
          coachLabel.includes(q)
        );
      });
    }
    const byCoach = {};
    for (const row of list) {
      const cid = row.coach_id;
      if (!byCoach[cid]) byCoach[cid] = [];
      byCoach[cid].push(row);
    }
    const coachIds = Object.keys(byCoach).sort((a, b) =>
      String(globalNameByCoach[a] || a).localeCompare(String(globalNameByCoach[b] || b)),
    );
    return { byCoach, coachIds };
  }, [globalRows, globalNameByCoach, search]);

  const copyGlobalWorkoutToMine = async (row) => {
    if (!adminLibraryOwnerId) return;
    setGlobalCopyingId(row.id);
    const hydrated = await ensureStructures([row]);
    if (!hydrated?.[0]) {
      setGlobalCopyingId(null);
      return;
    }
    const source = hydrated[0];
    const wtype = source.workout_type || source.type;
    const typeId = WORKOUT_TYPES.some((t) => t.id === wtype) ? wtype : WORKOUT_TYPES.some((t) => t.id === source.type) ? source.type : "easy";
    const dist = Number.isFinite(Number(source.distance_km))
      ? Number(source.distance_km)
      : Number.isFinite(Number(source.total_km))
        ? Number(source.total_km)
        : 0;
    const ins = {
      coach_id: adminLibraryOwnerId,
      title: (source.title && String(source.title).trim()) || "Entreno",
      type: typeId,
      workout_type: String(wtype || typeId),
      total_km: dist,
      distance_km: dist,
      duration_min: Number.isFinite(Number(source.duration_min)) ? Math.round(Number(source.duration_min)) : 0,
      description: source.description != null ? String(source.description) : "",
      structure: Array.isArray(source.structure) ? source.structure : [],
      is_fitness_test:
        source.is_fitness_test === true
        || (source.is_fitness_test !== false && isTestWorkoutTitle(source.title)),
      is_system: false,
    };
    if (source.intensity) ins.intensity = String(source.intensity);
    if (source.notes) ins.notes = String(source.notes);
    const { error } = await supabase.from("workout_library").insert(ins);
    setGlobalCopyingId(null);
    if (error) {
      notify(error.message || "No se pudo copiar.");
      return;
    }
    notify("Copiado a tu biblioteca ✓");
    if (typeof onCopiedGlobalToLibrary === "function") onCopiedGlobalToLibrary();
    load();
  };

  const copyCatalogWorkout = async (row) => {
    if (!coachUserId) return;
    setCatalogCopyingId(row.id);
    const { error, already } = await copySystemWorkoutToLibrary({ source: row, coachId: coachUserId });
    setCatalogCopyingId(null);
    if (error) {
      notify(error.message || "No se pudo copiar.");
      return;
    }
    notify(already ? "Ya estaba en tu biblioteca" : "Copiado a tu biblioteca ✓");
    if (typeof onCopiedGlobalToLibrary === "function") onCopiedGlobalToLibrary();
    load();
  };

  const catalogGrouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = catalogRows;
    if (q) {
      list = catalogRows.filter((row) => {
        const typeLabel = (WORKOUT_TYPES.find((t) => t.id === row.type)?.label || row.type || "").toLowerCase();
        return (
          (row.title || "").toLowerCase().includes(q) ||
          (row.type || "").toLowerCase().includes(q) ||
          typeLabel.includes(q) ||
          (row.category || "").toLowerCase().includes(q)
        );
      });
    }
    const byCat = {};
    for (const row of list) {
      const cat = (row.category && String(row.category).trim()) || "Sin categoría";
      if (!byCat[cat]) byCat[cat] = [];
      byCat[cat].push(row);
    }
    const categories = Object.keys(byCat).sort((a, b) => a.localeCompare(b, "es"));
    return { byCat, categories };
  }, [catalogRows, search]);

  const libTabBtn = (active) => ({
    padding: "10px 16px",
    borderRadius: 10,
    border: active ? "none" : "1px solid #e2e8f0",
    background: active ? "var(--pf-navy)" : "#fff",
    color: active ? "#fff" : "#475569",
    fontWeight: 800,
    fontSize: ".82em",
    cursor: "pointer",
    fontFamily: "inherit",
  });

  const showAdminTabs = Boolean(isLibraryAdmin);
  const activeTab =
    !showAdminTabs && (libraryTab === "global" || libraryTab === "marketplace_plans")
      ? "mine"
      : libraryTab;

  return (
    <div style={S.page}>
      <div style={{ marginBottom: 22 }}>
        <h1 style={S.pageTitle}>Biblioteca</h1>
        <p style={{ color: "#475569", fontSize: ".82em", marginTop: 4 }}>
          Workouts guardados para reutilizar en el generador y asignar a atletas
        </p>
        <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
            <button type="button" style={libTabBtn(activeTab === "mine")} onClick={() => setLibraryTab("mine")}>
              Mi biblioteca
            </button>
            <button type="button" style={libTabBtn(activeTab === "catalog")} onClick={() => setLibraryTab("catalog")}>
              Catálogo
            </button>
            {showAdminTabs ? (
              <>
                <button type="button" style={libTabBtn(activeTab === "global")} onClick={() => setLibraryTab("global")}>
                  Todos los coaches
                </button>
                <button type="button" style={libTabBtn(activeTab === "marketplace_plans")} onClick={() => setLibraryTab("marketplace_plans")}>
                  Planes Marketplace
                </button>
              </>
            ) : null}
          </div>
      </div>
      <div style={{ ...S.card, marginBottom: 18 }}>
        <input ref={fitInputRef} type="file" accept=".fit,.json" multiple onChange={onFitFilesSelected} style={{ display: "none" }} />
        {libraryCheckOpen ? (
          <LibraryCheckPanel
            coachUserId={coachUserId}
            notify={notify}
            onClose={() => setLibraryCheckOpen(false)}
            onFixed={() => load()}
          />
        ) : null}
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
          <div style={{ fontSize: ".72em", color: "#64748b" }}>Buscar por nombre o tipo</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {activeTab === "mine" && coachUserId ? (
              <button
                type="button"
                onClick={() => {
                  if (libraryMultiSelect) {
                    exitLibraryMultiSelect();
                    return;
                  }
                  setAssigningWorkoutRow(null);
                  setAssignTitle("");
                  setLibraryMultiSelect(true);
                }}
                style={{
                  border: libraryMultiSelect ? "1px solid #fecaca" : "1px solid #bfdbfe",
                  background: libraryMultiSelect ? "#fef2f2" : "#eff6ff",
                  color: libraryMultiSelect ? "#b91c1c" : "#1d4ed8",
                  borderRadius: 8,
                  padding: "8px 12px",
                  fontWeight: 800,
                  cursor: "pointer",
                  fontFamily: "inherit",
                  fontSize: ".78em",
                }}
              >
                {libraryMultiSelect ? "Cancelar selección" : "Seleccionar varios"}
              </button>
            ) : null}
            <button
              type="button"
              onClick={openFitFilePicker}
              disabled={!coachUserId || fitImporting || fitImportSaving}
              style={{
                border: "1px solid #bfdbfe",
                background: fitImporting || fitImportSaving ? "#e2e8f0" : "#eff6ff",
                color: fitImporting || fitImportSaving ? "#64748b" : "#1d4ed8",
                borderRadius: 8,
                padding: "8px 12px",
                fontWeight: 800,
                cursor: !coachUserId || fitImporting || fitImportSaving ? "not-allowed" : "pointer",
                fontFamily: "inherit",
                fontSize: ".78em",
              }}
            >
              {fitImporting ? "Leyendo…" : <IconLabel icon="upload">Importar .fit/.json</IconLabel>}
            </button>
            {activeTab === "mine" ? (
              <button
                type="button"
                onClick={() => setLibraryCheckOpen(true)}
                disabled={!coachUserId}
                style={{
                  border: "1px solid #fed7aa",
                  background: "#fff7ed",
                  color: "#9a3412",
                  borderRadius: 8,
                  padding: "8px 12px",
                  fontWeight: 800,
                  cursor: coachUserId ? "pointer" : "not-allowed",
                  fontFamily: "inherit",
                  fontSize: ".78em",
                }}
              >
                <IconLabel icon="search">Revisar biblioteca</IconLabel>
              </button>
            ) : null}
          </div>
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Ej: tempo, intervalos, rodaje…"
          style={{
            width: "100%",
            maxWidth: 400,
            background: "#f1f5f9",
            border: "1px solid #e2e8f0",
            borderRadius: 8,
            padding: "10px 12px",
            color: "#0f172a",
            fontFamily: "inherit",
            fontSize: ".85em",
            outline: "none",
            boxSizing: "border-box",
          }}
        />
        {activeTab === "mine" && coachUserId ? (
          <div style={{ marginTop: 12 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 8 }}>
              {[
                { id: "all", label: "Todas" },
                { id: "none", label: "Sin carpeta" },
                ...folders.map((f) => ({ id: String(f.id), label: f.name })),
              ].map((chip) => {
                const on = String(folderFilter) === String(chip.id);
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setFolderFilter(chip.id)}
                    style={{
                      border: on ? "none" : "1px solid #e2e8f0",
                      background: on ? "var(--pf-navy)" : "#fff",
                      color: on ? "#fff" : "#475569",
                      borderRadius: 999,
                      padding: "6px 12px",
                      fontWeight: 800,
                      fontSize: ".75em",
                      cursor: "pointer",
                      fontFamily: "inherit",
                    }}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Nueva carpeta"
                disabled={folderBusy}
                style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 10px", fontFamily: "inherit", fontSize: ".8em", minWidth: 160 }}
              />
              <button
                type="button"
                onClick={createFolder}
                disabled={folderBusy || !newFolderName.trim()}
                style={{ border: "1px solid #c7d2fe", background: "#eef2ff", color: "#4338ca", borderRadius: 8, padding: "8px 12px", fontWeight: 800, fontSize: ".78em", cursor: folderBusy ? "not-allowed" : "pointer", fontFamily: "inherit" }}
              >
                Crear carpeta
              </button>
            </div>
            {ownFolders.length ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
                {ownFolders.map((f) => (
                  <div key={f.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", fontSize: ".78em" }}>
                    {renamingFolderId === f.id ? (
                      <>
                        <input
                          value={renameFolderValue}
                          onChange={(e) => setRenameFolderValue(e.target.value)}
                          style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "6px 8px", fontFamily: "inherit", fontSize: "1em" }}
                        />
                        <button type="button" onClick={() => saveRenameFolder(f)} disabled={folderBusy} style={{ border: "none", background: "var(--pf-navy)", color: "#fff", borderRadius: 6, padding: "5px 10px", fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>
                          Guardar
                        </button>
                        <button type="button" onClick={() => setRenamingFolderId(null)} style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 6, padding: "5px 10px", cursor: "pointer", fontFamily: "inherit" }}>
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <>
                        <span style={{ fontWeight: 700, color: "#334155" }}>{f.name}</span>
                        <button
                          type="button"
                          onClick={() => { setRenamingFolderId(f.id); setRenameFolderValue(f.name); }}
                          style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 6, padding: "4px 8px", cursor: "pointer", fontFamily: "inherit", fontSize: ".92em" }}
                        >
                          Renombrar
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFolder(f)}
                          disabled={folderBusy}
                          style={{ border: "1px solid #fecaca", background: "#fef2f2", color: "#b91c1c", borderRadius: 6, padding: "4px 8px", cursor: folderBusy ? "not-allowed" : "pointer", fontFamily: "inherit", fontSize: ".92em" }}
                        >
                          Eliminar
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      {!coachUserId ? (
        <div style={{ color: "#64748b", fontSize: ".9em" }}>Inicia sesión para ver tu biblioteca.</div>
      ) : activeTab === "marketplace_plans" && showAdminTabs ? (
        marketplacePlansAdminLoading ? (
          <SkeletonList count={3} label="Cargando planes del marketplace…" />
        ) : marketplacePlansForAdmin.length === 0 ? (
          <div style={{ ...S.card, color: "#64748b", fontSize: ".9em" }}>No hay planes en marketplace.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {marketplacePlansForAdmin.map((p) => {
              const coachOrigin =
                marketplaceCoachLabelById[String(p.coach_user_id)] || p.coach_name || p.coach_user_id || "Coach";
              const estado = !p.is_active ? "Inactivo" : p.is_approved ? "Aprobado" : "Pendiente";
              const estadoColor = !p.is_active ? "#ef4444" : p.is_approved ? "#16a34a" : "#b45309";
              return (
                <div
                  key={p.id}
                  style={{
                    ...S.card,
                    margin: 0,
                    padding: 14,
                    border: "1px solid #e2e8f0",
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    gap: 12,
                    alignItems: "flex-start",
                  }}
                >
                  <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                    <div style={{ fontWeight: 800, color: "#0f172a", fontSize: ".95em" }}>{p.title}</div>
                    <div style={{ fontSize: ".78em", color: "#64748b", marginTop: 6, lineHeight: 1.5 }}>
                      <div>
                        <strong>Coach origen:</strong> {coachOrigin}
                      </div>
                      <div>
                        Nivel: {p.level || "—"} · {p.duration_weeks ?? "—"} sem · {p.sessions_per_week ?? "—"} sesiones/sem{isIosApp() ? "" : ` · $${formatCopInt(p.price_cop || 0)} COP`}
                      </div>
                      <div style={{ fontWeight: 800, color: estadoColor, marginTop: 4 }}>Estado: {estado}</div>
                    </div>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                    <button
                      type="button"
                      onClick={() => setLibraryMarketplacePlanDetail(p)}
                      style={{
                        padding: "8px 12px",
                        borderRadius: 8,
                        border: "1px solid #bae6fd",
                        background: "#f0f9ff",
                        color: "#0369a1",
                        fontWeight: 800,
                        fontSize: ".78em",
                        cursor: "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      <IconLabel icon="eye">Ver completo</IconLabel>
                    </button>
                    <button
                      type="button"
                      disabled={adminMarketplaceCopyingId === p.id}
                      onClick={() => copyMarketplacePlanForAdminEdit(p)}
                      style={{
                        padding: "8px 12px",
                        borderRadius: 8,
                        border: "none",
                        background: adminMarketplaceCopyingId === p.id ? "#e2e8f0" : "var(--pf-navy)",
                        color: adminMarketplaceCopyingId === p.id ? "#64748b" : "#fff",
                        fontWeight: 800,
                        fontSize: ".78em",
                        cursor: adminMarketplaceCopyingId === p.id ? "not-allowed" : "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      {adminMarketplaceCopyingId === p.id ? "Copiando…" : "Copiar y editar"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : activeTab === "global" && showAdminTabs ? (
        globalLoading ? (
          <SkeletonList count={3} label="Cargando todos los coaches…" />
        ) : globalRows.length === 0 ? (
          <div style={{ ...S.card, color: "#64748b", fontSize: ".9em" }}>No hay workouts en bibliotecas.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            {globalGrouped.coachIds.map((cid) => (
              <div key={cid}>
                <div style={{ fontSize: ".78em", fontWeight: 800, color: "#475569", marginBottom: 10, letterSpacing: ".04em" }}>
                  Coach: {globalNameByCoach[cid] || cid}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {globalGrouped.byCoach[cid].map((row) => {
                    const typeKey = row.workout_type || row.type;
                    const wt = WORKOUT_TYPES.find((t) => t.id === typeKey) || WORKOUT_TYPES.find((t) => t.id === row.type) || WORKOUT_TYPES[0];
                    const dist = row.distance_km ?? row.total_km;
                    const isOwn = String(row.coach_id) === String(adminLibraryOwnerId);
                    return (
                      <div
                        key={row.id}
                        style={{
                          ...S.card,
                          margin: 0,
                          padding: 14,
                          display: "flex",
                          flexWrap: "wrap",
                          justifyContent: "space-between",
                          gap: 12,
                          alignItems: "center",
                          border: "1px solid #e2e8f0",
                        }}
                      >
                        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                          <div style={{ fontWeight: 700, color: "#0f172a" }}>{row.title}</div>
                          <div style={{ fontSize: ".75em", color: "#64748b", lineHeight: 1.45 }}>
                            Tipo: {wt.label}
                            {" · "}
                            Duración: {row.duration_min} min
                            {" · "}
                            Distancia: {dist} km
                            {row.intensity ? (
                              <>
                                {" · "}
                                Intensidad: {row.intensity}
                              </>
                            ) : null}
                          </div>
                        </div>
                        {!isOwn ? (
                          <button
                            type="button"
                            disabled={globalCopyingId === row.id}
                            onClick={() => copyGlobalWorkoutToMine(row)}
                            style={{
                              padding: "8px 12px",
                              borderRadius: 8,
                              border: "none",
                              background: globalCopyingId === row.id ? "#e2e8f0" : "var(--pf-navy)",
                              color: globalCopyingId === row.id ? "#64748b" : "#fff",
                              fontWeight: 700,
                              fontSize: ".78em",
                              cursor: globalCopyingId === row.id ? "not-allowed" : "pointer",
                              fontFamily: "inherit",
                            }}
                          >
                            {globalCopyingId === row.id ? "Copiando…" : "Copiar a mi biblioteca"}
                          </button>
                        ) : (
                          <span style={{ fontSize: ".72em", color: "#94a3b8" }}>Ya es tuyo</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )
      ) : activeTab === "catalog" ? (
        catalogLoading ? (
          <SkeletonList count={3} label="Cargando catálogo…" />
        ) : catalogRows.length === 0 ? (
          <EmptyState compact icon="book" title="El catálogo está vacío" text="Aquí aparecerán los entrenos base de la plataforma." />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            {catalogGrouped.categories.map((cat) => (
              <div key={cat}>
                <div style={{ fontSize: ".78em", fontWeight: 800, color: "#475569", marginBottom: 10, letterSpacing: ".04em" }}>
                  {cat}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {catalogGrouped.byCat[cat].map((row) => {
                    const wt = WORKOUT_TYPES.find((t) => t.id === row.type) || WORKOUT_TYPES[0];
                    const already = items.some((x) => String(x.copied_from_id) === String(row.id));
                    return (
                      <div
                        key={row.id}
                        style={{
                          ...S.card,
                          margin: 0,
                          padding: 14,
                          display: "flex",
                          flexWrap: "wrap",
                          justifyContent: "space-between",
                          gap: 12,
                          alignItems: "center",
                          border: "1px solid #e2e8f0",
                        }}
                      >
                        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                          <div style={{ fontWeight: 700, color: "#0f172a" }}>{row.title}</div>
                          <div style={{ fontSize: ".75em", color: "#64748b", lineHeight: 1.45 }}>
                            {wt.label} · {row.duration_min} min · {row.total_km} km
                            {row.is_fitness_test ? " · TEST" : ""}
                          </div>
                          {row.description ? (
                            <div style={{ fontSize: ".75em", color: "#94a3b8", marginTop: 4 }}>{row.description}</div>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          disabled={catalogCopyingId === row.id || already}
                          onClick={() => copyCatalogWorkout(row)}
                          style={{
                            padding: "8px 12px",
                            borderRadius: 8,
                            border: "none",
                            background: already || catalogCopyingId === row.id ? "#e2e8f0" : "var(--pf-navy)",
                            color: already || catalogCopyingId === row.id ? "#64748b" : "#fff",
                            fontWeight: 700,
                            fontSize: ".78em",
                            cursor: already || catalogCopyingId === row.id ? "not-allowed" : "pointer",
                            fontFamily: "inherit",
                          }}
                        >
                          {already ? "Ya en tu biblioteca" : catalogCopyingId === row.id ? "Copiando…" : "Copiar a mi biblioteca"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )
      ) : loading ? (
        <SkeletonList count={3} label="Cargando biblioteca…" />
      ) : filtered.length === 0 ? (
        items.length === 0 ? (
          <EmptyState
            icon="book"
            title="Tu biblioteca está vacía"
            text="Guarda entrenos desde «Crear Workout» con «Guardar en Biblioteca», o importa tus archivos .fit para reutilizarlos y asignarlos."
          />
        ) : (
          <EmptyState compact icon="search" title="Sin resultados" text="Prueba con otro nombre o tipo, o cambia de carpeta." />
        )
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingBottom: libraryMultiSelect ? 88 : 0 }}>
          {filtered.map((row) => {
            const wt = WORKOUT_TYPES.find((t) => t.id === row.type) || WORKOUT_TYPES[0];
            const selected = librarySelectedIds.includes(String(row.id));
            return (
              <div
                key={row.id}
                style={{
                  ...S.card,
                  margin: 0,
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: 14,
                  border: libraryMultiSelect && selected ? "1px solid #93c5fd" : "1px solid #e2e8f0",
                  ...(libraryMultiSelect && selected ? { background: "#f8fbff" } : {}),
                }}
              >
                {libraryMultiSelect ? (
                  <label style={{ display: "flex", alignItems: "center", paddingTop: 4, cursor: "pointer", flexShrink: 0 }}>
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleLibrarySelected(row.id)}
                      aria-label={`Seleccionar ${row.title || "workout"}`}
                    />
                  </label>
                ) : null}
                <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: "1.05em", fontWeight: 700, color: "#0f172a" }}>{row.title}</span>
                    <span
                      style={{
                        fontSize: ".65em",
                        fontWeight: 700,
                        letterSpacing: ".08em",
                        color: wt.color,
                        border: `1px solid ${wt.color}55`,
                        borderRadius: 6,
                        padding: "3px 8px",
                      }}
                    >
                      {wt.label}
                    </span>
                    {row.folder_id ? (
                      <span style={{ fontSize: ".65em", fontWeight: 700, color: "#4338ca", background: "#eef2ff", borderRadius: 6, padding: "3px 8px" }}>
                        {folders.find((f) => String(f.id) === String(row.folder_id))?.name || "Carpeta"}
                      </span>
                    ) : null}
                    {row.is_fitness_test ? (
                      <span
                        style={{
                          fontSize: ".65em",
                          fontWeight: 800,
                          letterSpacing: ".06em",
                          color: "#b45309",
                          border: "1px solid #fde68a",
                          background: "#fffbeb",
                          borderRadius: 6,
                          padding: "3px 8px",
                        }}
                      >
                        TEST
                      </span>
                    ) : null}
                  </div>
                  <div style={{ fontSize: ".78em", color: "#64748b", marginBottom: 6 }}>{row.description}</div>
                  <div style={{ fontSize: ".75em", color: "#94a3b8" }}>
                    <span className="pf-num">{row.total_km} km · {row.duration_min} min</span>
                    {row.created_at && (
                      <span style={{ marginLeft: 10, color: "#475569" }}>
                        · {new Date(row.created_at).toLocaleDateString("es", { dateStyle: "medium" })}
                      </span>
                    )}
                  </div>
                  {canMutateRow(row) ? (
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 8, fontSize: ".72em", color: "#475569", cursor: "pointer", fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={row.is_fitness_test === true}
                      onChange={(e) => setFitnessTestFlag(row, e.target.checked)}
                    />
                    TEST de esfuerzo (sin objetivo de tiempo)
                  </label>
                  ) : null}
                </div>
                <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={async () => {
                      const hydrated = await ensureStructures([row]);
                      if (!hydrated?.[0]) return;
                      onUseWorkout(hydrated[0]);
                    }}
                    style={{
                      background: "var(--pf-primary)",
                      border: "none",
                      borderRadius: 8,
                      padding: "8px 14px",
                      color: "white",
                      fontWeight: 800,
                      cursor: "pointer",
                      fontFamily: "inherit",
                      fontSize: ".8em",
                    }}
                  >
                    Usar
                  </button>
                  <button
                    type="button"
                    disabled={libraryMultiSelect}
                    onClick={() => {
                      if (libraryMultiSelect) return;
                      setAssigningWorkoutRow(row);
                      setAssignTitle(row.title || "");
                      setAssignDate(formatLocalYMD(new Date()));
                      setAssignSelectedAthleteIds([]);
                    }}
                    style={{
                      background: libraryMultiSelect ? "#f1f5f9" : "rgba(59,130,246,.12)",
                      border: `1px solid ${libraryMultiSelect ? "#e2e8f0" : "rgba(59,130,246,.35)"}`,
                      borderRadius: 8,
                      padding: "8px 12px",
                      color: libraryMultiSelect ? "#94a3b8" : "#1d4ed8",
                      fontWeight: 700,
                      cursor: libraryMultiSelect ? "not-allowed" : "pointer",
                      fontFamily: "inherit",
                      fontSize: ".78em",
                    }}
                  >
                    <IconLabel icon="calendar">Asignar</IconLabel>
                  </button>
                  {canMutateRow(row) ? (
                  <button
                    type="button"
                    onClick={() => deleteRow(row.id)}
                    disabled={deletingId === row.id}
                    style={{
                      background: "rgba(239,68,68,.1)",
                      border: "1px solid rgba(239,68,68,.35)",
                      borderRadius: 8,
                      padding: "8px 14px",
                      color: "#f87171",
                      fontWeight: 700,
                      cursor: deletingId === row.id ? "not-allowed" : "pointer",
                      fontFamily: "inherit",
                      fontSize: ".8em",
                    }}
                  >
                    {deletingId === row.id ? "…" : "Eliminar"}
                  </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {libraryMarketplacePlanDetail ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 10032, background: "rgba(15,23,42,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ ...S.card, width: "100%", maxWidth: 720, margin: 0, maxHeight: "90vh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", marginBottom: 8 }}>
              <div style={{ fontSize: "1.05em", fontWeight: 900 }}>{libraryMarketplacePlanDetail.title}</div>
              <button type="button" onClick={() => setLibraryMarketplacePlanDetail(null)} style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 8, padding: "6px 10px", cursor: "pointer", fontFamily: "inherit" }}>
                <Icon name="x" size={16} style={{ margin: "0 auto" }} />
              </button>
            </div>
            <div style={{ color: "#475569", fontSize: ".86em", marginBottom: 10 }}>{libraryMarketplacePlanDetail.description || "Sin descripción."}</div>
            <div style={{ fontSize: ".78em", fontWeight: 800, color: "#334155", marginBottom: 8 }}>Entrenos de muestra</div>
            <MarketplacePlanWorkoutsAccordion previewWorkouts={getMarketplacePlanWorkoutRows(libraryMarketplacePlanDetail)} resetKey={libraryMarketplacePlanDetail.id} />
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
              <button type="button" onClick={() => setLibraryMarketplacePlanDetail(null)} style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 8, padding: "8px 12px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                Cerrar
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {assigningWorkoutRow ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 300, background: "rgba(15,23,42,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ ...S.card, width: "100%", maxWidth: 540, margin: 0 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <div style={{ fontSize: ".95em", fontWeight: 900, color: "#0f172a" }}>Asignar workout</div>
              <button type="button" onClick={() => { setAssigningWorkoutRow(null); setAssignTitle(""); }} disabled={assignSaving} style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 8, padding: "6px 10px", cursor: assignSaving ? "not-allowed" : "pointer", fontFamily: "inherit" }}><Icon name="x" size={16} style={{ margin: "0 auto" }} /></button>
            </div>
            <div style={{ fontSize: ".78em", color: "#64748b", marginBottom: 8 }}>
              {assigningWorkoutRow.title}
            </div>
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: ".72em", color: "#64748b", marginBottom: 6 }}>Nombre del workout</div>
              <input
                type="text"
                value={assignTitle}
                onChange={(e) => setAssignTitle(e.target.value)}
                placeholder={assigningWorkoutRow.title || "Entreno"}
                disabled={assignSaving}
                style={{ width: "100%", border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 10px", fontFamily: "inherit", boxSizing: "border-box", fontSize: ".88em", color: "#0f172a" }}
              />
              <div style={{ fontSize: ".68em", color: "#94a3b8", marginTop: 4, lineHeight: 1.4 }}>
                Este nombre es el que verán los atletas seleccionados (y en el reloj). La biblioteca no cambia.
              </div>
            </div>
            <div style={{ marginBottom: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" onClick={() => setAssignSelectedAthleteIds((athletes || []).map((a) => String(a.id)))} style={{ border: "1px solid #bfdbfe", background: "#eff6ff", color: "#1d4ed8", borderRadius: 8, padding: "6px 10px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: ".76em" }}>
                Seleccionar todos
              </button>
              <button type="button" onClick={() => setAssignSelectedAthleteIds([])} style={{ border: "1px solid #e2e8f0", background: "#fff", color: "#475569", borderRadius: 8, padding: "6px 10px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: ".76em" }}>
                Deseleccionar todos
              </button>
            </div>
            <AthleteGroupChips athletes={athletes} selectedIds={assignSelectedAthleteIds} onSelect={setAssignSelectedAthleteIds} />
            <div style={{ fontSize: ".72em", color: "#64748b", marginBottom: 6, lineHeight: 1.45 }}>
              Los ritmos de la biblioteca están escritos a VDOT {PLAN_CALIBRATION_VDOT}. Al asignar se recalculan al
              VDOT de cada atleta más un delta de progresión, que puedes ajustar.
            </div>
            <div style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: 10, maxHeight: 220, overflowY: "auto", marginBottom: 12 }}>
              {(athletes || []).map((a) => {
                const checked = assignSelectedAthleteIds.includes(String(a.id));
                const vdot = assignVdotFor(a);
                const targetVdot = assignTargetVdotFor(a);
                return (
                  <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 2px", fontSize: ".82em", color: "#0f172a" }}>
                    {/* El label envuelve solo el check y el nombre: si envolviera el
                        input del delta, teclear en el alternaria la seleccion. */}
                    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", flex: 1, minWidth: 0 }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setAssignSelectedAthleteIds((prev) =>
                            prev.includes(String(a.id)) ? prev.filter((x) => x !== String(a.id)) : [...prev, String(a.id)],
                          )
                        }
                      />
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.name}</span>
                    </label>
                    {checked && assignVdotLoading ? (
                      <span style={{ fontSize: ".9em", color: "#94a3b8" }}>leyendo VDOT…</span>
                    ) : null}
                    {checked && !assignVdotLoading && vdot ? (
                      <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: ".9em", color: "#64748b", flexShrink: 0 }}>
                        <span>VDOT {vdot.toFixed(1)}</span>
                        <span>+</span>
                        <input
                          type="number"
                          step="0.5"
                          value={assignDeltaByAthlete[a.id] ?? String(progressionDelta(vdot) ?? 0)}
                          onChange={(e) => setAssignDeltaByAthlete((prev) => ({ ...prev, [a.id]: e.target.value }))}
                          title="Delta de progresión sobre su VDOT actual"
                          style={{ width: 52, border: "1px solid #e2e8f0", borderRadius: 6, padding: "3px 5px", fontFamily: "inherit", fontSize: "1em", textAlign: "center" }}
                        />
                        <span>
                          → <b style={{ color: "#b45309" }}>{targetVdot != null ? targetVdot.toFixed(1) : "—"}</b>
                        </span>
                      </span>
                    ) : null}
                    {checked && !assignVdotLoading && !vdot ? (
                      <span style={{ fontSize: ".9em", color: "#b45309", flexShrink: 0 }}>sin VDOT · ritmos del plan</span>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: ".72em", color: "#64748b", marginBottom: 6 }}>Fecha del workout</div>
              <input type="date" value={assignDate} onChange={(e) => setAssignDate(e.target.value)} style={{ width: "100%", border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 10px", fontFamily: "inherit", boxSizing: "border-box" }} />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" onClick={() => { setAssigningWorkoutRow(null); setAssignTitle(""); }} disabled={assignSaving} style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 8, padding: "8px 12px", color: "#475569", cursor: assignSaving ? "not-allowed" : "pointer", fontFamily: "inherit", fontWeight: 700 }}>
                Cancelar
              </button>
              <button type="button" onClick={() => assignDirectly(assigningWorkoutRow)} disabled={assignSaving || assignVdotLoading} style={{ border: "none", background: assignSaving || assignVdotLoading ? "#cbd5e1" : "var(--pf-primary)", borderRadius: 8, padding: "8px 12px", color: "#fff", cursor: assignSaving || assignVdotLoading ? "not-allowed" : "pointer", fontFamily: "inherit", fontWeight: 800 }}>
                {assignSaving ? "Asignando…" : assignVdotLoading ? "Leyendo VDOT…" : "Asignar a seleccionados"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {assigningBatchRows ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 300, background: "rgba(15,23,42,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ ...S.card, width: "100%", maxWidth: 560, margin: 0, maxHeight: "90vh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <div style={{ fontSize: ".95em", fontWeight: 900, color: "#0f172a" }}>Asignar seleccionados</div>
              <button
                type="button"
                onClick={() => { setAssigningBatchRows(null); setBatchDatesById({}); setBatchTitlesById({}); }}
                disabled={assignSaving}
                style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 8, padding: "6px 10px", cursor: assignSaving ? "not-allowed" : "pointer", fontFamily: "inherit" }}
              >
                <Icon name="x" size={16} style={{ margin: "0 auto" }} />
              </button>
            </div>
            <div style={{ fontSize: ".78em", color: "#64748b", marginBottom: 10 }}>
              {assigningBatchRows.length} workout{assigningBatchRows.length === 1 ? "" : "s"} · mismos atletas, fecha y nombre por entreno
            </div>
            <div style={{ marginBottom: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" onClick={() => setAssignSelectedAthleteIds((athletes || []).map((a) => String(a.id)))} style={{ border: "1px solid #bfdbfe", background: "#eff6ff", color: "#1d4ed8", borderRadius: 8, padding: "6px 10px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: ".76em" }}>
                Seleccionar todos
              </button>
              <button type="button" onClick={() => setAssignSelectedAthleteIds([])} style={{ border: "1px solid #e2e8f0", background: "#fff", color: "#475569", borderRadius: 8, padding: "6px 10px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: ".76em" }}>
                Deseleccionar todos
              </button>
            </div>
            <AthleteGroupChips athletes={athletes} selectedIds={assignSelectedAthleteIds} onSelect={setAssignSelectedAthleteIds} />
            <div style={{ fontSize: ".72em", color: "#64748b", marginBottom: 6, lineHeight: 1.45 }}>
              Los ritmos de la biblioteca están escritos a VDOT {PLAN_CALIBRATION_VDOT}. Al asignar se recalculan al
              VDOT de cada atleta más un delta de progresión, que puedes ajustar. El delta vale para todo el lote.
            </div>
            <div style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: 10, maxHeight: 180, overflowY: "auto", marginBottom: 14 }}>
              {(athletes || []).map((a) => {
                const checked = assignSelectedAthleteIds.includes(String(a.id));
                const vdot = assignVdotFor(a);
                const targetVdot = assignTargetVdotFor(a);
                return (
                  <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 2px", fontSize: ".82em", color: "#0f172a" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", flex: 1, minWidth: 0 }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setAssignSelectedAthleteIds((prev) =>
                            prev.includes(String(a.id)) ? prev.filter((x) => x !== String(a.id)) : [...prev, String(a.id)],
                          )
                        }
                      />
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.name}</span>
                    </label>
                    {checked && assignVdotLoading ? (
                      <span style={{ fontSize: ".9em", color: "#94a3b8" }}>leyendo VDOT…</span>
                    ) : null}
                    {checked && !assignVdotLoading && vdot ? (
                      <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: ".9em", color: "#64748b", flexShrink: 0 }}>
                        <span>VDOT {vdot.toFixed(1)}</span>
                        <span>+</span>
                        <input
                          type="number"
                          step="0.5"
                          value={assignDeltaByAthlete[a.id] ?? String(progressionDelta(vdot) ?? 0)}
                          onChange={(e) => setAssignDeltaByAthlete((prev) => ({ ...prev, [a.id]: e.target.value }))}
                          title="Delta de progresión sobre su VDOT actual"
                          style={{ width: 52, border: "1px solid #e2e8f0", borderRadius: 6, padding: "3px 5px", fontFamily: "inherit", fontSize: "1em", textAlign: "center" }}
                        />
                        <span>
                          → <b style={{ color: "#b45309" }}>{targetVdot != null ? targetVdot.toFixed(1) : "—"}</b>
                        </span>
                      </span>
                    ) : null}
                    {checked && !assignVdotLoading && !vdot ? (
                      <span style={{ fontSize: ".9em", color: "#b45309", flexShrink: 0 }}>sin VDOT · ritmos del plan</span>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <div style={{ fontSize: ".72em", color: "#64748b", marginBottom: 6 }}>Nombre y fecha de cada workout</div>
            <div style={{ fontSize: ".68em", color: "#94a3b8", marginBottom: 8, lineHeight: 1.4 }}>
              Estos nombres son los que verán los atletas seleccionados (y en el reloj). La biblioteca no cambia.
            </div>
            <div style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: 10, marginBottom: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              {assigningBatchRows.map((row) => {
                const wt = WORKOUT_TYPES.find((t) => t.id === row.type) || WORKOUT_TYPES[0];
                return (
                  <div key={row.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ fontSize: ".7em", color: "#64748b" }}>{wt.label} · {row.total_km || 0} km</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <input
                        type="text"
                        value={batchTitlesById[String(row.id)] ?? ""}
                        onChange={(e) => setBatchTitlesById((prev) => ({ ...prev, [String(row.id)]: e.target.value }))}
                        placeholder={row.title || "Entreno"}
                        disabled={assignSaving}
                        aria-label={`Nombre del workout ${row.title || row.id}`}
                        style={{ flex: "1 1 180px", minWidth: 0, border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 10px", fontFamily: "inherit", fontSize: ".84em", color: "#0f172a", boxSizing: "border-box" }}
                      />
                      <input
                        type="date"
                        value={batchDatesById[String(row.id)] || ""}
                        onChange={(e) => setBatchDatesById((prev) => ({ ...prev, [String(row.id)]: e.target.value }))}
                        disabled={assignSaving}
                        style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "8px 10px", fontFamily: "inherit", fontSize: ".82em" }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                onClick={() => { setAssigningBatchRows(null); setBatchDatesById({}); setBatchTitlesById({}); }}
                disabled={assignSaving}
                style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 8, padding: "8px 12px", color: "#475569", cursor: assignSaving ? "not-allowed" : "pointer", fontFamily: "inherit", fontWeight: 700 }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={assignLibraryBatch}
                disabled={assignSaving || assignVdotLoading}
                style={{ border: "none", background: assignSaving || assignVdotLoading ? "#cbd5e1" : "var(--pf-primary)", borderRadius: 8, padding: "8px 12px", color: "#fff", cursor: assignSaving || assignVdotLoading ? "not-allowed" : "pointer", fontFamily: "inherit", fontWeight: 800 }}
              >
                {assignSaving ? "Asignando…" : assignVdotLoading ? "Leyendo VDOT…" : "Asignar a seleccionados"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {libraryMultiSelect && activeTab === "mine" && !assigningBatchRows ? (
        <div style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 280, background: "#fff", borderTop: "1px solid #e2e8f0", boxShadow: "0 -8px 24px rgba(15,23,42,.08)", padding: "12px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <div style={{ fontSize: ".86em", fontWeight: 800, color: "#0f172a" }}>
            {librarySelectedIds.length} seleccionado{librarySelectedIds.length === 1 ? "" : "s"}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={exitLibraryMultiSelect}
              style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 8, padding: "8px 12px", color: "#475569", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: ".82em" }}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={openMoveToFolder}
              disabled={librarySelectedIds.length === 0}
              style={{ border: "1px solid #c7d2fe", background: librarySelectedIds.length === 0 ? "#f8fafc" : "#eef2ff", color: librarySelectedIds.length === 0 ? "#94a3b8" : "#4338ca", borderRadius: 8, padding: "8px 12px", fontWeight: 800, cursor: librarySelectedIds.length === 0 ? "not-allowed" : "pointer", fontFamily: "inherit", fontSize: ".82em" }}
            >
              Mover a carpeta
            </button>
            <button
              type="button"
              onClick={openLibraryBatchAssign}
              disabled={librarySelectedIds.length === 0}
              style={{ border: "none", background: librarySelectedIds.length === 0 ? "#cbd5e1" : "var(--pf-primary)", borderRadius: 8, padding: "8px 12px", color: "#fff", fontWeight: 800, cursor: librarySelectedIds.length === 0 ? "not-allowed" : "pointer", fontFamily: "inherit", fontSize: ".82em" }}
            >
              Asignar seleccionados
            </button>
          </div>
        </div>
      ) : null}
      {moveModalOpen && activeTab === "mine" ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 290, background: "rgba(15,23,42,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ ...S.card, width: "100%", maxWidth: 420, margin: 0 }}>
            <div style={{ fontWeight: 900, marginBottom: 10 }}>Mover a carpeta</div>
            <div style={{ fontSize: ".78em", color: "#64748b", marginBottom: 10 }}>Los workouts no se borran. Elige destino o déjalos sin carpeta.</div>
            <LibraryFolderSelect
              folders={ownFolders}
              value={moveFolderId}
              onChange={setMoveFolderId}
              noneLabel="Sin carpeta"
              style={{ width: "100%", boxSizing: "border-box", marginBottom: 14 }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" onClick={() => setMoveModalOpen(false)} style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 8, padding: "8px 12px", cursor: "pointer", fontFamily: "inherit", fontWeight: 700 }}>
                Cancelar
              </button>
              <button type="button" onClick={confirmMoveToFolder} disabled={movingToFolder} style={{ border: "none", background: movingToFolder ? "#cbd5e1" : "var(--pf-navy)", color: "#fff", borderRadius: 8, padding: "8px 12px", fontWeight: 800, cursor: movingToFolder ? "not-allowed" : "pointer", fontFamily: "inherit" }}>
                {movingToFolder ? "Moviendo…" : "Mover"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {fitDrafts.length ? (
        <div style={{ position: "fixed", inset: 0, zIndex: 301, background: "rgba(15,23,42,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div style={{ ...S.card, width: "100%", maxWidth: 760, margin: 0, maxHeight: "90vh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <div style={{ fontWeight: 900, fontSize: ".96em", color: "#0f172a" }}>Vista previa de workouts (.fit / .json)</div>
              <button
                type="button"
                onClick={() => setFitDrafts([])}
                disabled={fitImportSaving}
                style={{ border: "1px solid #e2e8f0", background: "#fff", borderRadius: 8, padding: "6px 10px", cursor: fitImportSaving ? "not-allowed" : "pointer", fontFamily: "inherit" }}
              >
                <Icon name="x" size={16} style={{ margin: "0 auto" }} />
              </button>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
              <div style={{ fontSize: ".75em", fontWeight: 700, color: "#64748b" }}>Carpeta destino</div>
              <LibraryFolderSelect folders={ownFolders} value={fitFolderId} onChange={setFitFolderId} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {fitDrafts.map((w, idx) => (
                <div key={w.id} style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: 12, background: "#fff" }}>
                  <div style={{ fontSize: ".72em", color: "#64748b", marginBottom: 8 }}>
                    Archivo: {w.sourceFileName || "—"} · Deporte: {w.sport || "running"} · FC prom: {w.avg_hr ?? "—"} lpm
                  </div>
                  <div style={{ display: "grid", gap: 8, gridTemplateColumns: "minmax(0,1.4fr) 130px 110px 110px" }}>
                    <input
                      value={w.title}
                      onChange={(e) => updateFitDraft(w.id, { title: e.target.value })}
                      placeholder={`Workout ${idx + 1}`}
                      style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 10px", fontFamily: "inherit", fontSize: ".82em" }}
                    />
                    <select
                      value={w.type}
                      onChange={(e) => updateFitDraft(w.id, { type: e.target.value })}
                      style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 10px", fontFamily: "inherit", fontSize: ".82em" }}
                    >
                      {WORKOUT_TYPES.filter((t) => ["easy", "tempo", "interval", "long", "recovery"].includes(t.id)).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.id}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0"
                      value={w.duration_min}
                      onChange={(e) => updateFitDraft(w.id, { duration_min: e.target.value })}
                      placeholder="min"
                      style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 10px", fontFamily: "inherit", fontSize: ".82em" }}
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={w.distance_km}
                      onChange={(e) => updateFitDraft(w.id, { distance_km: e.target.value, total_km: e.target.value })}
                      placeholder="km"
                      style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 10px", fontFamily: "inherit", fontSize: ".82em" }}
                    />
                  </div>
                  <div style={{ marginTop: 10 }}>
                    <div style={{ fontSize: ".72em", fontWeight: 800, color: "#475569", marginBottom: 6 }}>Descripción</div>
                    <textarea
                      value={w.description || ""}
                      onChange={(e) => updateFitDraft(w.id, { description: e.target.value })}
                      rows={4}
                      style={{ width: "100%", boxSizing: "border-box", border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 10px", fontFamily: "inherit", fontSize: ".8em", resize: "vertical" }}
                    />
                  </div>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 8, fontSize: ".76em", color: "#475569", cursor: "pointer", fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={
                        w.is_fitness_test === true
                        || (w.is_fitness_test == null && isTestWorkoutTitle(w.title))
                      }
                      onChange={(e) => updateFitDraft(w.id, { is_fitness_test: e.target.checked })}
                    />
                    TEST de esfuerzo (sin objetivo de tiempo)
                  </label>
                  <div style={{ marginTop: 10 }}>
                    <div style={{ fontSize: ".72em", fontWeight: 800, color: "#475569", marginBottom: 6 }}>ESTRUCTURA</div>
                    <div style={{ overflowX: "auto", border: "1px solid #e2e8f0", borderRadius: 8 }}>
                      <table style={{ width: "100%", minWidth: 720, borderCollapse: "collapse", fontSize: ".74em" }}>
                        <thead>
                          <tr style={{ background: "#f8fafc" }}>
                            <th style={{ padding: "8px 6px", textAlign: "left", borderBottom: "1px solid #e2e8f0", width: 36 }}>#</th>
                            <th style={{ padding: "8px 6px", textAlign: "left", borderBottom: "1px solid #e2e8f0", minWidth: 120 }}>Tipo</th>
                            <th style={{ padding: "8px 6px", textAlign: "left", borderBottom: "1px solid #e2e8f0", minWidth: 88 }}>Duración (min)</th>
                            <th style={{ padding: "8px 6px", textAlign: "left", borderBottom: "1px solid #e2e8f0", minWidth: 88 }}>Distancia (km)</th>
                            <th style={{ padding: "8px 6px", textAlign: "left", borderBottom: "1px solid #e2e8f0", minWidth: 100 }}>Ritmo</th>
                            <th style={{ padding: "8px 6px", textAlign: "left", borderBottom: "1px solid #e2e8f0", minWidth: 100 }}>FC objetivo</th>
                            <th style={{ padding: "8px 6px", textAlign: "left", borderBottom: "1px solid #e2e8f0", minWidth: 120 }}>Descripción</th>
                            <th style={{ padding: "8px 6px", textAlign: "center", borderBottom: "1px solid #e2e8f0", width: 52 }} />
                          </tr>
                        </thead>
                        <tbody>
                          {(Array.isArray(w.structure) ? w.structure : []).map((st, si) => (
                            <tr key={st.__key || `${w.id}-st-${si}`}>
                              <td style={{ padding: "6px", borderBottom: "1px solid #f1f5f9", color: "#64748b", fontWeight: 700 }}>{si + 1}</td>
                              <td style={{ padding: "6px", borderBottom: "1px solid #f1f5f9" }}>
                                <select
                                  value={FIT_IMPORT_STEP_TYPES.includes(String(st.block_type)) ? st.block_type : "Rodaje"}
                                  onChange={(e) => updateFitDraftStep(w.id, si, { block_type: e.target.value })}
                                  disabled={fitImportSaving}
                                  style={{ width: "100%", maxWidth: 130, border: "1px solid #e2e8f0", borderRadius: 6, padding: "6px 4px", fontFamily: "inherit", fontSize: ".9em" }}
                                >
                                  {FIT_IMPORT_STEP_TYPES.map((bt) => (
                                    <option key={bt} value={bt}>
                                      {bt}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td style={{ padding: "6px", borderBottom: "1px solid #f1f5f9" }}>
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  value={st.duration_min}
                                  onChange={(e) => updateFitDraftStep(w.id, si, { duration_min: e.target.value })}
                                  disabled={fitImportSaving}
                                  style={{ width: "100%", maxWidth: 88, border: "1px solid #e2e8f0", borderRadius: 6, padding: "6px 4px", fontFamily: "inherit" }}
                                />
                              </td>
                              <td style={{ padding: "6px", borderBottom: "1px solid #f1f5f9" }}>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.1"
                                  value={st.distance_km}
                                  onChange={(e) => updateFitDraftStep(w.id, si, { distance_km: e.target.value })}
                                  disabled={fitImportSaving}
                                  style={{ width: "100%", maxWidth: 88, border: "1px solid #e2e8f0", borderRadius: 6, padding: "6px 4px", fontFamily: "inherit" }}
                                />
                              </td>
                              <td style={{ padding: "6px", borderBottom: "1px solid #f1f5f9" }}>
                                <input
                                  type="text"
                                  value={st.target_pace}
                                  onChange={(e) => updateFitDraftStep(w.id, si, { target_pace: e.target.value })}
                                  placeholder="4:30/km"
                                  disabled={fitImportSaving}
                                  style={{ width: "100%", minWidth: 90, border: "1px solid #e2e8f0", borderRadius: 6, padding: "6px 4px", fontFamily: "inherit" }}
                                />
                              </td>
                              <td style={{ padding: "6px", borderBottom: "1px solid #f1f5f9" }}>
                                <input
                                  type="text"
                                  value={st.target_hr}
                                  onChange={(e) => updateFitDraftStep(w.id, si, { target_hr: e.target.value })}
                                  placeholder="140-160"
                                  disabled={fitImportSaving}
                                  style={{ width: "100%", minWidth: 90, border: "1px solid #e2e8f0", borderRadius: 6, padding: "6px 4px", fontFamily: "inherit" }}
                                />
                              </td>
                              <td style={{ padding: "6px", borderBottom: "1px solid #f1f5f9" }}>
                                <input
                                  type="text"
                                  value={st.description}
                                  onChange={(e) => updateFitDraftStep(w.id, si, { description: e.target.value })}
                                  disabled={fitImportSaving}
                                  style={{ width: "100%", minWidth: 100, border: "1px solid #e2e8f0", borderRadius: 6, padding: "6px 4px", fontFamily: "inherit" }}
                                />
                              </td>
                              <td style={{ padding: "6px", borderBottom: "1px solid #f1f5f9", textAlign: "center" }}>
                                <button
                                  type="button"
                                  onClick={() => removeFitDraftStep(w.id, si)}
                                  disabled={fitImportSaving}
                                  title="Eliminar paso"
                                  style={{
                                    border: "1px solid #fecaca",
                                    background: "#fff",
                                    borderRadius: 6,
                                    padding: "4px 8px",
                                    cursor: fitImportSaving ? "not-allowed" : "pointer",
                                    fontFamily: "inherit",
                                    fontSize: ".9em",
                                  }}
                                >
                                  <Icon name="trash" size={16} style={{ margin: "0 auto" }} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <button
                      type="button"
                      onClick={() => addFitDraftStep(w.id)}
                      disabled={fitImportSaving}
                      style={{
                        marginTop: 8,
                        border: "1px solid #bae6fd",
                        background: "#f0f9ff",
                        color: "#0369a1",
                        borderRadius: 8,
                        padding: "6px 12px",
                        fontWeight: 800,
                        fontSize: ".78em",
                        cursor: fitImportSaving ? "not-allowed" : "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      + Agregar paso
                    </button>
                    {!(Array.isArray(w.structure) && w.structure.length) ? (
                      <div style={{ fontSize: ".76em", color: "#94a3b8", marginTop: 6 }}>Sin pasos aún; puedes agregar filas manualmente.</div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 14, gap: 10, flexWrap: "wrap" }}>
              <div style={{ fontSize: ".75em", color: "#64748b" }}>Revisa y pulsa importar; te quedas en Biblioteca.</div>
              <button
                type="button"
                onClick={importAllFitDrafts}
                disabled={fitImportSaving}
                style={{
                  border: "none",
                  borderRadius: 8,
                  padding: "9px 14px",
                  background: fitImportSaving ? "#cbd5e1" : "var(--pf-success)",
                  color: "#fff",
                  fontWeight: 900,
                  cursor: fitImportSaving ? "not-allowed" : "pointer",
                  fontFamily: "inherit",
                  fontSize: ".8em",
                }}
              >
                {fitImportSaving ? "Importando…" : "Importar todos"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default WorkoutLibrary;
