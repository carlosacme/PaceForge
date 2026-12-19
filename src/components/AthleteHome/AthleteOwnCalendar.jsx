import React, { lazy, Suspense, useState, useEffect, useMemo, useRef } from "react";
import Icon from "../shared/Icon";
const PhoneCalendarModal = lazy(() => import("../shared/PhoneCalendarModal"));
import ShareWorkoutModal from "../shared/ShareWorkoutModal";
import { guidedStepsFromWorkout } from "../../lib/exercises/routines";
import { doneActions } from "../../lib/doneActions";
import WorkoutDetailSheet from "../shared/WorkoutDetailSheet";
import AthleteWeekView from "./AthleteWeekView";
import { mondayOf } from "../../lib/calendarDates";
import WorkoutRegistroModal from "../Athletes/WorkoutRegistroModal";
import { useWorkoutRegistro } from "../Athletes/useWorkoutRegistro";
import {
  calendarCellToIsoYmd,
  formatLocalYMD,
  getMonthGrid,
  cellIsInViewMonth,
  DAYS,
  WORKOUT_TYPES,
  normalizeScheduledDateYmd,
} from "../shared/appShared";

/**
 * Calendario del atleta: grid mensual + menú (z 10002).
 * Sin DnD, sin editar, sin chips de carrera. DAYS de appShared (sin acentos).
 * No reusar Athletes/AthleteCalendarSection.
 * toggleDone / RPE viven en el padre (onToggleDone).
 */
