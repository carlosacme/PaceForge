import React, { useMemo } from "react";
import { formatLocalYMD, WORKOUT_TYPES } from "../shared/appShared";
import WatchStatusBadge from "../shared/WatchStatusBadge";
import { watchSyncStatus } from "../../lib/watchSync";
import { workoutExecutedKm } from "../../../lib/executedSummaries.js";

const DAY_LABELS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const TYPE_TONE = {
  easy: { bg: "#ccfbf1", fg: "#115e59", bar: "#5eead4" },
  recovery: { bg: "#ccfbf1", fg: "#115e59", bar: "#5eead4" },
  long: { bg: "#e0e7ff", fg: "#3730a3", bar: "#a5b4fc" },
  tempo: { bg: "#fef3c7", fg: "#854d0e", bar: "#fcd34d" },
  interval: { bg: "#ffedd5", fg: "#9a3412", bar: "#fb923c" },
  race: { bg: "#fee2e2", fg: "#991b1b", bar: "#f87171" },
};
const toneOf = (w) => TYPE_TONE[w?.type] || { bg: "#f1f5f9", fg: "#334155", bar: "#cbd5e1" };

// Hecho: km reales (reloj o registro manual); pendiente: km del plan.
const kmOf = (w) => {
  const real = w?.done ? Number(workoutExecutedKm(w)) || 0 : 0;
  if (real > 0) return real;
  const n = Number(w?.total_km);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const fmtKm = (n) => (Number.isInteger(n) ? n : n.toFixed(1));

/**
 * Vista semana del calendario del atleta (por defecto en móvil): un día por
 * fila con el título completo, km y estado, más una barra de volumen diario.
 * Tocar un entreno abre el mismo menú que la vista mes (onOpenWorkout).
 */
export default function AthleteWeekView({ weekStart, workoutsByDate, onOpenWorkout, onPrev, onNext, onToday, watchConnected = null }) {
  const todayYmd = formatLocalYMD(new Date());
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i);
    const ymd = formatLocalYMD(d);
    const list = workoutsByDate[ymd] || [];
    return { d, ymd, list, km: list.reduce((a, w) => a + kmOf(w), 0) };
  }), [weekStart, workoutsByDate]);

  const maxKm = Math.max(...days.map((x) => x.km), 1);
  const planKm = days.reduce((a, x) => a + x.list.reduce((b, w) => b + (Number(w.total_km) > 0 ? Number(w.total_km) : 0), 0), 0);
  const doneKm = days.reduce((a, x) => a + x.list.filter((w) => w.done).reduce((b, w) => b + kmOf(w), 0), 0);
  const sessions = days.reduce((a, x) => a + x.list.length, 0);
  const doneSessions = days.reduce((a, x) => a + x.list.filter((w) => w.done).length, 0);
  const end = days[6].d;
  const rangeLabel = `${days[0].d.getDate()}${days[0].d.getMonth() !== end.getMonth() ? ` ${MONTHS[days[0].d.getMonth()]}` : ""} – ${end.getDate()} ${MONTHS[end.getMonth()]}`;
  const isCurrentWeek = days.some((x) => x.ymd === todayYmd);

  const navBtn = { width: 44, height: 44, borderRadius: 12, border: "1px solid #e2e8f0", background: "#fff", cursor: "pointer", fontFamily: "inherit", fontWeight: 800, color: "#334155", flexShrink: 0 };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <button type="button" aria-label="Semana anterior" onClick={onPrev} style={navBtn}>‹</button>
        <div style={{ textAlign: "center", minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: ".95em", color: "#0f172a" }}>{rangeLabel}</div>
          <div style={{ fontSize: ".74em", color: "#475569" }}>
            {sessions ? `${doneSessions}/${sessions} sesiones · ${fmtKm(Math.round(doneKm * 10) / 10)} de ${fmtKm(Math.round(planKm * 10) / 10)} km` : "Sin entrenos esta semana"}
          </div>
          {!isCurrentWeek && onToday ? (
            <button type="button" onClick={onToday} style={{ marginTop: 4, border: "none", background: "none", color: "#c2410c", fontWeight: 800, fontSize: ".74em", cursor: "pointer", fontFamily: "inherit", minHeight: 28 }}>
              Ir a hoy
            </button>
          ) : null}
        </div>
        <button type="button" aria-label="Semana siguiente" onClick={onNext} style={navBtn}>›</button>
      </div>

      <div role="img" aria-label="Kilómetros por día" style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 6, alignItems: "end", height: 52 }}>
        {days.map((x, i) => {
          const tone = x.list[0] ? toneOf(x.list[0]) : null;
          return (
            <div key={x.ymd} style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", gap: 4, height: "100%" }}>
              <div style={{ width: "100%", height: `${x.km ? Math.max(12, Math.round((x.km / maxKm) * 34)) : 4}px`, background: tone ? tone.bar : "#e2e8f0", borderRadius: 4, opacity: x.list.length && x.list.every((w) => w.done) ? 0.55 : 1 }} />
              <div style={{ fontSize: ".66em", fontWeight: 700, color: x.ymd === todayYmd ? "#c2410c" : "#475569" }}>{DAY_LABELS[i]}</div>
            </div>
          );
        })}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {days.map((x, i) => {
          const isToday = x.ymd === todayYmd;
          return (
            <div key={x.ymd} style={{ display: "flex", gap: 10, alignItems: "stretch" }}>
              <div style={{ width: 40, flexShrink: 0, textAlign: "center", paddingTop: 8 }}>
                <div style={{ fontSize: ".64em", fontWeight: 700, color: "#475569", textTransform: "uppercase" }}>{DAY_LABELS[i]}</div>
                <div style={{ fontSize: "1.15em", fontWeight: 800, color: isToday ? "#c2410c" : "#0f172a" }}>{x.d.getDate()}</div>
              </div>
              {x.list.length === 0 ? (
                <div style={{ flex: 1, minHeight: 52, borderRadius: 12, border: "1.5px dashed #cbd5e1", display: "flex", alignItems: "center", padding: "0 12px", fontSize: ".8em", color: "#475569", fontWeight: 600 }}>
                  Descanso
                </div>
              ) : (
                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
                  {x.list.map((w) => {
                    const tone = toneOf(w);
                    const typeLabel = WORKOUT_TYPES.find((t) => t.id === w.type)?.label || "Entreno";
                    const km = kmOf(w);
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={(e) => onOpenWorkout(e, w)}
                        style={{
                          textAlign: "left",
                          width: "100%",
                          minHeight: 52,
                          background: w.done ? "#f0fdf4" : "#fff",
                          border: isToday && !w.done ? "1.5px solid #fdba74" : `1px solid ${w.done ? "#bbf7d0" : "#e5e7eb"}`,
                          borderRadius: 12,
                          padding: "9px 12px",
                          cursor: "pointer",
                          fontFamily: "inherit",
                          display: "flex",
                          flexDirection: "column",
                          gap: 4,
                          minWidth: 0,
                        }}
                      >
                        <span style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span style={{ fontSize: ".62em", fontWeight: 800, letterSpacing: ".05em", padding: "2px 8px", borderRadius: 999, background: tone.bg, color: tone.fg, textTransform: "uppercase" }}>{typeLabel}</span>
                          {km ? <span style={{ fontSize: ".72em", color: "#475569", fontWeight: 600 }}>{fmtKm(Math.round(km * 10) / 10)} km{w.done && Number(workoutExecutedKm(w)) > 0 ? " reales" : ""}</span> : null}
                          <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 6 }}>
                            {!w.done && watchConnected === true && watchSyncStatus(w, { connected: true, todayYmd }) ? (
                              <WatchStatusBadge workout={w} connected={watchConnected} size="sm" />
                            ) : (
                              <span style={{ fontSize: ".7em", fontWeight: 800, color: w.done ? "#15803d" : "#64748b" }}>{w.done ? "✓ Hecho" : "Pendiente"}</span>
                            )}
                          </span>
                        </span>
                        <span style={{ fontWeight: 800, fontSize: ".86em", color: "#0f172a", lineHeight: 1.3, wordBreak: "break-word" }}>{w.title || "Entreno"}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