export default function AthleteOwnCalendar({
  onStartGuided = null,
  cardStyle,
  workouts,
  loading,
  evaluations,
  onToggleDone,
  onRateWorkout = null,
  onLogWithoutWatch = null,
  onOpenNot100,
  onOpenBriefing,
  emptyHint = null,
  watchConnected = null,
  onSyncWatch = null,
  syncingWatch = false,
  athleteName = "",
  athleteId = null,
}) {
  const [shareWorkout, setShareWorkout] = useState(null);
  const [phoneCalOpen, setPhoneCalOpen] = useState(false);
  const [calendarViewMonth, setCalendarViewMonth] = useState(() => {
    const n = new Date();
    return { y: n.getFullYear(), m: n.getMonth() };
  });
  // Vista semana por defecto en pantallas estrechas: el mes solo cabe 2
  // títulos recortados por día. La elección se recuerda en este navegador.
  const [calView, setCalView] = useState(() => {
    try {
      const saved = localStorage.getItem("raf_athlete_cal_view");
      if (saved === "week" || saved === "month") return saved;
    } catch { /* storage no disponible */ }
    return typeof window !== "undefined" && window.innerWidth < 720 ? "week" : "month";
  });
  const chooseCalView = (v) => {
    setCalView(v);
    try { localStorage.setItem("raf_athlete_cal_view", v); } catch { /* ignore */ }
  };
  const [weekStart, setWeekStart] = useState(() => mondayOf(new Date()));
  const shiftWeek = (n) => setWeekStart((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * n));
  const [athleteCalendarCtxMenu, setAthleteCalendarCtxMenu] = useState(null);
  const [detailWorkoutId, setDetailWorkoutId] = useState(null);
  const athleteCalendarCtxMenuRef = useRef(null);

  const workoutsByDate = useMemo(() => {
    const m = {};
    for (const w of workouts || []) {
      const k = normalizeScheduledDateYmd(w.scheduled_date);
      if (!k) continue;
      if (!m[k]) m[k] = [];
      m[k].push(w);
    }
    return m;
  }, [workouts]);

  const calendarCells = useMemo(
    () => getMonthGrid(calendarViewMonth.y, calendarViewMonth.m),
    [calendarViewMonth.y, calendarViewMonth.m],
  );
  const todayYmd = formatLocalYMD(new Date());
  const calendarMonthLabel = useMemo(
    () => new Date(calendarViewMonth.y, calendarViewMonth.m, 1).toLocaleDateString("es-CO", { month: "long", year: "numeric" }),
    [calendarViewMonth.y, calendarViewMonth.m],
  );

  const closeAthleteCalendarCtxMenu = () => setAthleteCalendarCtxMenu(null);
  const ctxMenuWorkoutId = athleteCalendarCtxMenu?.workoutId ?? null;
  const ctxMenuAthleteWorkout = useMemo(
    () => (ctxMenuWorkoutId ? (workouts || []).find((x) => String(x.id) === String(ctxMenuWorkoutId)) || null : null),
    [workouts, ctxMenuWorkoutId],
  );
  const detailSheetWorkout = useMemo(
    () => (detailWorkoutId ? (workouts || []).find((x) => String(x.id) === String(detailWorkoutId)) || null : null),
    [workouts, detailWorkoutId],
  );

  const athleteLatestVdot = useMemo(() => {
    const rows = evaluations || [];
    if (!rows.length) return 42.5;
    const last = rows[rows.length - 1];
    const v = Number(last?.vdot);
    return Number.isFinite(v) && v > 0 ? v : 42.5;
  }, [evaluations]);

  const {
    registroModal,
    setRegistroModal,
    registroLapsLoading,
    registroBlocks,
    registroComparison,
  } = useWorkoutRegistro({
    athleteVdot: athleteLatestVdot,
  });

  const closeWorkoutDetailSheet = () => {
    setDetailWorkoutId(null);
  };

  const openAthleteWorkoutRegistro = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const w = ctxMenuAthleteWorkout;
    closeAthleteCalendarCtxMenu();
    if (!w?.done) return;
    setRegistroModal(w);
  };

  const openAthleteWorkoutMenu = (e, w) => {
    e.preventDefault();
    e.stopPropagation();
    const pad = 8; const mw = 280; const mh = w.done ? 240 : 200;
    const vw = typeof window !== "undefined" ? window.innerWidth : 800;
    const vh = typeof window !== "undefined" ? window.innerHeight : 600;
    const x = Math.max(pad, Math.min(e.clientX, vw - mw - pad));
    const y = Math.max(pad, Math.min(e.clientY, vh - mh - pad));
    setAthleteCalendarCtxMenu({ x, y, workoutId: w.id, view: "actions" });
  };

  const openAthleteWorkoutDetail = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const w = ctxMenuAthleteWorkout;
    closeAthleteCalendarCtxMenu();
    if (!w) return;
    setDetailWorkoutId(w.id);
  };

  const ctxMenuListenerKey = athleteCalendarCtxMenu
    ? `${athleteCalendarCtxMenu.workoutId}:${athleteCalendarCtxMenu.x}:${athleteCalendarCtxMenu.y}`
    : "";
  useEffect(() => {
    if (!ctxMenuListenerKey) return;
    const onDown = (ev) => {
      if (athleteCalendarCtxMenuRef.current?.contains(ev.target)) return;
      closeAthleteCalendarCtxMenu();
    };
    const t = setTimeout(() => document.addEventListener("mousedown", onDown), 0);
    return () => { clearTimeout(t); document.removeEventListener("mousedown", onDown); };
  }, [ctxMenuListenerKey]);

  return (
    <>
      <div style={{ ...cardStyle, marginBottom: 14, maxWidth: "100%", minWidth: 0, overflow: "hidden" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 10 }}>
          <div style={{ fontSize: ".65em", letterSpacing: ".15em", color: "#334155", textTransform: "uppercase" }}>CALENDARIO{calView === "month" ? ` · ${calendarMonthLabel}` : ""}</div>
          <div role="group" aria-label="Vista del calendario" style={{ display: "flex", background: "#eef2f7", borderRadius: 10, padding: 3 }}>
            {[{ id: "week", label: "Semana" }, { id: "month", label: "Mes" }].map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={calView === t.id}
                onClick={() => chooseCalView(t.id)}
                style={{ minHeight: 34, padding: "0 12px", border: "none", borderRadius: 8, background: calView === t.id ? "#fff" : "transparent", boxShadow: calView === t.id ? "0 1px 2px rgba(15,23,42,.08)" : "none", fontFamily: "inherit", fontWeight: 800, fontSize: ".74em", color: calView === t.id ? "#0f172a" : "#475569", cursor: "pointer" }}
              >
                {t.label}
              </button>
            ))}
          </div>
          {watchConnected === true && onSyncWatch ? (
            <button
              type="button"
              onClick={onSyncWatch}
              disabled={syncingWatch}
              title="Trae de intervals.icu las actividades de los últimos 3 días"
              style={{ minHeight: 34, padding: "0 12px", borderRadius: 8, border: "1px solid #bbf7d0", background: "#f0fdf4", color: "#166534", fontFamily: "inherit", fontWeight: 800, fontSize: ".72em", cursor: syncingWatch ? "wait" : "pointer", whiteSpace: "nowrap" }}
            >
              {syncingWatch ? "Sincronizando…" : "⟳ Sincronizar reloj"}
            </button>
          ) : null}
          {athleteId ? (
            <button
              type="button"
              onClick={() => setPhoneCalOpen(true)}
              title="Ver tus entrenos en el calendario de tu celular"
              style={{ minHeight: 34, padding: "0 12px", borderRadius: 8, border: "1px solid #e2e8f0", background: "#fff", color: "#0f172a", fontFamily: "inherit", fontWeight: 800, fontSize: ".72em", cursor: "pointer", whiteSpace: "nowrap" }}
            >
              📅 En mi celular
            </button>
          ) : null}
          {phoneCalOpen ? (
            <Suspense fallback={null}>
              <PhoneCalendarModal athleteId={athleteId} onClose={() => setPhoneCalOpen(false)} />
            </Suspense>
          ) : null}
          <div style={{ display: calView === "month" ? "flex" : "none", gap: 8, alignItems: "center" }}>
            <button type="button" onClick={() => setCalendarViewMonth(({ y, m }) => (m === 0 ? { y: y - 1, m: 11 } : { y, m: m - 1 }))} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "6px 10px", color: "#0f172a", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: ".78em" }}>←</button>
            <button type="button" onClick={() => setCalendarViewMonth(({ y, m }) => (m === 11 ? { y: y + 1, m: 0 } : { y, m: m + 1 }))} style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "6px 10px", color: "#0f172a", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: ".78em" }}>→</button>
          </div>
        </div>
        {emptyHint && !(workouts || []).length ? (
          <div style={{ fontSize: ".8em", color: "#475569", lineHeight: 1.45, marginBottom: 10, padding: "10px 12px", borderRadius: 8, background: "rgba(255,138,61,.08)", border: "1px solid rgba(255,138,61,.25)" }}>
            {emptyHint}
          </div>
        ) : null}
        {loading ? (
          <div style={{ color: "#64748b", fontSize: ".85em", padding: "20px 0" }}>Cargando...</div>
        ) : calView === "week" ? (
          <AthleteWeekView
            weekStart={weekStart}
            workoutsByDate={workoutsByDate}
            onOpenWorkout={openAthleteWorkoutMenu}
            onPrev={() => shiftWeek(-1)}
            onNext={() => shiftWeek(1)}
            onToday={() => setWeekStart(mondayOf(new Date()))}
            watchConnected={watchConnected}
          />
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 4, width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box" }}>
            {DAYS.map((d) => <div key={d} style={{ fontSize: ".65em", textAlign: "center", color: "#334155", padding: "4px 0" }}>{d}</div>)}
            {calendarCells.map((cellDate, i) => {
              const ymd = calendarCellToIsoYmd(cellDate);
              const dayWorkouts = workoutsByDate[ymd] || [];
              const inViewMonth = cellIsInViewMonth(cellDate, calendarViewMonth.y, calendarViewMonth.m);
              const hasDoneWorkout = dayWorkouts.some((w) => w.done);
              const isToday = ymd === todayYmd;
              const cellBackground = hasDoneWorkout
                ? "rgba(34,197,94,.08)"
                : isToday
                  ? "rgba(255,138,61,.08)"
                  : "#fff";
              return (
                <div key={i} style={{ minHeight: 72, minWidth: 0, maxWidth: "100%", boxSizing: "border-box", overflow: "hidden", border: "1px solid #e2e8f0", borderRadius: 6, padding: "3px 2px", opacity: inViewMonth ? 1 : 0.42, background: cellBackground, boxShadow: isToday ? "inset 0 0 0 2px #ff8a3d" : undefined, display: "flex", flexDirection: "column", gap: 2 }}>
                  <div style={{ fontSize: ".62em", color: isToday ? "#e86f28" : inViewMonth ? "#475569" : "#94a3b8", textAlign: "center", fontWeight: isToday ? 800 : 600 }}>{cellDate.getDate()}</div>
                  {dayWorkouts.slice(0, 2).map((w) => {
                    const wt = WORKOUT_TYPES.find((t) => t.id === w.type) || WORKOUT_TYPES[0];
                    const kmNum = Number(w.total_km);
                    const kmLabel = Number.isFinite(kmNum) && kmNum > 0
                      ? `${Number.isInteger(kmNum) ? kmNum : kmNum.toFixed(1)} km`
                      : "";
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={(e) => openAthleteWorkoutMenu(e, w)}
                        title={`${w.title || "Entreno"}${kmLabel ? ` · ${kmLabel}` : ""}${w.done ? " · Hecho" : " · Pendiente"}`}
                        style={{
                          width: "100%",
                          minWidth: 0,
                          maxWidth: "100%",
                          boxSizing: "border-box",
                          border: `1px solid ${w.done ? "rgba(34,197,94,.4)" : "#e2e8f0"}`,
                          borderRadius: 5,
                          padding: "3px 4px",
                          background: w.done ? "rgba(34,197,94,.14)" : "#f8fafc",
                          cursor: "pointer",
                          fontFamily: "inherit",
                          textAlign: "left",
                          position: "relative",
                          zIndex: 1,
                          overflow: "hidden",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
                          <span
                            aria-hidden="true"
                            style={{
                              flexShrink: 0,
                              width: 7,
                              height: 7,
                              borderRadius: "50%",
                              background: w.done ? "#22c55e" : (wt?.color || "#94a3b8"),
                            }}
                          />
                          <span style={{ flex: "1 1 auto", minWidth: 0, fontSize: ".62em", lineHeight: 1.15, color: "#334155", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {w.title}
                          </span>
                          {w.done ? <span style={{ flexShrink: 0, fontSize: ".55em", color: "#16a34a", fontWeight: 800 }}>✓</span> : null}
                        </div>
                        {kmLabel ? (
                          <div style={{ fontSize: ".5em", color: "#64748b", fontWeight: 600, marginTop: 1, paddingLeft: 11, lineHeight: 1.1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {kmLabel}
                          </div>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {athleteCalendarCtxMenu && ctxMenuAthleteWorkout ? (
        <div
          ref={athleteCalendarCtxMenuRef}
          style={{
            position: "fixed",
            left: athleteCalendarCtxMenu.x,
            top: athleteCalendarCtxMenu.y,
            zIndex: 10002,
            minWidth: 240,
            maxWidth: "min(92vw, 340px)",
            background: "#ffffff",
            borderRadius: 10,
            boxShadow: "0 10px 40px rgba(15,23,42,.2)",
            border: "1px solid #e2e8f0",
            padding: 6,
          }}
        >
          {(() => {
            const acts = doneActions({ watchConnected, workout: ctxMenuAthleteWorkout, todayYmd: formatLocalYMD(new Date()) });
            const itemStyle = { display: "block", width: "100%", textAlign: "left", background: "transparent", border: "none", borderRadius: 8, padding: "10px 12px", color: "#0f172a", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", fontSize: ".86em" };
            const run = (fn) => (e) => { e.stopPropagation(); const row = ctxMenuAthleteWorkout; closeAthleteCalendarCtxMenu(); fn(row); };
            return (
              <>
                {onStartGuided && !ctxMenuAthleteWorkout.done && guidedStepsFromWorkout(ctxMenuAthleteWorkout) ? (
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={run((row) => onStartGuided(row))} style={{ ...itemStyle, color: "#15803d" }}>
                    ▶ Empezar rutina guiada
                  </button>
                ) : null}
                {acts.markDone || acts.unmark ? (
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={run((row) => void onToggleDone(row))} style={itemStyle}>
                    {ctxMenuAthleteWorkout.done ? "✓ Marcar pendiente" : "✓ Marcar hecho"}
                  </button>
                ) : null}
                {acts.sync && onSyncWatch ? (
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={run(() => void onSyncWatch())} disabled={syncingWatch} style={itemStyle}>
                    ⌚ {syncingWatch ? "Sincronizando…" : "Sincronizar reloj"}
                    <div style={{ fontSize: ".82em", fontWeight: 500, color: "#64748b", marginTop: 2 }}>Se marca hecho solo cuando llega la actividad</div>
                  </button>
                ) : null}
                {acts.rate && onRateWorkout ? (
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={run((row) => onRateWorkout(row))} style={itemStyle}>
                    😊 ¿Cómo te sentiste?
                  </button>
                ) : null}
                {acts.manualLog && onLogWithoutWatch ? (
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={run((row) => onLogWithoutWatch(row))} style={{ ...itemStyle, color: "#64748b" }}>
                    ✍️ Registrar sin reloj
                  </button>
                ) : null}
              </>
            );
          })()}
          {!ctxMenuAthleteWorkout.done && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => { e.stopPropagation(); onOpenNot100(ctxMenuAthleteWorkout); closeAthleteCalendarCtxMenu(); }}
              style={{ display: "block", width: "100%", textAlign: "left", background: "transparent", border: "none", borderRadius: 8, padding: "10px 12px", color: "#ff8a3d", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", fontSize: ".82em" }}
            >
              😓 No estoy al 100%
            </button>
          )}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={openAthleteWorkoutDetail}
            style={{ display: "block", width: "100%", textAlign: "left", background: "transparent", border: "none", borderRadius: 8, padding: "10px 12px", color: "#0d1f38", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", fontSize: ".82em" }}
          >
            📋 Ver detalle
          </button>
          {ctxMenuAthleteWorkout.done ? (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={openAthleteWorkoutRegistro}
              style={{ display: "block", width: "100%", textAlign: "left", background: "transparent", border: "none", borderRadius: 8, padding: "10px 12px", color: "#0d1f38", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", fontSize: ".82em" }}
            >
              📊 Ver registro
            </button>
          ) : null}
          {ctxMenuAthleteWorkout.done ? (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => { e.stopPropagation(); const row = ctxMenuAthleteWorkout; closeAthleteCalendarCtxMenu(); setShareWorkout(row); }}
              style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left", background: "transparent", border: "none", borderRadius: 8, padding: "10px 12px", color: "#ea580c", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: ".86em" }}
            >
              <Icon name="upload" size={16} /> Compartir entreno
            </button>
          ) : null}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => { e.stopPropagation(); onOpenBriefing(ctxMenuAthleteWorkout); closeAthleteCalendarCtxMenu(); }}
            style={{ display: "block", width: "100%", textAlign: "left", background: "transparent", border: "none", borderRadius: 8, padding: "10px 12px", color: "#6366f1", fontWeight: 600, cursor: "pointer", fontFamily: "inherit", fontSize: ".82em" }}
          >
            ⚡ Briefing IA
          </button>
        </div>
      ) : null}

      <WorkoutDetailSheet
        watchConnected={watchConnected}
        workout={detailSheetWorkout}
        vdot={athleteLatestVdot}
        onClose={closeWorkoutDetailSheet}
        canEditPlan={false}
        stripDescriptionPaces
      />
      {shareWorkout ? (
        <ShareWorkoutModal workout={shareWorkout} vdot={athleteLatestVdot} athleteName={athleteName} onClose={() => setShareWorkout(null)} />
      ) : null}
      <WorkoutRegistroModal
        workout={registroModal}
        athleteVdot={athleteLatestVdot}
        registroLapsLoading={registroLapsLoading}
        registroBlocks={registroBlocks}
        registroComparison={registroComparison}
        onClose={() => setRegistroModal(null)}
        athleteName={athleteName}
      />
    </>
  );
}
